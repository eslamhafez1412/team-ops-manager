// Phase 1.3 acceptance test: two parallel changes to the same task.
// Runs only when API_BASE_URL, API_OWNER_EMAIL and API_OWNER_PASSWORD are set.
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

test("two parallel changes to the same task: one wins, the other gets 409", { skip }, async () => {
  const login = await call("/api/v1/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD }
  });
  assert.equal(login.status, 200, "login must succeed");
  const token = login.json.token;

  const departments = await call("/api/v1/departments", { token });
  const department = departments.json.departments[0];
  const agents = await call("/api/v1/agents", { token });
  const agent = agents.json.agents.find((a) => a.department.id === department.id);

  const created = await call("/api/v1/tasks", {
    method: "POST",
    token,
    body: {
      title: `concurrency-${Date.now()}`,
      departmentId: department.id,
      assigneeAgentId: agent.id,
      deliverable: "one winner",
      acceptanceCriteria: ["the loser is refused"],
      priority: "LOW"
    }
  });
  assert.equal(created.status, 201);
  const taskId = created.json.task.id;
  const version = created.json.task.version;
  assert.equal(typeof version, "number", "the task must expose its version");

  // Two callers hold the same version and change the status at the same moment.
  const [first, second] = await Promise.all([
    call(`/api/v1/tasks?id=${taskId}`, { method: "PATCH", token, body: { status: "IN_PROGRESS", version } }),
    call(`/api/v1/tasks?id=${taskId}`, { method: "PATCH", token, body: { status: "BLOCKED", version } })
  ]);

  const statuses = [first.status, second.status].sort();
  assert.deepEqual(
    statuses,
    [200, 409],
    `expected one 200 and one 409, got ${first.status} and ${second.status}`
  );

  const loser = first.status === 409 ? first : second;
  assert.equal(loser.json.code, "VERSION_CONFLICT");
  assert.equal(typeof loser.json.currentVersion, "number");
  assert.ok(loser.json.error.length > 10, "the conflict must explain itself");

  // The winner's change is the one on the row, and the version moved by exactly one.
  const after = await call("/api/v1/tasks", { token });
  const row = after.json.tasks.find((t) => t.id === taskId);
  assert.ok(row);
  assert.equal(row.version, version + 1);

  await call(`/api/v1/tasks?id=${taskId}`, { method: "DELETE", token });
});
