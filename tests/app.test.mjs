import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { WebSocket, WebSocketServer } from "ws";
import { createApp } from "../server/app.mjs";
import { redactLine } from "../server/privacy.mjs";

const dir = mkdtempSync(path.join(tmpdir(), "callai-"));
const gemini = new WebSocketServer({ port: 0 });
let app;
let base;
let admin = "";
let employee = "";

async function api(method, url, body, cookie = admin, headers = {}) {
  const response = await fetch(base + url, {
    method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), cookie, ...headers }, body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0], raw: response.headers };
}

before(async () => {
  // Data as the previous version saved it: a readable PIN and no extra files.
  writeFileSync(path.join(dir, "customers.json"), JSON.stringify([
    { id: "cust-1", name: "Test Customer", nationalId: "1234567890", pin: "4321", accountNumber: "SA-1-1", balance: "100.00 SAR", cardStatus: "Active", lastTransactions: [], offers: [{ id: "offer-1", title: "Card", terms: "No fee" }] },
  ]));
  app = createApp({ dataDir: dir, distDir: path.join(dir, "dist"), env: { GEMINI_API_KEY: "test", GEMINI_LIVE_URL: `ws://127.0.0.1:${gemini.address().port}` } });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => {
  app.server.close();
  app.server.closeAllConnections();
  gemini.close();
  rmSync(dir, { recursive: true, force: true });
});

test("everything needs a sign-in, and old open endpoints are gone", async () => {
  for (const url of ["/api/customers", "/api/calls", "/api/tickets", "/api/employees", "/api/overview", "/api/me"]) {
    assert.equal((await api("GET", url, null, "")).status, 401, url);
  }
  assert.equal((await api("PUT", "/api/customers/cust-1", { pin: "0000" }, "")).status, 401);
  assert.equal((await api("POST", "/api/gemini", { prompt: "x" }, "")).status, 401);
  assert.equal((await api("POST", "/api/login", { login: "Admin", password: "Admin" }, "")).status, 401);
});

test("first admin must replace the generated password", async () => {
  const [login, password] = readFileSync(path.join(dir, "first-admin-password.txt"), "utf8").trim().split("\n");
  const signedIn = await api("POST", "/api/login", { login, password }, "");
  assert.equal(signedIn.status, 200);
  assert.match(signedIn.raw.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  assert.deepEqual((await api("GET", "/api/customers", null, signedIn.cookie)).body.errors, ["password_change_required"]);
  assert.deepEqual((await api("POST", "/api/password", { current: password, next: "short" }, signedIn.cookie)).body.errors, ["password_short"]);
  const changed = await api("POST", "/api/password", { current: password, next: "a-long-password" }, signedIn.cookie);
  admin = changed.cookie;
  assert.equal((await api("GET", "/api/customers")).status, 200);
  assert.equal((await api("GET", "/api/me", null, signedIn.cookie)).status, 401, "the old session is closed");
  assert.equal(existsSync(path.join(dir, "first-admin-password.txt")), false);
});

test("PINs are hashed on disk and never sent", async () => {
  const saved = readFileSync(path.join(dir, "customers.json"), "utf8");
  assert.doesNotMatch(saved, /4321|"pin"/);
  const listed = JSON.stringify((await api("GET", "/api/customers")).body);
  assert.doesNotMatch(listed, /pinHash|1234567890/);
});

test("writes from another site are refused", async () => {
  assert.equal((await api("PUT", "/api/customers/cust-1", { name: "Other" }, admin, { origin: "https://evil.example" })).status, 403);
});

test("a malformed address does not stop the server", async () => {
  assert.equal((await fetch(`${base}/%`)).status, 400);
  assert.equal((await fetch(`${base}/health`)).status, 200);
});

test("employees are limited to their own work", async () => {
  const added = await api("POST", "/api/employees", { name: "Nora", login: "nora@example.com" });
  assert.equal(added.status, 200);
  assert.deepEqual((await api("POST", "/api/employees", { name: "Nora", login: "nora@example.com" })).body.errors, ["email_used"]);
  const signedIn = await api("POST", "/api/login", { login: "nora@example.com", password: added.body.password }, "");
  employee = (await api("POST", "/api/password", { current: added.body.password, next: "nora-password" }, signedIn.cookie)).cookie;
  for (const url of ["/api/customers", "/api/employees", "/api/overview", "/api/settings"]) assert.equal((await api("GET", url, null, employee)).status, 403, url);
  const mine = await api("POST", "/api/tickets", { title: "Admin only", ownerId: "EM-1001" });
  assert.equal(mine.body.ticket.status, "open");
  assert.equal((await api("GET", "/api/tickets", null, employee)).body.tickets.length, 0);
  assert.equal((await api("PATCH", `/api/tickets/${mine.body.ticket.id}`, { status: "closed" }, employee)).status, 403);
  assert.deepEqual((await api("PATCH", "/api/employees/EM-1001", { active: false })).body.errors, ["last_admin"]);
});

test("customer form reports each wrong field", async () => {
  const wrong = await api("PUT", "/api/customers/cust-1", { nationalId: "12", pin: "1", phone: "abc", balance: "-5" });
  assert.deepEqual(wrong.body.errors.sort(), ["balance_format", "national_id_format", "phone_format", "pin_format"]);
});

test("a live call is recorded without the ID or PIN, then handled by an employee", async () => {
  const unauthorised = new WebSocket(`${base.replace("http", "ws")}/api/gemini-live`);
  await new Promise((resolve) => unauthorised.on("error", resolve));

  gemini.once("connection", (socket) => {
    const sendAll = (...messages) => messages.forEach((message) => socket.send(JSON.stringify(message)));
    const said = (role, text) => ({ serverContent: { [`${role}Transcription`]: { text } } });
    const tool = (name, args) => ({ toolCall: { functionCalls: [{ id: name, name, args }] } });
    const turn = { serverContent: { turnComplete: true } };
    let greeted = false;
    socket.on("message", (raw) => {
      const message = JSON.parse(raw);
      if (message.setup) {
        assert.ok(message.setup.inputAudioTranscription && message.setup.outputAudioTranscription);
        sendAll({ setupComplete: {} });
      }
      if (message.clientContent && !greeted) {
        greeted = true;
        sendAll(
          said("output", "ما رقم الهوية؟"), turn, said("input", "رقمي 1234567890"), tool("verify_national_id", { national_id: "1234567890" }),
          said("output", "الرقم السري؟"), turn, said("input", "أربعة ثلاثة اثنين واحد"), tool("verify_pin", { pin: "4321" }),
          said("input", " 4321"), said("output", "أهلاً"), turn, said("input", "كم رصيدي"), tool("get_account_info", { field: "balance" }),
          said("output", "رصيدك 100.00 ريال"), turn, tool("request_offer", { offer_id: "offer-1" }), tool("transfer_to_employee", {}), turn,
        );
        setTimeout(() => socket.close(1000), 100);
      }
    });
  });

  const events = [];
  const client = new WebSocket(`${base.replace("http", "ws")}/api/gemini-live`, { headers: { cookie: admin } });
  client.on("open", () => client.send(JSON.stringify({ type: "setup", dialect: "Saudi Arabic" })));
  client.on("message", (raw) => events.push(JSON.parse(raw)));
  await new Promise((resolve) => client.on("close", resolve));

  assert.deepEqual(events.filter((item) => item.type === "stage").map((item) => item.stage), ["pin", "service", "handoff"]);
  const { call } = events.find((item) => item.type === "ended");
  assert.equal(call.status, "waiting");
  assert.equal(call.transferReason, "requested");
  assert.equal(call.language, "ar");
  assert.deepEqual(call.topics, ["balance"]);

  const detail = (await api("GET", `/api/calls/${call.id}`, null, employee)).body;
  const recorded = JSON.stringify([detail, events]);
  assert.doesNotMatch(recorded, /1234567890|4321|أربعة/);
  assert.ok(detail.transcript.some((line) => line.hidden) && detail.transcript.some((line) => line.text === "كم رصيدي"));
  assert.equal(detail.customer.balance, undefined, "employees do not get the balance");
  assert.equal((await api("GET", "/api/offer-requests")).body.requests[0].callId, call.id);

  assert.equal((await api("PATCH", `/api/calls/${call.id}`, { action: "take" }, employee)).status, 200);
  assert.deepEqual((await api("PATCH", `/api/calls/${call.id}`, { action: "take" })).body.errors, ["case_taken"]);
  assert.equal((await api("PATCH", `/api/calls/${call.id}`, { action: "resolve", note: "Done" }, employee)).body.call.status, "resolved");
  const stats = (await api("GET", "/api/overview?days=1&offset=-180")).body;
  assert.equal(stats.current.calls, 1);
  assert.equal(stats.current.handoffs, 1);
  assert.equal(stats.buckets.reduce((sum, item) => sum + item.handoff, 0), 1);
  assert.equal((await api("GET", "/api/performance?days=7", null, employee)).body.resolved, 1);
});

test("transcripts are deleted after the retention period", () => {
  const [call] = app.store.calls;
  assert.ok(app.store.readTranscript(call.id).length);
  assert.equal(app.store.purgeTranscripts(), 0);
  assert.equal(app.store.purgeTranscripts(Date.now() + 31 * 86_400_000), 1);
  assert.equal(app.store.readTranscript(call.id).length, 0);
});

test("deactivating an employee closes their session and returns their work", async () => {
  const call = app.store.calls[0];
  Object.assign(call, { status: "in_progress", ownerId: "EM-1002" });
  assert.equal((await api("PATCH", "/api/employees/EM-1002", { active: false })).status, 200);
  assert.equal(call.status, "waiting");
  assert.equal((await api("GET", "/api/me", null, employee)).status, 401);
});

test("repeated wrong passwords are blocked", async () => {
  let last;
  for (let attempt = 0; attempt < 6; attempt += 1) last = await api("POST", "/api/login", { login: "admin", password: "wrong" }, "");
  assert.equal(last.status, 429);
});

test("redaction hides digits and spoken digits while verifying", () => {
  assert.equal(redactLine("caller", "one two three four", true).hidden, true);
  assert.equal(redactLine("caller", "٤٣٢١", true).hidden, true);
  assert.equal(redactLine("caller", "مرحبا", true).text, "مرحبا");
  assert.equal(redactLine("caller", "my id is 1234 5678 90", false).text.includes("1234"), false);
  assert.equal(redactLine("agent", "Your balance is 18,750.40 SAR", false).text, "Your balance is 18,750.40 SAR");
  assert.equal(redactLine("agent", "ID 1234567890", false).text, "ID ••••");
});
