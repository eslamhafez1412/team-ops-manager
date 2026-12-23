import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export interface TokenPayload {
  sub: string;
  /** Session epoch: must match the account's tokenVersion, or the token is dead. */
  tv: number;
  iat: number;
  exp: number;
  /**
   * Identifies this one token, so signing out can retire it before it expires.
   * Tokens issued before this claim existed carry no jti and are accepted without the
   * denylist check: they are already at most the access TTL old, and refusing them
   * would end live sessions on deploy.
   */
  jti?: string;
}

/**
 * Phase 1.1: the access token is deliberately short-lived. The server clamps the
 * configured value into 15-30 minutes so neither a typo nor an old env file can
 * bring back a 12-hour bearer token.
 */
export const ACCESS_TOKEN_MIN_SECONDS = 15 * 60;
export const ACCESS_TOKEN_MAX_SECONDS = 30 * 60;
export const ACCESS_TOKEN_DEFAULT_SECONDS = 20 * 60;

export function resolveAccessTtl(
  raw: string | undefined = process.env.AUTH_ACCESS_TOKEN_TTL_SECONDS
): number {
  const text = (raw ?? "").trim();
  if (!text) return ACCESS_TOKEN_DEFAULT_SECONDS;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return ACCESS_TOKEN_DEFAULT_SECONDS;
  return Math.min(Math.max(Math.trunc(parsed), ACCESS_TOKEN_MIN_SECONDS), ACCESS_TOKEN_MAX_SECONDS);
}

function toBase64Url(value: Buffer): string {
  return value.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function signToken(
  subject: string,
  secret: string,
  ttlSeconds: number,
  tokenVersion = 0
): { token: string; expiresAt: string } {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" }), "utf8"));
  const payload = toBase64Url(
    Buffer.from(
      JSON.stringify({ sub: subject, tv: tokenVersion, iat: now, exp: now + ttlSeconds, jti: randomUUID() }),
      "utf8"
    )
  );
  const signingInput = `${header}.${payload}`;
  const signature = toBase64Url(createHmac("sha256", secret).update(signingInput).digest());
  return {
    token: `${signingInput}.${signature}`,
    expiresAt: new Date((now + ttlSeconds) * 1000).toISOString()
  };
}

export function verifyToken(token: string, secret: string): TokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  if (!headerPart || !payloadPart || !signaturePart) return null;

  const expected = toBase64Url(createHmac("sha256", secret).update(`${headerPart}.${payloadPart}`).digest());
  const provided = Buffer.from(signaturePart);
  const computed = Buffer.from(expected);
  if (provided.length !== computed.length || !timingSafeEqual(provided, computed)) return null;

  let header: unknown;
  let payload: unknown;
  try {
    header = JSON.parse(fromBase64Url(headerPart).toString("utf8"));
    payload = JSON.parse(fromBase64Url(payloadPart).toString("utf8"));
  } catch {
    return null;
  }

  const headerObject = header as { alg?: unknown; typ?: unknown } | null;
  if (!headerObject || headerObject.alg !== "HS256" || headerObject.typ !== "JWT") return null;

  const claims = payload as {
    sub?: unknown;
    tv?: unknown;
    iat?: unknown;
    exp?: unknown;
    jti?: unknown;
  } | null;
  if (!claims || typeof claims.sub !== "string" || claims.sub.length === 0) return null;
  if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) return null;

  const now = Math.floor(Date.now() / 1000);
  if (claims.exp <= now) return null;
  if (typeof claims.iat === "number" && claims.iat > now + 300) return null;

  if (typeof claims.tv !== "number" || !Number.isInteger(claims.tv)) return null;

  return {
    sub: claims.sub,
    tv: claims.tv,
    iat: typeof claims.iat === "number" ? claims.iat : now,
    exp: claims.exp,
    ...(typeof claims.jti === "string" && claims.jti ? { jti: claims.jti } : {})
  };
}
