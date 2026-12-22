// Approvals follow the task they are about: the same readers, and no approval on a task
// that has already closed.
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
  return { status: response.status, json };
}

const login = (email, password) => call("/api/v1/auth/login", { method: "POST", body: { email, password } });
const ids = (listing) => (listing.json?.approvals ?? []).map((approval) => approval.id);

test("an auditor reads approvals of tasks they are not assigned to", { skip }, async () => {
  const stamp = Date.now();
  const owner = (await login(EMAIL, PASSWORD)).json.token;
  const password = "Member-Password-2026";

  const department = await call("/api/v1/departments", {
    method: "POST",
    token: owner,
    body: { nameAr: `قسم الموافقات ${stamp}` }
  });
  assert.equal(department.status, 201, JSON.stringify(department.json));
  const departmentId = department.json.department.id;

  const agent = await call("/api/v1/agents", {
    method: "POST",
    token: owner,
    body: { name: `Agent ${stamp}`, provider: "external", role: "operations", departmentId }
  });
  assert.equal(agent.status, 201, JSON.stringify(agent.json));

  const task = await call("/api/v1/tasks", {
    method: "POST",
    token: owner,
    body: {
      title: `Approval task ${stamp}`,
      departmentId,
      assigneeAgentId: agent.json.agent.id,
      deliverable: "Something an agent does",
      acceptanceCriteria: ["It is done"]
    }
  });
  assert.equal(task.status, 201, JSON.stringify(task.json));
  const taskId = task.json.task.id;

  const request = await call("/api/v1/approvals", {
    method: "POST",
    token: owner,
    body: { taskId, reason: "before it closes" }
  });
  assert.equal(request.status, 201, JSON.stringify(request.json));
  const approvalId = request.json.approval.id;

  const auditorEmail = `auditor-${stamp}@example.test`;
  await call("/api/v1/users", {
    method: "POST",
    token: owner,
    body: { displayName: "Auditor", email: auditorEmail, role: "AUDITOR", password }
  });
  const auditor = (await login(auditorEmail, password)).json.token;

  assert.ok(
    ids(await call("/api/v1/approvals", { token: auditor })).includes(approvalId),
    "an auditor sees the requests on tasks they do not own"
  );

  const outsiderEmail = `outsider-${stamp}@example.test`;
  await call("/api/v1/users", {
    method: "POST",
    token: owner,
    body: { displayName: "Outsider", email: outsiderEmail, role: "AGENT", password }
  });
  const outsider = (await login(outsiderEmail, password)).json.token;
  assert.ok(
    !ids(await call("/api/v1/approvals", { token: outsider })).includes(approvalId),
    "a member with no part in the task does not"
  );

  const decision = await call(`/api/v1/approvals?id=${approvalId}`, {
    method: "PATCH",
    token: auditor,
    body: { approved: true, decisionNote: "an auditor must not decide" }
  });
  assert.equal(decision.status, 403, "reading does not grant deciding");
});

test("a completed task takes no approval, and none can be decided after it closes", { skip }, async () => {
  const stamp = Date.now();
  const owner = (await login(EMAIL, PASSWORD)).json.token;

  const department = await call("/api/v1/departments", {
    method: "POST",
    token: owner,
    body: { nameAr: `قسم مقفول ${stamp}` }
  });
  const departmentId = department.json.department.id;

  const task = await call("/api/v1/tasks", {
    method: "POST",
    token: owner,
    body: {
      title: `Closing task ${stamp}`,
      departmentId,
      assignedUserId: (await call("/api/v1/me", { token: owner })).json.user.id,
      deliverable: "Something a person does",
      acceptanceCriteria: ["It is done"]
    }
  });
  assert.equal(task.status, 201, JSON.stringify(task.json));
  const taskId = task.json.task.id;

  // The workflow moves NEW -> IN_PROGRESS -> REVIEW -> COMPLETED; each step carries the
  // version the caller is looking at, so the task is re-read between them.
  let version = task.json.task.version;
  for (const status of ["IN_PROGRESS", "REVIEW"]) {
    const step = await call(`/api/v1/tasks?id=${taskId}`, {
      method: "PATCH",
      token: owner,
      body: { status, version }
    });
    assert.equal(step.status, 200, `moving to ${status}: ${JSON.stringify(step.json)}`);
    version = step.json.task.version;
  }
  const done = await call(`/api/v1/tasks?id=${taskId}`, {
    method: "PATCH",
    token: owner,
    body: { status: "COMPLETED", evidence: ["done"], version }
  });
  assert.equal(done.status, 200, JSON.stringify(done.json));

  const refused = await call("/api/v1/approvals", {
    method: "POST",
    token: owner,
    body: { taskId, reason: "too late" }
  });
  assert.equal(refused.status, 409, `a completed task must answer 409: ${JSON.stringify(refused.json)}`);
});
