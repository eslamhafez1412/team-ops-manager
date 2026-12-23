import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { resolveAccessTtl, signToken } from "./tokens.js";

/**
 * Phase 1.1: refresh tokens are opaque random strings. Only their SHA-256 hash is
 * stored, so a database dump cannot be replayed as a login. Rotation is one-time:
 * every refresh revokes the row it used and issues a new one. Reusing an already
 * revoked token is treated as theft and kills the whole family for that account.
 */
const REFRESH_TOKEN_BYTES = 32;
const DEFAULT_REFRESH_DAYS = 30;
const MIN_REFRESH_DAYS = 1;
const MAX_REFRESH_DAYS = 90;

export function resolveRefreshDays(
  raw: string | undefined = process.env.AUTH_REFRESH_TOKEN_TTL_DAYS
): number {
  const text = (raw ?? "").trim();
  if (!text) return DEFAULT_REFRESH_DAYS;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return DEFAULT_REFRESH_DAYS;
  return Math.min(Math.max(Math.trunc(parsed), MIN_REFRESH_DAYS), MAX_REFRESH_DAYS);
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newRefreshToken(): { token: string; hash: string; expiresAt: Date } {
  const token = randomBytes(REFRESH_TOKEN_BYTES).toString("base64url");
  return {
    token,
    hash: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + resolveRefreshDays() * 24 * 60 * 60 * 1000)
  };
}

export interface SessionPair {
  token: string;
  tokenType: "Bearer";
  expiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

type Db = Prisma.TransactionClient | typeof prisma;

function requireSecret(): string | null {
  const secret = process.env.AUTH_JWT_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

/** Issues a fresh access + refresh pair for a user, storing only the refresh hash. */
export async function issueSession(
  db: Db,
  user: { id: string; authSubject: string; tokenVersion: number },
  userAgent?: string | null
): Promise<SessionPair | null> {
  const secret = requireSecret();
  if (!secret) return null;

  const access = signToken(user.authSubject, secret, resolveAccessTtl(), user.tokenVersion);
  const refresh = newRefreshToken();
  await db.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: refresh.hash,
      expiresAt: refresh.expiresAt,
      userAgent: userAgent ? userAgent.slice(0, 200) : null
    }
  });

  return {
    token: access.token,
    tokenType: "Bearer",
    expiresAt: access.expiresAt,
    refreshToken: refresh.token,
    refreshExpiresAt: refresh.expiresAt.toISOString()
  };
}

/**
 * A session for a client that keeps no refresh token. The web page is one: a token it
 * cannot revoke is a token a script on the page can steal for thirty days, so the server
 * does not issue one there. No refresh row is created either — issuing and dropping it
 * would only leave a live row nobody can use.
 */
export interface AccessSession {
  token: string;
  tokenType: "Bearer";
  expiresAt: string;
}

export function issueAccessOnly(user: { authSubject: string; tokenVersion: number }): AccessSession | null {
  const secret = requireSecret();
  if (!secret) return null;
  const access = signToken(user.authSubject, secret, resolveAccessTtl(), user.tokenVersion);
  return { token: access.token, tokenType: "Bearer", expiresAt: access.expiresAt };
}

export type RotateResult =
  | { ok: true; session: SessionPair; userId: string }
  | { ok: false; reason: "unknown" | "expired" | "reused" | "inactive" | "unconfigured" };

/**
 * Exchanges a refresh token for a new pair. Runs in one transaction so two parallel
 * refreshes with the same token cannot both succeed: the guarded update on
 * revokedAt means exactly one caller wins and the other is reported as reuse.
 */
export async function rotateSession(rawToken: string, userAgent?: string | null): Promise<RotateResult> {
  const hash = hashRefreshToken(rawToken);
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash: hash },
    select: { id: true, userId: true, expiresAt: true, revokedAt: true }
  });
  if (!row) return { ok: false, reason: "unknown" };

  if (row.revokedAt) {
    // Replay of a rotated token: assume the token leaked and retire every session.
    await prisma.refreshToken.updateMany({
      where: { userId: row.userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    return { ok: false, reason: "reused" };
  }
  if (row.expiresAt.getTime() <= Date.now()) return { ok: false, reason: "expired" };

  const user = await prisma.user.findUnique({
    where: { id: row.userId },
    select: { id: true, authSubject: true, tokenVersion: true, active: true }
  });
  if (!user || !user.active) return { ok: false, reason: "inactive" };

  const secret = requireSecret();
  if (!secret) return { ok: false, reason: "unconfigured" };

  const result = await prisma.$transaction(async (tx) => {
    const claimed = await tx.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    if (claimed.count === 0) return null;
    return issueSession(tx, user, userAgent);
  });

  if (!result) return { ok: false, reason: "reused" };
  return { ok: true, session: result, userId: user.id };
}

export async function revokeSession(rawToken: string): Promise<boolean> {
  if (!rawToken) return false;
  const hash = hashRefreshToken(rawToken);
  const revoked = await prisma.refreshToken.updateMany({
    where: { tokenHash: hash, revokedAt: null },
    data: { revokedAt: new Date() }
  });
  return revoked.count > 0;
}

export async function revokeAllSessions(db: Db, userId: string): Promise<number> {
  const revoked = await db.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() }
  });
  return revoked.count;
}
