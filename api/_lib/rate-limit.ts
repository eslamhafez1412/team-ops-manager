import type { VercelRequest } from "@vercel/node";
import { ApiError } from "./http.js";

/**
 * Phase 2.2: a burst limiter for the sensitive routes (sign-in, refresh, sign-out,
 * password change). Per instance and per address, which is what the serverless
 * platform allows without another paid service. The durable per-account lockout
 * after repeated bad passwords stays in the database.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function clientKey(req: VercelRequest): string {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return (typeof raw === "string" ? raw.split(",")[0]?.trim() : "") || "unknown";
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
