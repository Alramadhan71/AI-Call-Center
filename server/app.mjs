import { createReadStream, existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { randomDemoOffers } from "../banking-tools.mjs";
import { createAuth, generatePassword, hashSecret, sameOrigin } from "./auth.mjs";
import { closeInterruptedCalls, overview, performance } from "./calls.mjs";
import { applyCustomerForm, demoCustomers, hashStoredPins, publicCustomer } from "./customers.mjs";
import { createLiveGateway, dialects } from "./live.mjs";
import { createStore, nextId } from "./store.mjs";

const staticTypes = {
  ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".ico": "image/x-icon",
  ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".webmanifest": "application/manifest+json",
};
const securityHeaders = {
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
};
const departments = ["management", "support", "billing", "sales", "retention"];
const languageOptions = ["both", "ar", "en"];
const priorities = ["high", "medium", "low"];
const ticketStatuses = ["open", "in_progress", "closed"];
const pageSize = 25;

class HttpError extends Error {
  constructor(status, ...codes) {
    super(codes.join(", "));
    this.status = status;
    this.codes = codes;
  }
}
const need = (condition, status, code) => {
  if (!condition) throw new HttpError(status, code);
};
const text = (value, max = 200) => String(value ?? "").trim().slice(0, max);

function send(response, status, payload, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...securityHeaders, ...headers });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  need((request.headers["content-type"] || "").startsWith("application/json"), 415, "bad_request");
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    need(size <= 200_000, 413, "too_large");
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // Reported below as a bad request.
  }
  throw new HttpError(400, "bad_request");
}

async function serveStatic(request, response, distDir) {
  let requested;
  try {
    requested = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  } catch {
    return send(response, 400, { errors: ["bad_request"] });
  }
  const index = path.join(distDir, "index.html");
  const candidate = path.join(distDir, requested);
  const inside = candidate.startsWith(distDir + path.sep) && !requested.includes("\0");
  const isFile = inside && await stat(candidate).then((item) => item.isFile()).catch(() => false);
  if (!isFile && (requested.startsWith("/assets/") || !existsSync(index))) return send(response, 404, { errors: ["not_found"] });
  const target = isFile ? candidate : index;
  response.writeHead(200, {
    "Content-Type": staticTypes[path.extname(target).toLowerCase()] || "application/octet-stream",
    "Cache-Control": requested.startsWith("/assets/") ? "public, max-age=31536000, immutable" : target === index ? "no-store" : "public, max-age=3600",
    ...securityHeaders,
  });
  if (request.method === "HEAD") return response.end();
  createReadStream(target).pipe(response);
}

// The browser's getTimezoneOffset(), kept within real time zones.
const offsetOf = (query) => Math.max(-900, Math.min(900, Number(query.get("offset")) || 0));

export function createApp({ dataDir, distDir, env = {} }) {
  const store = createStore(dataDir);
  const demo = env.DEMO_DATA === "true";
  if (demo && !store.hasFile("customers")) {
    store.customers = demoCustomers().map((customer) => ({ ...customer, offers: randomDemoOffers(customer.id) }));
    store.save("customers");
  }
  if (hashStoredPins(store.customers)) store.save("customers");
  closeInterruptedCalls(store);
  const auth = createAuth(store, env);
  auth.ensureAdmin();
  store.purgeTranscripts();
  const purgeTimer = setInterval(() => store.purgeTranscripts(), 6 * 3_600_000);
  purgeTimer.unref();

  const gateway = createLiveGateway(store, env);
  const isAdmin = (user) => user.role === "admin";
  const me = (user) => ({
    id: user.id, name: user.name, login: user.login, role: user.role, department: user.department, status: user.status,
    mustChangePassword: Boolean(user.mustChangePassword), demo, voiceReady: Boolean(env.GEMINI_API_KEY),
  });
  const publicEmployee = (item) => ({
    id: item.id, name: item.name, login: item.login, role: item.role, department: item.department, languages: item.languages,
    status: item.status, active: item.active, pending: Boolean(item.mustChangePassword),
    openCases: store.calls.filter((call) => call.ownerId === item.id && call.status === "in_progress").length,
    openTickets: store.tickets.filter((ticket) => ticket.ownerId === item.id && ticket.status !== "closed").length,
    resolved: store.calls.filter((call) => call.ownerId === item.id && call.status === "resolved").length,
  });

  // Employees see the shared queue and their own work. Admins see everything.
  const canSeeCall = (user, call) => isAdmin(user) || call.status === "waiting" || call.ownerId === user.id;
  const canSeeTicket = (user, ticket) => isAdmin(user) || !ticket.ownerId || ticket.ownerId === user.id || ticket.createdBy === user.id;
  const nameOf = (list, id) => list.find((item) => item.id === id)?.name || null;
  const callView = (call) => ({
    ...call,
    customerName: nameOf(store.customers, call.customerId),
    claimedName: call.customerId ? null : nameOf(store.customers, call.claimedCustomerId),
    ownerName: nameOf(store.employees, call.ownerId),
  });
  const ticketView = (ticket) => ({
    ...ticket,
    customerName: nameOf(store.customers, ticket.customerId),
    ownerName: nameOf(store.employees, ticket.ownerId),
    notes: ticket.notes.map((note) => ({ ...note, byName: nameOf(store.employees, note.by) })),
  });
  const offerView = (item) => ({ ...item, status: item.status || "new", customerName: nameOf(store.customers, item.customerId) });
  const findOr404 = (list, id, key = "id") => {
    const item = list.find((entry) => entry[key] === id);
    need(item, 404, "not_found");
    return item;
  };
  const activeEmployee = (id) => {
    if (!id) return null;
    need(store.employees.some((item) => item.id === id && item.active), 400, "owner_invalid");
    return id;
  };

  function filterCalls(user, query) {
    const search = text(query.get("q"), 80).toLowerCase();
    const status = query.get("status");
    const language = query.get("language");
    const customer = query.get("customer");
    const from = Date.parse(query.get("from") || "") || 0;
    return store.calls.filter((call) => canSeeCall(user, call)
      && (!status || call.status === status) && (!language || call.language === language)
      && (!customer || call.customerId === customer) && Date.parse(call.startedAt) >= from)
      .map(callView)
      .filter((call) => !search || `${call.id} ${call.customerName || ""} ${call.claimedName || ""} ${call.ownerName || ""}`.toLowerCase().includes(search))
      .reverse();
  }

  function applyTicketForm(ticket, body, user) {
    if (body.title !== undefined) {
      ticket.title = text(body.title, 120);
      need(ticket.title.length >= 3, 400, "title_short");
    }
    if (body.description !== undefined) ticket.description = text(body.description, 2000);
    if (body.priority !== undefined) {
      need(priorities.includes(body.priority), 400, "bad_request");
      ticket.priority = body.priority;
    }
    if (body.ownerId !== undefined) ticket.ownerId = body.ownerId === ticket.ownerId ? ticket.ownerId : activeEmployee(body.ownerId);
    if (body.dueAt !== undefined) {
      need(!body.dueAt || !Number.isNaN(Date.parse(body.dueAt)), 400, "date_invalid");
      ticket.dueAt = body.dueAt ? new Date(body.dueAt).toISOString() : null;
    }
    if (body.status !== undefined && body.status !== ticket.status) {
      need(ticketStatuses.includes(body.status), 400, "bad_request");
      ticket.status = body.status;
      ticket.closedAt = body.status === "closed" ? new Date().toISOString() : null;
    }
    if (text(body.note)) ticket.notes = [...ticket.notes, { by: user.id, at: new Date().toISOString(), text: text(body.note, 2000) }];
    ticket.updatedAt = new Date().toISOString();
  }

  function applyEmployeeForm(employee, body) {
    const next = { ...employee };
    if (body.name !== undefined) next.name = text(body.name, 80);
    need(next.name?.length >= 2, 400, "name_length");
    if (body.login !== undefined && text(body.login).toLowerCase() !== employee.login) {
      next.login = text(body.login, 120).toLowerCase();
      need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.login), 400, "email_format");
      need(!store.employees.some((item) => item.id !== employee.id && item.login === next.login), 409, "email_used");
    }
    need(next.login, 400, "email_format");
    if (body.role !== undefined) next.role = body.role;
    if (body.department !== undefined) next.department = body.department;
    if (body.languages !== undefined) next.languages = body.languages;
    if (body.active !== undefined) next.active = body.active === true;
    need(["admin", "employee"].includes(next.role) && departments.includes(next.department) && languageOptions.includes(next.languages), 400, "bad_request");
    if (employee.role === "admin" && employee.active && (next.role !== "admin" || !next.active)) {
      need(store.employees.some((item) => item.id !== employee.id && item.role === "admin" && item.active), 409, "last_admin");
    }
    return next;
  }

  // Give a leaver's open work back to the team, so no customer is forgotten.
  function releaseWork(employeeId) {
    for (const call of store.calls) {
      if (call.ownerId === employeeId && call.status === "in_progress") Object.assign(call, { status: "waiting", ownerId: null, takenAt: null });
    }
    for (const ticket of store.tickets) {
      if (ticket.ownerId === employeeId && ticket.status !== "closed") ticket.ownerId = null;
    }
    store.save("calls");
    store.save("tickets");
  }

  // [method, path, role ("any" = signed in), handler]
  const routes = [
    ["GET", /^\/api\/me$/, "any", ({ user }) => ({ user: me(user) })],
    ["PATCH", /^\/api\/me$/, "any", ({ user, body }) => {
      need(["available", "busy", "offline"].includes(body.status), 400, "bad_request");
      user.status = body.status;
      store.save("employees");
      return { user: me(user) };
    }],
    ["GET", /^\/api\/team$/, "any", () => ({
      team: store.employees.filter((item) => item.active).map(({ id, name, department, status }) => ({ id, name, department, status })),
    })],
    ["GET", /^\/api\/counts$/, "any", ({ user }) => ({
      waiting: store.calls.filter((call) => call.status === "waiting").length,
      tickets: store.tickets.filter((ticket) => canSeeTicket(user, ticket) && ticket.status !== "closed" && ticket.dueAt && Date.parse(ticket.dueAt) < Date.now()).length,
    })],
    ["GET", /^\/api\/overview$/, "admin", ({ query }) => {
      const days = [1, 7, 30].includes(Number(query.get("days"))) ? Number(query.get("days")) : 1;
      return overview(store, days, offsetOf(query));
    }],
    ["GET", /^\/api\/performance$/, "any", ({ user, query }) => performance(store, user.id, [7, 30].includes(Number(query.get("days"))) ? Number(query.get("days")) : 1, offsetOf(query))],

    ["GET", /^\/api\/customers$/, "admin", () => ({ customers: store.customers.map(publicCustomer) })],
    ["POST", /^\/api\/customers$/, "admin", ({ body }) => {
      need(["name", "nationalId", "pin", "accountNumber"].every((key) => text(body[key])), 400, "required_fields");
      const blank = { id: `cust-${Date.now()}`, name: "", phone: "", nationalId: "", accountNumber: "", balance: "0.00 SAR", cardStatus: "Active", lastTransactions: [], offers: [] };
      const { next, errors } = applyCustomerForm(blank, body, store.customers);
      if (errors.length) throw new HttpError(400, ...errors);
      store.customers.push(next);
      store.save("customers");
      return { customer: publicCustomer(next) };
    }],
    ["PUT", /^\/api\/customers\/([\w-]+)$/, "admin", ({ params, body }) => {
      const customer = findOr404(store.customers, params[0]);
      const { next, errors } = applyCustomerForm(customer, body, store.customers);
      if (errors.length) throw new HttpError(400, ...errors);
      Object.assign(customer, next);
      store.save("customers");
      return { customer: publicCustomer(customer) };
    }],
    ["GET", /^\/api\/offer-requests$/, "admin", () => ({ requests: store.offerRequests.map(offerView).reverse() })],
    ["PATCH", /^\/api\/offer-requests\/([\w-]+)$/, "admin", ({ params, body }) => {
      const item = findOr404(store.offerRequests, params[0], "reference");
      need(["new", "contacted", "closed"].includes(body.status), 400, "bad_request");
      item.status = body.status;
      store.save("offer-requests");
      return { request: offerView(item) };
    }],

    ["GET", /^\/api\/calls$/, "any", ({ user, query }) => {
      const all = filterCalls(user, query);
      if (query.get("all") === "1") return { calls: all, total: all.length, pageSize };
      const page = Math.max(0, Math.floor(Number(query.get("page")) || 0));
      return { calls: all.slice(page * pageSize, (page + 1) * pageSize), total: all.length, pageSize };
    }],
    ["GET", /^\/api\/queue$/, "any", ({ user }) => {
      const calls = store.calls.filter((call) => call.status === "waiting" || (call.status === "in_progress" && call.ownerId === user.id));
      return { calls: calls.map(callView).sort((a, b) => a.transferredAt.localeCompare(b.transferredAt)) };
    }],
    ["GET", /^\/api\/calls\/([\w-]+)$/, "any", ({ user, params }) => {
      const call = findOr404(store.calls, params[0]);
      need(canSeeCall(user, call), 403, "forbidden");
      const customer = store.customers.find((item) => item.id === (call.customerId || call.claimedCustomerId));
      const { id, name, phone, accountNumber, cardStatus } = customer ? publicCustomer(customer) : {};
      return {
        call: callView(call),
        transcript: store.readTranscript(call.id),
        customer: customer ? { id, name, phone, accountNumber, cardStatus } : null,
        tickets: store.tickets.filter((ticket) => ticket.callId === call.id && canSeeTicket(user, ticket)).map(ticketView),
        offers: store.offerRequests.filter((item) => item.callId === call.id).map(offerView),
      };
    }],
    ["PATCH", /^\/api\/calls\/([\w-]+)$/, "any", ({ user, params, body }) => {
      const call = findOr404(store.calls, params[0]);
      need(canSeeCall(user, call), 403, "forbidden");
      const now = new Date().toISOString();
      if (body.action === "take") {
        need(call.status === "waiting", 409, "case_taken");
        Object.assign(call, { status: "in_progress", ownerId: user.id, takenAt: now });
      } else {
        need(call.status === "in_progress", 409, "case_changed");
        need(isAdmin(user) || call.ownerId === user.id, 403, "forbidden");
        if (body.action === "return") Object.assign(call, { status: "waiting", ownerId: null, takenAt: null });
        else if (body.action === "assign") {
          need(body.ownerId, 400, "owner_invalid");
          call.ownerId = activeEmployee(body.ownerId);
        } else if (body.action === "resolve") Object.assign(call, { status: "resolved", resolvedAt: now });
        else throw new HttpError(400, "bad_request");
        if (body.note !== undefined) call.note = text(body.note, 2000);
      }
      store.save("calls");
      return { call: callView(call) };
    }],

    ["GET", /^\/api\/tickets$/, "any", ({ user }) => ({ tickets: store.tickets.filter((ticket) => canSeeTicket(user, ticket)).map(ticketView).reverse() })],
    ["POST", /^\/api\/tickets$/, "any", ({ user, body }) => {
      const now = new Date().toISOString();
      const call = body.callId ? findOr404(store.calls, body.callId) : null;
      if (call) need(canSeeCall(user, call), 403, "forbidden");
      const ticket = {
        id: nextId("TK", store.tickets), title: "", description: "", priority: "medium", status: "open", ownerId: null, dueAt: null,
        callId: call?.id || null, customerId: call?.customerId || null, createdBy: user.id, createdAt: now, updatedAt: now, closedAt: null, notes: [],
      };
      applyTicketForm(ticket, { ...body, title: body.title ?? "" }, user);
      store.tickets.push(ticket);
      store.save("tickets");
      return { ticket: ticketView(ticket) };
    }],
    ["PATCH", /^\/api\/tickets\/([\w-]+)$/, "any", ({ user, params, body }) => {
      const ticket = findOr404(store.tickets, params[0]);
      need(canSeeTicket(user, ticket), 403, "forbidden");
      const next = { ...ticket };
      applyTicketForm(next, body, user);
      Object.assign(ticket, next);
      store.save("tickets");
      return { ticket: ticketView(ticket) };
    }],

    ["GET", /^\/api\/employees$/, "admin", () => ({ employees: store.employees.map(publicEmployee) })],
    ["POST", /^\/api\/employees$/, "admin", ({ body }) => {
      const blank = { id: nextId("EM", store.employees), role: "employee", department: "support", languages: "both", status: "offline", active: true, createdAt: new Date().toISOString() };
      const password = generatePassword();
      const employee = { ...applyEmployeeForm(blank, { ...body, active: true }), passwordHash: hashSecret(password), mustChangePassword: true };
      store.employees.push(employee);
      store.save("employees");
      return { employee: publicEmployee(employee), password };
    }],
    ["PATCH", /^\/api\/employees\/([\w-]+)$/, "admin", ({ params, body }) => {
      const employee = findOr404(store.employees, params[0]);
      const next = applyEmployeeForm(employee, body);
      const leaving = employee.active && !next.active;
      Object.assign(employee, next, leaving ? { status: "offline" } : {});
      store.save("employees");
      if (leaving) {
        auth.dropSessions(employee.id);
        releaseWork(employee.id);
      }
      return { employee: publicEmployee(employee) };
    }],
    ["POST", /^\/api\/employees\/([\w-]+)\/password$/, "admin", ({ params, user }) => {
      const employee = findOr404(store.employees, params[0]);
      need(employee.id !== user.id, 400, "bad_request");
      const password = generatePassword();
      employee.passwordHash = hashSecret(password);
      employee.mustChangePassword = true;
      store.save("employees");
      auth.dropSessions(employee.id);
      return { password };
    }],

    ["GET", /^\/api\/settings$/, "admin", () => ({ settings: store.settings })],
    ["PATCH", /^\/api\/settings$/, "admin", ({ body }) => {
      const next = { ...store.settings };
      if (body.retentionDays !== undefined) next.retentionDays = body.retentionDays;
      if (body.storeTranscripts !== undefined) next.storeTranscripts = body.storeTranscripts;
      if (body.dialect !== undefined) next.dialect = body.dialect;
      need([7, 30, 90].includes(next.retentionDays) && typeof next.storeTranscripts === "boolean" && dialects.includes(next.dialect), 400, "bad_request");
      store.settings = next;
      store.save("settings");
      store.purgeTranscripts();
      return { settings: next };
    }],
  ];

  async function handleApi(request, response, url) {
    const writing = request.method !== "GET" && request.method !== "HEAD";
    need(!writing || sameOrigin(request), 403, "forbidden");

    if (request.method === "POST" && url.pathname === "/api/login") {
      const body = await readJson(request);
      // Caddy adds the real address as the last entry.
      const ip = (request.headers["x-forwarded-for"] || "").split(",").pop().trim() || request.socket.remoteAddress;
      const result = await auth.login(body.login, body.password, ip);
      need(!result.error, result.status, result.error);
      return send(response, 200, { user: me(result.user) }, { "Set-Cookie": auth.cookie(request, result.token) });
    }
    if (request.method === "POST" && url.pathname === "/api/logout") {
      auth.logout(request);
      return send(response, 200, { ok: true }, { "Set-Cookie": auth.cookie(request, "") });
    }

    const user = auth.userFrom(request);
    need(user, 401, "signed_out");
    if (request.method === "POST" && url.pathname === "/api/password") {
      const body = await readJson(request);
      const result = await auth.changePassword(user, body.current, body.next);
      need(!result.error, 400, result.error);
      return send(response, 200, { user: me(user) }, { "Set-Cookie": auth.cookie(request, result.token) });
    }
    need(!user.mustChangePassword || url.pathname === "/api/me", 403, "password_change_required");

    for (const [method, pattern, role, handler] of routes) {
      const match = method === request.method && url.pathname.match(pattern);
      if (!match) continue;
      need(role === "any" || isAdmin(user), 403, "forbidden");
      const hasBody = writing && request.headers["content-type"];
      const body = hasBody ? await readJson(request) : {};
      return send(response, 200, handler({ user, body, query: url.searchParams, params: match.slice(1) }));
    }
    throw new HttpError(404, "not_found");
  }

  const server = createServer(async (request, response) => {
    try {
      if (request.url === "/health") return send(response, 200, { ok: true });
      if (request.url.startsWith("/api/")) return await handleApi(request, response, new URL(request.url, "http://localhost"));
      need(["GET", "HEAD"].includes(request.method), 405, "bad_request");
      await serveStatic(request, response, distDir);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      if (response.headersSent) return response.destroy();
      send(response, error.status || 500, { errors: error.codes || ["server_error"] });
    }
  });

  server.on("upgrade", (request, socket, head) => {
    const user = request.url === "/api/gemini-live" && sameOrigin(request) ? auth.userFrom(request) : null;
    if (!user || !isAdmin(user) || user.mustChangePassword) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    gateway.handleUpgrade(request, socket, head, (client) => gateway.emit("connection", client, request, user));
  });
  server.on("close", () => clearInterval(purgeTimer));

  return { server, store, auth };
}
