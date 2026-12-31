import { redactLine } from "./privacy.mjs";
import { nextId } from "./store.mjs";
import { maxAttempts } from "../banking-tools.mjs";

const topicFor = { balance: "balance", transactions: "transactions", card_status: "card", account_number: "account" };

// Records one live call: transcript, verification stage, topics and outcome.
export function startCall(store, user, dialect, notify = () => {}) {
  const call = {
    id: nextId("CL", store.calls), startedAt: new Date().toISOString(), endedAt: null, durationSec: 0, startedBy: user.id,
    customerId: null, claimedCustomerId: null, dialect, language: null, status: "live", topics: [], offers: [],
    transferReason: null, ownerId: null, transferredAt: null, takenAt: null, resolvedAt: null, note: "", hasTranscript: false,
  };
  store.calls.push(call);
  store.save("calls");

  const transcript = [];
  const buffers = { caller: null, agent: null };
  const letters = { ar: 0, en: 0 };
  let stage = "identity";
  let verified = false;
  let turnsSinceVerified = 0;
  let finished = false;

  const verifying = () => !verified || turnsSinceVerified < 2;

  function setStage(next, extra = {}) {
    stage = next;
    notify({ type: "stage", stage, ...extra });
  }

  function flush(role) {
    const buffer = buffers[role];
    buffers[role] = null;
    if (!buffer?.text.trim()) return;
    if (role === "caller") {
      letters.ar += (buffer.text.match(/[\u0600-\u06FF]/g) || []).length;
      letters.en += (buffer.text.match(/[a-z]/gi) || []).length;
    }
    const line = { role, at: new Date().toISOString(), ...redactLine(role, buffer.text, role === "agent" ? !verified : buffer.verifying || verifying()) };
    transcript.push(line);
    notify({ type: "line", line });
  }

  function addText(role, text) {
    if (!text) return;
    flush(role === "caller" ? "agent" : "caller");
    buffers[role] ??= { text: "", verifying: verifying() };
    buffers[role].text += text;
  }

  function endTurn() {
    flush("caller");
    flush("agent");
    if (verified) turnsSinceVerified += 1;
  }

  function transfer(reason) {
    if (call.transferReason) return;
    call.transferReason = reason;
    call.transferredAt = new Date().toISOString();
    setStage("handoff", { reason });
  }

  // Called after every banking tool the agent runs.
  function toolRan(name, args, result, session) {
    flush("caller");
    if (name === "verify_national_id" && result.found) {
      verified = false;
      turnsSinceVerified = 0;
      call.claimedCustomerId = session.pendingId;
      setStage("pin");
    }
    if (name === "verify_pin" && result.verified) {
      verified = true;
      turnsSinceVerified = 0;
      call.customerId = session.verifiedId;
      setStage("service", { customerId: call.customerId });
    }
    if (result.attemptsLeft) notify({ type: "attempts", left: result.attemptsLeft });
    const topic = name === "get_offers" ? "offers" : name === "get_account_info" ? topicFor[args.field] : null;
    if (topic && !result.error && !call.topics.includes(topic)) call.topics.push(topic);
    if (name === "request_offer" && result.recorded) {
      call.offers.push(result.reference);
      notify({ type: "offer", reference: result.reference });
    }
    if (session.transferred) transfer(session.attempts >= maxAttempts ? "verification_failed" : "requested");
  }

  function finish(failed = false) {
    if (finished) return call;
    endTurn();
    finished = true;
    call.endedAt = new Date().toISOString();
    call.durationSec = Math.round((Date.parse(call.endedAt) - Date.parse(call.startedAt)) / 1000);
    const total = letters.ar + letters.en;
    if (total) call.language = letters.ar / total > 0.85 ? "ar" : letters.en / total > 0.85 ? "en" : "mixed";
    if (call.transferReason) call.status = "waiting";
    else if (call.topics.length) call.status = "ai_resolved";
    else call.status = failed ? "failed" : "incomplete";
    if (store.settings.storeTranscripts && transcript.length) {
      store.saveTranscript(call.id, transcript);
      call.hasTranscript = true;
    }
    store.save("calls");
    return call;
  }

  return { call, addText, endTurn, toolRan, transfer, finish };
}

// Calls that were live when the server stopped can never finish by themselves.
export function closeInterruptedCalls(store) {
  let changed = false;
  for (const call of store.calls) {
    if (call.status !== "live") continue;
    call.status = "failed";
    call.endedAt = call.startedAt;
    changed = true;
  }
  if (changed) store.save("calls");
}

const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : null);
const average = (values) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null);
const isOverdue = (ticket, now) => ticket.status !== "closed" && ticket.dueAt && Date.parse(ticket.dueAt) < now;

function totals(calls) {
  const ended = calls.filter((call) => call.status !== "live");
  return {
    calls: calls.length,
    aiRate: percent(ended.filter((call) => call.status === "ai_resolved").length, ended.length),
    handoffs: ended.filter((call) => call.transferReason).length,
    avgSec: average(ended.filter((call) => call.durationSec > 0).map((call) => call.durationSec)),
  };
}

// `offset` is the browser's getTimezoneOffset(), so "today" is the viewer's day.
export function overview(store, days, offset, now = Date.now()) {
  const day = 86_400_000;
  const shift = offset * 60_000;
  const midnight = Math.floor((now - shift) / day) * day + shift;
  const from = midnight - (days - 1) * day;
  const inRange = (start, end) => store.calls.filter((call) => {
    const at = Date.parse(call.startedAt);
    return at >= start && at <= end;
  });
  const current = inRange(from, now);
  const previous = inRange(from - days * day, now - days * day);

  const step = days === 1 ? 3_600_000 : day;
  const buckets = Array.from({ length: days === 1 ? 24 : days }, (_, index) => ({ at: new Date(from + index * step).toISOString(), ai: 0, handoff: 0, other: 0 }));
  for (const call of current) {
    const bucket = buckets[Math.floor((Date.parse(call.startedAt) - from) / step)];
    if (!bucket) continue;
    bucket[call.transferReason ? "handoff" : call.status === "ai_resolved" ? "ai" : "other"] += 1;
  }

  const count = (values) => Object.entries(values.reduce((all, value) => ({ ...all, [value]: (all[value] || 0) + 1 }), {}))
    .map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value);
  const waiting = store.calls.filter((call) => call.status === "waiting");
  return {
    current: totals(current), previous: totals(previous), buckets,
    reasons: count(current.map((call) => call.transferReason).filter(Boolean)),
    topics: count(current.flatMap((call) => call.topics)),
    attention: {
      waiting: waiting.length,
      oldestWaiting: waiting.map((call) => call.transferredAt).sort()[0] || null,
      overdue: store.tickets.filter((ticket) => isOverdue(ticket, now)).length,
      unassigned: store.tickets.filter((ticket) => ticket.status !== "closed" && !ticket.ownerId).length,
      offers: store.offerRequests.filter((item) => (item.status || "new") === "new").length,
    },
  };
}

export function performance(store, userId, days, offset = 0, now = Date.now()) {
  const day = 86_400_000;
  const from = now - days * day;
  const since = (value) => value && Date.parse(value) >= from;
  const taken = store.calls.filter((call) => call.ownerId === userId && since(call.takenAt));
  const tickets = store.tickets.filter((ticket) => ticket.ownerId === userId);
  // The chart always covers whole days in the viewer's time zone, a week at least.
  const shift = offset * 60_000;
  const length = Math.max(days, 7);
  const first = Math.floor((now - shift) / day) * day + shift - (length - 1) * day;
  const daily = Array.from({ length }, (_, index) => ({ at: new Date(first + index * day).toISOString(), taken: 0, resolved: 0 }));
  for (const call of store.calls) {
    if (call.ownerId !== userId) continue;
    const slot = (value) => daily[Math.floor((Date.parse(value) - first) / day)];
    if (call.takenAt && slot(call.takenAt)) slot(call.takenAt).taken += 1;
    if (call.status === "resolved" && call.resolvedAt && slot(call.resolvedAt)) slot(call.resolvedAt).resolved += 1;
  }
  return {
    daily,
    taken: taken.length,
    resolved: store.calls.filter((call) => call.ownerId === userId && call.status === "resolved" && since(call.resolvedAt)).length,
    openCases: store.calls.filter((call) => call.ownerId === userId && call.status === "in_progress").length,
    avgPickupSec: average(taken.map((call) => (Date.parse(call.takenAt) - Date.parse(call.transferredAt)) / 1000)),
    ticketsClosed: tickets.filter((ticket) => ticket.status === "closed" && since(ticket.closedAt)).length,
    openTickets: tickets.filter((ticket) => ticket.status !== "closed").length,
    overdue: tickets.filter((ticket) => isOverdue(ticket, now)).length,
  };
}
