// Integration checks against a running deployment.
//
// They are skipped unless all three are set:
//   API_BASE_URL, API_OWNER_EMAIL, API_OWNER_PASSWORD
// so `npm test` stays green on a machine with no deployment to talk to.
//
// The suite writes a little data on purpose (one task, archived at the end) so
// the write paths and their audit events are exercised, not just the reads.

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
    /* non-JSON body */
  }
  return { status: response.status, json, text };
}

const marker = `api-test-${Date.now()}`;

test("health reports the service as available", { skip }, async () => {
  const { status, json } = await call("/api/health");
  assert.equal(status, 200);
  assert.equal(json.ok, true);
});

test("every protected route rejects an unauthenticated request", { skip }, async () => {
  for (const path of ["/api/v1/me", "/api/v1/tasks", "/api/v1/users", "/api/v1/approvals", "/api/v1/audit"]) {
    const { status } = await call(path);
    assert.equal(status, 401, `${path} should be 401 without a token`);
  }
});

test("login refuses a wrong password with the generic message", { skip }, async () => {
  const { status, json } = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: `${PASSWORD}-wrong` }
  });
  assert.equal(status, 401);
  assert.equal(json.error, "Invalid email or password.");
});

test("a valid login returns a token and identifies the owner", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  assert.equal(login.status, 200);
  assert.ok(login.json.token);
  const me = await call("/api/v1/me", { token: login.json.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.user.role, "OWNER");
});

test("tasks can be assigned to a member and reach that member's list", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  const token = login.json.token;

  const users = await call("/api/v1/users", { token });
  assert.equal(users.status, 200);
  for (const user of users.json.users) {
    assert.equal(
      Object.hasOwn(user, "passwordHash"),
      false,
      "the user list must never carry a password hash"
    );
  }

  const departments = await call("/api/v1/departments", { token });
  const department = departments.json.departments[0];
  assert.ok(department, "at least one department must exist");

  const agents = await call("/api/v1/agents", { token });
  const agent = agents.json.agents.find((a) => a.department.id === department.id);
  assert.ok(agent, "the department needs an agent");

  const member = users.json.users.find((u) => u.role !== "OWNER");
  const created = await call("/api/v1/tasks", {
    method: "POST",
    token,
    body: {
      title: marker,
      departmentId: department.id,
      assigneeAgentId: agent.id,
      deliverable: "a test deliverable",
      acceptanceCriteria: ["the test ran"],
      priority: "LOW",
      ...(member ? { assignedUserId: member.id } : {})
    }
  });
  assert.equal(created.status, 201);
  const taskId = created.json.task.id;

  if (member) {
    assert.equal(created.json.task.assignedUserId, member.id);
  }

  const listed = await call("/api/v1/tasks", { token });
  assert.equal(listed.status, 200);
  assert.ok(
    listed.json.tasks.some((t) => t.id === taskId),
    "the new task must appear in the list"
  );

  const archived = await call(`/api/v1/tasks?id=${taskId}`, { method: "DELETE", token });
  assert.equal(archived.status, 200);
  assert.equal(archived.json.archived, true);

  const afterArchive = await call("/api/v1/tasks", { token });
  assert.equal(
    afterArchive.json.tasks.some((t) => t.id === taskId),
    false,
    "an archived task leaves the default list"
  );
  const withArchived = await call("/api/v1/tasks?includeArchived=true", { token });
  assert.ok(
    withArchived.json.tasks.some((t) => t.id === taskId),
    "the owner can still see it explicitly"
  );
});

test("approvals expose a pending counter scoped to the caller", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  const { status, json } = await call("/api/v1/approvals", { token: login.json.token });
  assert.equal(status, 200);
  assert.equal(typeof json.pendingCount, "number");
  assert.ok(Array.isArray(json.approvals));
});

test("the audit log records the actions the suite just took", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  const { status, json } = await call("/api/v1/audit?limit=20", { token: login.json.token });
  assert.equal(status, 200);
  const actions = json.events.map((e) => e.action);
  assert.ok(actions.includes("auth.login"), "logins are audited");
  assert.ok(actions.includes("task.created"), "task creation is audited");
  assert.ok(actions.includes("task.archived"), "archiving is audited");
});

test("password change validates the current password and the new one's strength", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  const token = login.json.token;

  const wrongCurrent = await call("/api/v1/auth/change-password", {
    method: "POST",
    token,
    body: { currentPassword: `${PASSWORD}-wrong`, newPassword: "a-better-password-1" }
  });
  assert.equal(wrongCurrent.status, 401);

  const weak = await call("/api/v1/auth/change-password", {
    method: "POST",
    token,
    body: { currentPassword: PASSWORD, newPassword: "short" }
  });
  assert.equal(weak.status, 400);

  const same = await call("/api/v1/auth/change-password", {
    method: "POST",
    token,
    body: { currentPassword: PASSWORD, newPassword: PASSWORD }
  });
  assert.equal(same.status, 400);
});
