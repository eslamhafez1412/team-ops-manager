import type { VercelRequest, VercelResponse } from "@vercel/node";
import { prisma } from "./db.js";
import { verifyToken } from "./tokens.js";

/**
 * Access tokens issued before the jti claim existed stop being accepted here. The value
 * is the release that added the claim (2026-12-23, 22:30 UTC) plus the longest access
 * token lifetime, so no token from before it can still be valid. After it, a token
 * without a jti is refused: a future bug that forgets to issue one cannot slip past the
 * denylist.
 */
const LEGACY_TOKEN_CUTOFF = Date.parse("2026-12-23T23:00:00Z");

export interface AuthenticatedUser {
  id: string;
  displayName: string;
  email: string;
  role: string;
  active: boolean;
  /** Model C: the department this account manages, when it manages one. */
  departmentId: string | null;
}

export async function requireUser(
  req: VercelRequest,
  res: VercelResponse
): Promise<AuthenticatedUser | null> {
  const authorization = req.headers.authorization;
  const header = Array.isArray(authorization) ? authorization[0] : authorization;
  const match = typeof header === "string" ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
  const token = match?.[1]?.trim() ?? "";

  if (!token) {
    res.status(401).json({ error: "Authentication required." });
    return null;
  }

  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret || secret.length < 32) {
    res.status(503).json({ error: "Authentication service is not configured." });
    return null;
  }

  const payload = verifyToken(token, secret);
  if (!payload) {
    res.status(401).json({ error: "Invalid or expired access token." });
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { authSubject: payload.sub },
    select: {
      id: true,
      displayName: true,
      email: true,
      role: true,
      active: true,
      departmentId: true,
      tokenVersion: true
    }
  });

  if (!user || !user.active) {
    res.status(403).json({ error: "This account is not provisioned for Team Ops." });
    return null;
  }

  // A password change bumps tokenVersion, which retires every token issued before it.
  if (user.tokenVersion !== payload.tv) {
    res.status(401).json({ error: "Invalid or expired access token." });
    return null;
  }

  // A token signed out before it expired is refused here. The list is in the database,
  // not in memory: serverless instances share no memory (see the note in rate-limit.ts).
  // A token without a jti predates the claim. Those are accepted only until the window
  // below closes — thirty minutes after the release that started issuing jti, which is
  // as long as any of them could still be valid — and refused after it.
  if (!payload.jti && Date.now() > LEGACY_TOKEN_CUTOFF) {
    res.status(401).json({ error: "Invalid or expired access token." });
    return null;
  }
  if (payload.jti) {
    const revoked = await prisma.revokedToken.findUnique({
      where: { jti: payload.jti },
      select: { expiresAt: true }
    });
    if (revoked && revoked.expiresAt.getTime() > Date.now()) {
      res.status(401).json({ error: "Invalid or expired access token." });
      return null;
    }
  }

  const { tokenVersion: _tokenVersion, ...authenticated } = user;
  return authenticated;
}

export function isOwner(role: string): boolean {
  return role === "OWNER";
}
