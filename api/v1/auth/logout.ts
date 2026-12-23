import type { VercelRequest, VercelResponse } from "@vercel/node";
import { prisma } from "../../_lib/db.js";
import { verifyToken } from "../../_lib/tokens.js";
import { revokeSession } from "../../_lib/refresh.js";
import { withRequest } from "../../_lib/http.js";
import { limit } from "../../_lib/rate-limit.js";

/**
 * Signing out never fails.
 *
 * The client clears its own copy whatever this answers, so a missing token, an expired
 * one, or a call without an Authorization header still gets 200: answering "no" would
 * only leave a session alive on the device that asked to end it.
 *
 * Two things can be ended here:
 *  - the access token in the Authorization header, by putting its jti on the denylist
 *    until the moment it would have expired anyway (its own `exp`, not a fixed window:
 *    shorter would let a live token work again, longer would keep a dead row around);
 *  - a refresh token in the body, for the clients that keep one. The Android app does.
 */
function bearerToken(req: VercelRequest): string {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  const match = typeof value === "string" ? /^Bearer\s+(.+)$/i.exec(value.trim()) : null;
  return match?.[1]?.trim() ?? "";
}

function refreshTokenOf(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const value = (body as { refreshToken?: unknown }).refreshToken;
  return typeof value === "string" ? value.trim() : "";
}

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  limit(req, "auth.logout", { max: 60 });

  const secret = process.env.AUTH_JWT_SECRET;
  const payload = secret && secret.length >= 32 ? verifyToken(bearerToken(req), secret) : null;
  const refreshToken = refreshTokenOf(req.body);

  let accessRevoked = false;
  if (payload?.jti) {
    await prisma.revokedToken.upsert({
      where: { jti: payload.jti },
      update: {},
      create: { jti: payload.jti, expiresAt: new Date(payload.exp * 1000) }
    });
    accessRevoked = true;
  }

  const refreshRevoked = refreshToken ? await revokeSession(refreshToken) : false;

  // Expired rows are left for the scheduled cleanup (issue tracked separately): doing
  // it here would put a table-wide delete on the sign-out path.
  return res.status(200).json({ revoked: accessRevoked || refreshRevoked });
}

export default withRequest("auth.logout", handler);
