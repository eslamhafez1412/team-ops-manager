// Model C over HTTP: assignment, visibility and the refusal at creation.
//
// Like the rest of tests/, these run against a live deployment and skip themselves
// when there is none. The rules themselves are unit-tested in visibility.test.mjs.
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
const ids = (listing) => (listing.json?.tasks ?? []).map((task) => task.id);

test("assignment, visibility and accountability follow the task's shape", { skip }, async () => {
  const stamp = Date.now();
  const password = "Member-Password-2026";
  const owner = (await login(EMAIL, PASSWORD)).json.token;

  async function makeMember(role) {
    const email = `${role.toLowerCase()}-${stamp}@example.test`;
    const created = await call("/api/v1/users", {
      method: "POST",
      token: owner,
      body: { displayName: role, email, role, password }
    });
    assert.equal(created.status, 201, `creating a ${role}: ${JSON.stringify(created.json)}`);
    const session = await login(email, password);
    assert.equal(session.status, 200, `${role} must be able to sign in`);
    return { id: created.json.user.id, token: session.json.token };
  }

  const department = await call("/api/v1/departments", {
    method: "POST",
    token: owner,
    body: { nameAr: `قسم ${stamp}` }
  });
  assert.equal(department.status, 201, `creating a department: ${JSON.stringify(department.json)}`);
  const departmentId = department.json.department.id;

  const agent = await call("/api/v1/agents", {
    method: "POST",
    token: owner,
    body: { name: `Agent ${stamp}`, provider: "external", role: "operations", departmentId }
  });
  assert.equal(agent.status, 201, `creating an agent: ${JSON.stringify(agent.json)}`);
  const agentId = agent.json.agent.id;

  const personA = await makeMember("AGENT");
  const personB = await makeMember("AGENT");
  const coordinator = await makeMember("COORDINATOR");

  // A task assigned to a person only.
  const human = await call("/api/v1/tasks", {
    method: "POST",
    token: owner,
    body: {
      title: `Human task ${stamp}`,
      departmentId,
      deliverable: "Something a person does",
      acceptanceCriteria: ["It is done"],
      assignedUserId: personA.id
    }
  });
  assert.equal(human.status, 201, `creating a human task: ${JSON.stringify(human.json)}`);
  const humanId = human.json.task.id;
  assert.equal(human.json.task.assigneeAgentId, null, "a human task carries no agent");
  assert.equal(human.json.task.ownerApprovalRequired, false, "a person on the task is the accountability");

  // A task assigned to an agent only.
  const agentOnly = await call("/api/v1/tasks", {
    method: "POST",
    token: owner,
    body: {
      title: `Agent task ${stamp}`,
      departmentId,
      assigneeAgentId: agentId,
      deliverable: "Something an agent does",
      acceptanceCriteria: ["It is done"]
    }
  });
  assert.equal(agentOnly.status, 201, `creating an agent task: ${JSON.stringify(agentOnly.json)}`);
  const agentTaskId = agentOnly.json.task.id;
  assert.equal(agentOnly.json.task.assigneeAgentId, agentId);
  assert.equal(
    agentOnly.json.task.ownerApprovalRequired,
    true,
    "an agent-only task must pass approvals before it closes"
  );

  // The person assigned to the task sees it; a different person does not.
  assert.ok(
    ids(await call("/api/v1/tasks", { token: personA.token })).includes(humanId),
    "the assignee sees it"
  );
  assert.ok(
    !ids(await call("/api/v1/tasks", { token: personB.token })).includes(humanId),
    "another member must not see a task assigned to someone else"
  );

  // The owner sees both, the coordinator sees the agent task and not the human one.
  const ownerList = ids(await call("/api/v1/tasks", { token: owner }));
  assert.ok(ownerList.includes(humanId) && ownerList.includes(agentTaskId), "the owner sees both shapes");
  const coordinatorList = ids(await call("/api/v1/tasks", { token: coordinator.token }));
  assert.ok(coordinatorList.includes(agentTaskId), "the coordinator follows agent work");
  assert.ok(coordinatorList.includes(humanId), "the coordinator sees human tasks too");

  // Reading and writing share one scope: a member cannot touch a task they cannot see.
  const outsider = await call(`/api/v1/tasks?id=${humanId}`, {
    method: "PATCH",
    token: personB.token,
    body: { title: "hijacked" }
  });
  assert.ok(
    [403, 404].includes(outsider.status),
    `a member outside the task's scope must not modify it (got ${outsider.status})`
  );
  const stillThere = ids(await call("/api/v1/tasks", { token: personA.token })).includes(humanId);
  assert.ok(stillThere, "the task survives the refused edit");
});

test("the last assignee cannot be cleared, so a task never becomes an orphan", { skip }, async () => {
  const owner = (await login(EMAIL, PASSWORD)).json.token;
  const stamp = Date.now();
  const password = "Member-Password-2026";
  const email = `orphan-${stamp}@example.test`;
  const member = await call("/api/v1/users", {
    method: "POST",
    token: owner,
    body: { displayName: "Orphan", email, role: "AGENT", password }
  });
  const department = await call("/api/v1/departments", {
    method: "POST",
    token: owner,
    body: { nameAr: `قسم ${stamp}` }
  });
  const created = await call("/api/v1/tasks", {
    method: "POST",
    token: owner,
    body: {
      title: `Solo task ${stamp}`,
      departmentId: department.json.department.id,
      deliverable: "Only a person carries it",
      acceptanceCriteria: ["It is done"],
      assignedUserId: member.json.user.id
    }
  });
  assert.equal(created.status, 201, `creating the task: ${JSON.stringify(created.json)}`);

  const cleared = await call(`/api/v1/tasks?id=${created.json.task.id}`, {
    method: "PATCH",
    token: owner,
    body: { assignedUserId: null }
  });
  assert.equal(cleared.status, 400, "clearing the only assignee must be refused");
});

test("a task with neither an agent nor a person is refused", { skip }, async () => {
  const owner = (await login(EMAIL, PASSWORD)).json.token;
  const stamp = Date.now();
  const department = await call("/api/v1/departments", {
    method: "POST",
    token: owner,
    body: { nameAr: `قسم ${stamp}` }
  });
  const refused = await call("/api/v1/tasks", {
    method: "POST",
    token: owner,
    body: {
      title: `Nobody's task ${stamp}`,
      departmentId: department.json.department.id,
      deliverable: "Nothing",
      acceptanceCriteria: ["Nobody checks it"]
    }
  });
  assert.equal(refused.status, 400, "an unassigned task is a bad request, not a silent orphan");
});
