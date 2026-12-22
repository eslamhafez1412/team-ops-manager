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

  const { tokenVersion: _tokenVersion, ...authenticated } = user;
  return authenticated;
}

export function isOwner(role: string): boolean {
  return role === "OWNER";
}
