// Phase 1.1 + 1.2 acceptance tests: token lifecycle and the RBAC matrix.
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

test("login issues a 15-30 minute access token plus a refresh token", { skip }, async () => {
  const res = await login(EMAIL, PASSWORD);
  assert.equal(res.status, 200);
  assert.ok(res.json.refreshToken, "a refresh token must come back");
  const lifetime = (new Date(res.json.expiresAt).getTime() - Date.now()) / 1000;
  assert.ok(lifetime > 840 && lifetime <= 1800, `access lifetime was ${lifetime}s`);
});

test("a refresh token works once, and replaying it kills the session family", { skip }, async () => {
  const first = await login(EMAIL, PASSWORD);
  const rotated = await call("/api/v1/auth/refresh", {
    method: "POST",
    body: { refreshToken: first.json.refreshToken }
  });
  assert.equal(rotated.status, 200);
  assert.ok(rotated.json.token && rotated.json.refreshToken);
  assert.notEqual(rotated.json.refreshToken, first.json.refreshToken, "the refresh token must rotate");

  const replay = await call("/api/v1/auth/refresh", {
    method: "POST",
    body: { refreshToken: first.json.refreshToken }
  });
  assert.equal(replay.status, 401);
  assert.equal(replay.json.code, "reused");

  const afterReuse = await call("/api/v1/auth/refresh", {
    method: "POST",
    body: { refreshToken: rotated.json.refreshToken }
  });
  assert.equal(afterReuse.status, 401, "reuse must retire every token in the family");
});

test("sign-out revokes the refresh token", { skip }, async () => {
  const session = await login(EMAIL, PASSWORD);
  const out = await call("/api/v1/auth/logout", {
    method: "POST",
    body: { refreshToken: session.json.refreshToken }
  });
  assert.equal(out.status, 200);
  assert.equal(out.json.revoked, true);
  const reused = await call("/api/v1/auth/refresh", {
    method: "POST",
    body: { refreshToken: session.json.refreshToken }
  });
  assert.equal(reused.status, 401);
});

test(
  "the plan's role matrix holds: users=owner, audit=auditor, departments=department_manager, agents=manager",
  { skip },
  async () => {
    const owner = await login(EMAIL, PASSWORD);
    const ownerToken = owner.json.token;
    const stamp = Date.now();
    const password = "Member-Password-2026";

    let memberCount = 0;
    async function makeMember(role) {
      memberCount += 1;
      const email = `${role.toLowerCase()}-${stamp}-${memberCount}@example.test`;
      const created = await call("/api/v1/users", {
        method: "POST",
        token: ownerToken,
        body: { displayName: role, email, role, password }
      });
      assert.equal(created.status, 201, `creating a ${role} must succeed: ${JSON.stringify(created.json)}`);
      const session = await login(email, password);
      assert.equal(session.status, 200, `${role} must be able to sign in`);
      return session.json.token;
    }

    const auditor = await makeMember("AUDITOR");
    assert.equal(
      (await call("/api/v1/audit", { token: auditor })).status,
      200,
      "auditor reads the audit log"
    );
    assert.equal(
      (await call("/api/v1/users", { token: auditor })).status,
      403,
      "auditor cannot list accounts"
    );
    assert.equal(
      (
        await call("/api/v1/agents", {
          method: "POST",
          token: auditor,
          body: { name: "x", provider: "x", role: "x", departmentId: "x" }
        })
      ).status,
      403,
      "auditor cannot manage agents"
    );

    const departmentManager = await makeMember("DEPARTMENT_MANAGER");
    // The manager edits the department they manage (tests/departments.test.mjs); the
    // shape of the organization stays the owner's call.
    const dept = await call("/api/v1/departments", {
      method: "POST",
      token: departmentManager,
      body: { nameAr: `قسم ${stamp}` }
    });
    assert.equal(dept.status, 403, "department_manager cannot create a department");
    assert.equal(
      (await call("/api/v1/audit", { token: departmentManager })).status,
      403,
      "department_manager cannot read the audit log"
    );

    const manager = await makeMember("MANAGER");
    const departments = await call("/api/v1/departments", { token: ownerToken });
    const departmentId = departments.json.departments[0].id;
    const agent = await call("/api/v1/agents", {
      method: "POST",
      token: manager,
      body: { name: `وكيل ${stamp}`, provider: "test", role: "test", departmentId }
    });
    assert.equal(agent.status, 201, "manager manages agents");
    assert.equal(
      (await call("/api/v1/users", { token: manager })).status,
      403,
      "manager cannot list accounts"
    );

    assert.equal(
      (await call("/api/v1/users", { token: ownerToken })).status,
      200,
      "owner keeps the account list"
    );
    assert.equal(
      (await call("/api/v1/audit", { token: ownerToken })).status,
      200,
      "owner keeps the audit log"
    );
  }
);
