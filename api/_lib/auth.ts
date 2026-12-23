import type { VercelRequest, VercelResponse } from "@vercel/node";
import { prisma } from "./db.js";
import { verifyToken } from "./tokens.js";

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
  //
  // A token without a jti cannot be checked against that list, and every token issued
  // since sign-out started retiring them carries one. So the claim is required: a token
  // without it is refused outright, with no date window to wait for. That way a future
  // bug that forgets to issue a jti cannot produce tokens the denylist cannot reach.
  if (!payload.jti) {
    res.status(401).json({ error: "Invalid or expired access token." });
    return null;
  }
  const revoked = await prisma.revokedToken.findUnique({
    where: { jti: payload.jti },
    select: { expiresAt: true }
  });
  if (revoked && revoked.expiresAt.getTime() > Date.now()) {
    res.status(401).json({ error: "Invalid or expired access token." });
    return null;
  }

  const { tokenVersion: _tokenVersion, ...authenticated } = user;
  return authenticated;
}

export function isOwner(role: string): boolean {
  return role === "OWNER";
}
