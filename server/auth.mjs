import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { nextId } from "./store.mjs";

const scryptAsync = promisify(scrypt);
const sessionHours = 12;
const cookieName = "callai_session";
export const minPasswordLength = 10;

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

export function hashSecret(secret) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(secret, salt, 32).toString("hex")}`;
}

function sameSecret(stored, derived) {
  const expected = Buffer.from(stored.split(":")[1], "hex");
  return expected.length === derived.length && timingSafeEqual(expected, derived);
}

export function checkSecretSync(secret, stored) {
  return sameSecret(stored, scryptSync(secret, Buffer.from(stored.split(":")[0], "hex"), 32));
}

async function checkSecret(secret, stored) {
  return sameSecret(stored, await scryptAsync(secret, Buffer.from(stored.split(":")[0], "hex"), 32));
}

export const generatePassword = () => randomBytes(12).toString("base64url");
const unknownUserHash = hashSecret("no such user");

export function createAuth(store, env = {}) {
  const firstPasswordFile = path.join(store.dir, "first-admin-password.txt");
  const failures = new Map();

  function writeFirstPassword(admin) {
    const password = generatePassword();
    admin.passwordHash = hashSecret(password);
    admin.mustChangePassword = true;
    writeFileSync(firstPasswordFile, `${admin.login}\n${password}\n`, { encoding: "utf8", mode: 0o600 });
    console.log(`Admin sign-in details were written to ${firstPasswordFile}`);
  }

  // The first start creates one admin. The password comes from ADMIN_PASSWORD,
  // or is generated and written to a file that only the server owner can read.
  function ensureAdmin() {
    if (store.employees.some((item) => item.role === "admin")) return;
    const admin = {
      id: nextId("EM", store.employees), login: String(env.ADMIN_LOGIN || "admin").toLowerCase(), name: "Admin", role: "admin",
      department: "management", languages: "both", status: "available", active: true, createdAt: new Date().toISOString(),
    };
    if (env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length >= minPasswordLength) {
      admin.passwordHash = hashSecret(env.ADMIN_PASSWORD);
      admin.mustChangePassword = true;
    } else {
      if (env.ADMIN_PASSWORD) console.warn(`ADMIN_PASSWORD is shorter than ${minPasswordLength} characters and was ignored.`);
      writeFirstPassword(admin);
    }
    store.employees.push(admin);
    store.save("employees");
  }

  function resetAdmin() {
    const admin = store.employees.find((item) => item.role === "admin");
    if (!admin) return ensureAdmin();
    admin.active = true;
    writeFirstPassword(admin);
    store.save("employees");
    dropSessions(admin.id);
  }

  function recentFailures(key) {
    const recent = (failures.get(key) || []).filter((at) => at > Date.now() - 15 * 60_000);
    if (recent.length) failures.set(key, recent);
    else failures.delete(key);
    return recent;
  }

  async function login(name, password, ip) {
    const key = String(name || "").trim().toLowerCase().slice(0, 120);
    const keys = [[`${ip}|${key}`, 5], [ip, 30]];
    if (keys.some(([id, limit]) => recentFailures(id).length >= limit)) return { error: "too_many_attempts", status: 429 };
    // Count the attempt before the slow check, so parallel guesses are limited too.
    for (const [id] of keys) failures.set(id, [...recentFailures(id), Date.now()]);
    const user = store.employees.find((item) => item.login === key && item.active);
    const valid = await checkSecret(String(password || ""), user?.passwordHash || unknownUserHash);
    if (!user || !valid) return { error: "bad_credentials", status: 401 };
    for (const [id] of keys) failures.set(id, recentFailures(id).slice(0, -1));
    failures.delete(keys[0][0]);
    return { user, token: openSession(user.id) };
  }

  function openSession(userId) {
    const token = randomBytes(32).toString("base64url");
    const now = Date.now();
    store.sessions = store.sessions.filter((item) => item.expiresAt > now);
    store.sessions.push({ id: sha256(token), userId, expiresAt: now + sessionHours * 3_600_000 });
    store.save("sessions");
    return token;
  }

  function tokenFrom(request) {
    const match = (request.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${cookieName}=([\\w-]+)`));
    return match ? match[1] : "";
  }

  function userFrom(request) {
    const token = tokenFrom(request);
    if (!token) return null;
    const session = store.sessions.find((item) => item.id === sha256(token) && item.expiresAt > Date.now());
    return (session && store.employees.find((item) => item.id === session.userId && item.active)) || null;
  }

  function logout(request) {
    const id = sha256(tokenFrom(request));
    store.sessions = store.sessions.filter((item) => item.id !== id);
    store.save("sessions");
  }

  function dropSessions(userId) {
    store.sessions = store.sessions.filter((item) => item.userId !== userId);
    store.save("sessions");
  }

  async function changePassword(user, current, next) {
    if (!(await checkSecret(String(current || ""), user.passwordHash))) return { error: "wrong_password" };
    if (String(next || "").length < minPasswordLength) return { error: "password_short" };
    if (next === current) return { error: "password_same" };
    user.passwordHash = hashSecret(String(next));
    user.mustChangePassword = false;
    store.save("employees");
    dropSessions(user.id);
    if (user.role === "admin" && existsSync(firstPasswordFile)) rmSync(firstPasswordFile);
    return { token: openSession(user.id) };
  }

  function cookie(request, token) {
    const secure = request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    const age = token ? sessionHours * 3600 : 0;
    return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
  }

  return { ensureAdmin, resetAdmin, login, logout, userFrom, dropSessions, changePassword, cookie };
}

// Browsers always send Origin on writes and WebSockets. It must be this site.
export function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}
