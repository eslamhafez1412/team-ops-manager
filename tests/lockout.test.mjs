// The lockout rules: the counter restarts after a lock expires, and LOCKED is only
// reachable with the correct password, so the answer does not reveal whether an
// account exists to someone who does not already know it.
import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FAILED_ATTEMPTS,
  LOCK_MINUTES,
  isLocked,
  lockUntilFor,
  lockRefusal,
  nextFailedLoginCount
} from "../dist/api/_lib/lockout.js";

const now = Date.UTC(2026, 11, 22, 20, 0, 0);

test("a lock that has not expired is still a lock", () => {
  assert.equal(isLocked({ failedLoginCount: 5, lockedUntil: new Date(now + 60_000) }, now), true);
  assert.equal(isLocked({ failedLoginCount: 5, lockedUntil: new Date(now - 1) }, now), false);
  assert.equal(isLocked({ failedLoginCount: 0, lockedUntil: null }, now), false);
});

test("the fifth failure locks the account for the documented minutes", () => {
  assert.equal(lockUntilFor(MAX_FAILED_ATTEMPTS - 1, now), null);
  const lock = lockUntilFor(MAX_FAILED_ATTEMPTS, now);
  assert.ok(lock instanceof Date);
  assert.equal(lock.getTime(), now + LOCK_MINUTES * 60 * 1000);
});

test("a failure inside the lock keeps counting up", () => {
  const count = nextFailedLoginCount({ failedLoginCount: 3, lockedUntil: new Date(now + 60_000) }, now);
  assert.equal(count, 4);
});

test("the count restarts after the lock expires, so one bad password does not re-lock", () => {
  const expired = { failedLoginCount: 7, lockedUntil: new Date(now - 1) };
  const count = nextFailedLoginCount(expired, now);
  assert.equal(count, 1);
  assert.equal(lockUntilFor(count, now), null, "one failure after the lock must not lock again");
});

test("LOCKED needs the right password, so an unknown address and a locked account answer the same", () => {
  assert.equal(lockRefusal({ known: false, passwordOk: false, locked: false }), null);
  assert.equal(lockRefusal({ known: true, passwordOk: false, locked: false }), null);
  assert.equal(
    lockRefusal({ known: true, passwordOk: false, locked: true }),
    null,
    "a locked account must not announce itself to a wrong password"
  );
  assert.equal(lockRefusal({ known: true, passwordOk: true, locked: true }), "LOCKED");
  assert.equal(lockRefusal({ known: true, passwordOk: true, locked: false }), null);
});
