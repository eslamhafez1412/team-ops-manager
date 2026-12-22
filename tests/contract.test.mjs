// Phase 4.1: the spec the server publishes must match the routes the server has.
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

const login = () =>
  call("/api/v1/auth/login", { method: "POST", body: { email: EMAIL, password: PASSWORD } });

test("the published spec loads and covers every route the app uses", { skip }, async () => {
  const session = await login();
  const { status, json } = await call("/api/openapi.json", { token: session.json.token });
  assert.equal(status, 200);
  assert.equal(json.openapi, "3.0.3");
  for (const path of [
    "/api/v1/auth/login",
    "/api/v1/auth/refresh",
    "/api/v1/auth/logout",
    "/api/v1/auth/change-password",
    "/api/v1/me",
    "/api/v1/users",
    "/api/v1/audit",
    "/api/v1/departments",
    "/api/v1/agents",
    "/api/v1/tasks",
    "/api/v1/approvals",
    "/api/v1/integration/directory"
  ]) {
    assert.ok(json.paths[path], `${path} must be in the spec`);
  }
});

test("every documented route exists on the server", { skip }, async () => {
  const session = await login();
  const { json } = await call("/api/openapi.json", { token: session.json.token });
  for (const [route, definition] of Object.entries(json.paths)) {
    for (const method of ["get", "post", "patch", "delete"]) {
      if (!definition[method]) continue;
      // No token: a real route answers 401 (or 200 when it is public), never 404.
      const answer = await call(route, { method: method.toUpperCase() });
      assert.notEqual(answer.status, 404, `${method.toUpperCase()} ${route} is documented but missing`);
      assert.ok(
        [200, 400, 401, 405, 429].includes(answer.status),
        `${method.toUpperCase()} ${route} answered ${answer.status}`
      );
    }
  }
});

test("the contract records the permission and the roles behind each gate", { skip }, async () => {
  const session = await login();
  const { json } = await call("/api/openapi.json", { token: session.json.token });
  const users = json.paths["/api/v1/users"];
  assert.equal(users["x-permission"], "users.manage");
  assert.deepEqual(users["x-roles"], ["OWNER"]);
  const audit = json.paths["/api/v1/audit"];
  assert.equal(audit["x-permission"], "audit.read");
  assert.deepEqual(audit["x-roles"], ["OWNER", "AUDITOR"]);
  const departments = json.paths["/api/v1/departments"];
  assert.deepEqual(departments.patch["x-roles"], ["OWNER", "DEPARTMENT_MANAGER"]);
  assert.deepEqual(departments.post["x-roles"], ["OWNER"], "creating a department is the owner's");
  assert.deepEqual(departments.delete["x-roles"], ["OWNER"], "deleting a department is the owner's");
  const agents = json.paths["/api/v1/agents"];
  assert.deepEqual(agents["x-roles"], ["OWNER", "MANAGER"]);
});
