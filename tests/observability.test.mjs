// Phase 2.2 + 2.3: the unified error shape, the request id, and the sensitive-op alerts.
import test from "node:test";
import assert from "node:assert/strict";

const BASE = process.env.API_BASE_URL;
const EMAIL = process.env.API_OWNER_EMAIL;
const PASSWORD = process.env.API_OWNER_PASSWORD;
const skip =
  BASE && EMAIL && PASSWORD ? false : "set API_BASE_URL, API_OWNER_EMAIL and API_OWNER_PASSWORD to run";

async function call(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  return { status: response.status, json, requestIdHeader: response.headers.get("x-request-id") };
}

test("a bad body answers 400 in the unified shape with a request id", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  const res = await call("/api/v1/tasks", { method: "POST", token: login.json.token, body: { title: 5 } });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, "BAD_REQUEST");
  assert.ok(res.json.requestId, "every failure carries a requestId");
  assert.ok(Array.isArray(res.json.details), "the invalid fields are named");
  assert.equal(res.requestIdHeader, res.json.requestId, "the header and the body agree");
  assert.equal(
    /at \/|node_modules|prisma/i.test(JSON.stringify(res.json)),
    false,
    "no internal detail leaks"
  );
});

test("a refused permission answers 403 with the same shape", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  const stamp = Date.now();
  const email = `observer-${stamp}@example.test`;
  await call("/api/v1/users", {
    method: "POST",
    token: login.json.token,
    body: { displayName: "observer", email, role: "AUDITOR", password: "Member-Password-2026" }
  });
  const session = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email, password: "Member-Password-2026" }
  });
  const denied = await call("/api/v1/users", { token: session.json.token });
  assert.equal(denied.status, 403);
  assert.equal(denied.json.code, "FORBIDDEN");
  assert.ok(denied.json.requestId);
});

test("a sensitive change raises an alert event in the audit log", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  const token = login.json.token;
  const stamp = Date.now();
  const email = `promote-${stamp}@example.test`;
  const created = await call("/api/v1/users", {
    method: "POST",
    token,
    body: { displayName: "promote", email, role: "AGENT", password: "Member-Password-2026" }
  });
  assert.equal(created.status, 201);
  const promoted = await call(`/api/v1/users?id=${created.json.user.id}`, {
    method: "PATCH",
    token,
    body: { role: "COORDINATOR" }
  });
  assert.equal(promoted.status, 200);

  const audit = await call("/api/v1/audit?limit=50", { token });
  const actions = audit.json.events.map((e) => e.action);
  assert.ok(actions.includes("alert.role_changed"), "a role change is alerted");
});
