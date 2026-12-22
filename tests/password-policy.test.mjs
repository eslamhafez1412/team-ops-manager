// One password policy, wherever a password is chosen.
//
// A password needs 10 characters with a letter and a digit, whether it comes with the
// account or replaces one.
import test from "node:test";
import assert from "node:assert/strict";
import { changePasswordSchema, createUserSchema } from "../dist/api/_lib/schemas.js";

const change = (newPassword) =>
  changePasswordSchema.safeParse({ currentPassword: "old-password-1", newPassword });

test("a new password needs ten characters, a letter and a digit", () => {
  assert.equal(change("short1").success, false);
  assert.equal(change("allletters").success, false, "ten letters without a digit is refused");
  assert.equal(change("1234567890").success, false, "ten digits without a letter is refused");
  assert.equal(change("longenough1").success, true);
});

test("the schema says why a password was refused", () => {
  const letters = change("allletters");
  assert.equal(letters.success, false);
  assert.ok(
    (letters.error?.issues ?? []).some((issue) => /digit/i.test(issue.message)),
    JSON.stringify(letters.error?.issues)
  );
});

test("creating an account uses the same rule as changing a password", () => {
  const base = { displayName: "New Person", email: "person@example.com", role: "AGENT" };
  assert.equal(createUserSchema.safeParse({ ...base, password: "eight888" }).success, false);
  assert.equal(createUserSchema.safeParse({ ...base, password: "allletters" }).success, false);
  assert.equal(createUserSchema.safeParse({ ...base, password: "longenough1" }).success, true);
});
