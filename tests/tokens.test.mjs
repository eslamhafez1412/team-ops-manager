import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveAccessTtl,
  signToken,
  verifyToken,
  ACCESS_TOKEN_MIN_SECONDS,
  ACCESS_TOKEN_MAX_SECONDS
} from "../dist/api/_lib/tokens.js";

const SECRET = "x".repeat(48);

test("the access token lifetime is clamped into 15-30 minutes", () => {
  assert.equal(resolveAccessTtl("60"), ACCESS_TOKEN_MIN_SECONDS);
  assert.equal(resolveAccessTtl("43200"), ACCESS_TOKEN_MAX_SECONDS);
  assert.equal(resolveAccessTtl("1200"), 1200);
  assert.equal(resolveAccessTtl(undefined), 1200);
});

test("a signed token verifies and carries the session epoch", () => {
  const { token, expiresAt } = signToken("local:abc", SECRET, 1200, 7);
  const payload = verifyToken(token, SECRET);
  assert.ok(payload);
  assert.equal(payload.sub, "local:abc");
  assert.equal(payload.tv, 7);
  const lifetime = (new Date(expiresAt).getTime() - Date.now()) / 1000;
  assert.ok(lifetime > 1150 && lifetime <= 1200, `lifetime was ${lifetime}`);
});

test("a tampered payload is rejected", () => {
  const { token } = signToken("local:abc", SECRET, 1200, 0);
  const [h, , s] = token.split(".");
  const forged = Buffer.from(
    JSON.stringify({ sub: "local:attacker", tv: 0, iat: 1, exp: 9999999999 })
  ).toString("base64url");
  assert.equal(verifyToken(`${h}.${forged}.${s}`, SECRET), null);
});

test("an expired token is rejected", () => {
  const { token } = signToken("local:abc", SECRET, -10, 0);
  assert.equal(verifyToken(token, SECRET), null);
});

test("a token signed with another secret is rejected", () => {
  const { token } = signToken("local:abc", SECRET, 1200, 0);
  assert.equal(verifyToken(token, "y".repeat(48)), null);
});
