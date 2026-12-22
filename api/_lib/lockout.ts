/**
 * The lockout rules for sign-in, written once so they can be read and tested without
 * a database.
 *
 * Two properties matter:
 *  - a lock that has expired starts the count over, so the next single bad password
 *    does not immediately lock the account again for another 15 minutes;
 *  - LOCKED is only reachable with the correct password, so a caller who does not
 *    already know the password cannot tell a locked account from an unknown address.
 */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

export interface LockState {
  failedLoginCount: number;
  lockedUntil: Date | null;
}

export function isLocked(state: LockState | null | undefined, now: number = Date.now()): boolean {
  return Boolean(state?.lockedUntil && state.lockedUntil.getTime() > now);
}

/** The counter the next failure is recorded as: it restarts once a lock has expired. */
export function nextFailedLoginCount(state: LockState, now: number = Date.now()): number {
  const expired = state.lockedUntil !== null && state.lockedUntil.getTime() <= now;
  return expired ? 1 : state.failedLoginCount + 1;
}

/** The lock to record with a failure count, or null when the account stays open. */
export function lockUntilFor(failedLoginCount: number, now: number = Date.now()): Date | null {
  return failedLoginCount >= MAX_FAILED_ATTEMPTS ? new Date(now + LOCK_MINUTES * 60 * 1000) : null;
}

/**
 * The one refusal that is not the generic one. It is returned only when the password
 * already matched, so it tells an attacker who does not know the password nothing.
 */
export function lockRefusal(input: {
  known: boolean;
  passwordOk: boolean;
  locked: boolean;
}): "LOCKED" | null {
  return input.known && input.passwordOk && input.locked ? "LOCKED" : null;
}
