// File storage: one JSON file per collection in the data directory, plus one
// file per call transcript so transcripts can be deleted on their own schedule.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export function createStore(dir) {
  mkdirSync(dir, { recursive: true });
  const transcriptsDir = path.join(dir, "transcripts");
  const fileFor = (name) => path.join(dir, `${name}.json`);

  // Write to a temporary file first, so a crash never leaves half a file.
  function writeJson(file, value) {
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, JSON.stringify(value, null, 2), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, file);
  }

  // A damaged file must stop the start-up. Starting empty would overwrite it.
  function read(name, fallback) {
    const file = fileFor(name);
    if (!existsSync(file)) return fallback;
    return JSON.parse(readFileSync(file, "utf8"));
  }

  const transcriptFile = (callId) => path.join(transcriptsDir, `${callId}.json`);

  const store = {
    dir,
    hasFile: (name) => existsSync(fileFor(name)),
    customers: read("customers", []),
    employees: read("employees", []),
    calls: read("calls", []),
    tickets: read("tickets", []),
    offerRequests: read("offer-requests", []),
    sessions: read("sessions", []),
    settings: { retentionDays: 30, storeTranscripts: true, dialect: "Saudi Arabic", ...read("settings", {}) },
    save(name) {
      const key = name === "offer-requests" ? "offerRequests" : name;
      writeJson(fileFor(name), store[key]);
    },
    saveTranscript(callId, lines) {
      mkdirSync(transcriptsDir, { recursive: true });
      writeJson(transcriptFile(callId), lines);
    },
    readTranscript(callId) {
      return existsSync(transcriptFile(callId)) ? JSON.parse(readFileSync(transcriptFile(callId), "utf8")) : [];
    },
    purgeTranscripts(now = Date.now()) {
      if (!existsSync(transcriptsDir)) return 0;
      const limit = now - store.settings.retentionDays * 86_400_000;
      let removed = 0;
      for (const name of readdirSync(transcriptsDir)) {
        const call = store.calls.find((item) => `${item.id}.json` === name);
        if (!call || Date.parse(call.endedAt || call.startedAt) >= limit) continue;
        rmSync(path.join(transcriptsDir, name));
        removed += 1;
      }
      return removed;
    },
  };
  return store;
}

export function nextId(prefix, items) {
  const highest = items.reduce((max, item) => Math.max(max, Number(item.id.split("-")[1]) || 0), 1000);
  return `${prefix}-${highest + 1}`;
}
