import type { VercelRequest } from "@vercel/node";
import { ApiError } from "./http.js";

/**
 * Phase 2.2: a burst limiter for the sensitive routes (sign-in, refresh, sign-out,
 * password change). Per instance and per address, which is what the serverless
 * platform allows without another paid service. The durable per-account lockout
 * after repeated bad passwords stays in the database.
 *
 * The address is the connection's own address. `X-Forwarded-For` is a header the
 * client can write, so trusting it by default let one client mint a new identity per
 * request and walk straight past the limit. Behind a proxy that does set the header,
 * TRUST_PROXY=true switches the key to the first hop.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

function trustProxyHeaders(): boolean {
  const value = (process.env.TRUST_PROXY ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

/** The address of the connection itself: a client cannot set this one. */
export function directAddress(req: VercelRequest): string {
  const socket = (req as unknown as { socket?: { remoteAddress?: string } }).socket;
  const address = socket?.remoteAddress;
  return typeof address === "string" && address.trim() ? address.trim() : "unknown";
}

export function clientKey(req: VercelRequest): string {
  const direct = directAddress(req);
  if (!trustProxyHeaders()) return direct;

  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const hops =
    typeof raw === "string"
      ? raw
          .split(",")
          .map((hop) => hop.trim())
          .filter(Boolean)
      : [];
  // The first hop is the client the proxy saw. With TRUST_PROXY set, the proxy is
  // expected to have replaced the header rather than appended to a client's value.
  return hops[0] ?? direct;
}

export function limit(
  req: VercelRequest,
  route: string,
  { max = 20, windowMs = 15 * 60 * 1000 }: { max?: number; windowMs?: number } = {}
): void {
  const key = `${route}:${clientKey(req)}`;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > max) {
    throw new ApiError(429, "RATE_LIMITED", "Too many attempts. Try again later.", {
      retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000)
    });
  }
}
