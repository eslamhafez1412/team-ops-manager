// Departments: a manager edits the one department they manage, and nothing else.
//
// These run against a live deployment (the CI integration job provides one) and skip
// themselves when there is none.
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

test("a department manager edits their own department and is refused on another", { skip }, async () => {
  const stamp = Date.now();
  const owner = (await login(EMAIL, PASSWORD)).json.token;

  const mine = await call("/api/v1/departments", {
    method: "POST",
    token: owner,
    body: { nameAr: `قسمي ${stamp}` }
  });
  assert.equal(mine.status, 201, JSON.stringify(mine.json));
  const other = await call("/api/v1/departments", {
    method: "POST",
    token: owner,
    body: { nameAr: `قسم تاني ${stamp}` }
  });
  assert.equal(other.status, 201, JSON.stringify(other.json));

  const managerEmail = `dept-manager-${stamp}@example.test`;
  const managerPassword = "Member-Password-2026";
  const created = await call("/api/v1/users", {
    method: "POST",
    token: owner,
    body: {
      displayName: "Department Manager",
      email: managerEmail,
      role: "DEPARTMENT_MANAGER",
      password: managerPassword,
      departmentId: mine.json.department.id
    }
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const manager = (await login(managerEmail, managerPassword)).json.token;

  const own = await call(`/api/v1/departments?id=${mine.json.department.id}`, {
    method: "PATCH",
    token: manager,
    body: { description: "يديرها مديرها" }
  });
  assert.equal(own.status, 200, `the manager must edit their own department: ${JSON.stringify(own.json)}`);

  const foreign = await call(`/api/v1/departments?id=${other.json.department.id}`, {
    method: "PATCH",
    token: manager,
    body: { description: "مش من حقه" }
  });
  assert.equal(foreign.status, 404, `another department must answer 404: ${JSON.stringify(foreign.json)}`);

  const create = await call("/api/v1/departments", {
    method: "POST",
    token: manager,
    body: { nameAr: `قسم جديد ${stamp}` }
  });
  assert.equal(create.status, 403, "creating a department is the owner's");

  const remove = await call(`/api/v1/departments?id=${mine.json.department.id}`, {
    method: "DELETE",
    token: manager
  });
  assert.equal(remove.status, 403, "deleting a department is the owner's");
});
