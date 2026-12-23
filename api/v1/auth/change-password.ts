import type { VercelRequest, VercelResponse } from "@vercel/node";
import { prisma } from "../../_lib/db.js";
import { userRepository } from "../../_lib/repositories/user-repository.js";
import { requireUser } from "../../_lib/auth.js";
import { hashPassword, verifyPassword } from "../../_lib/password.js";
import { issueAccessOnly, issueSession, revokeAllSessions } from "../../_lib/refresh.js";
import { ApiError, isWebClient, withRequest } from "../../_lib/http.js";
import { parse } from "../../_lib/validate.js";
import { changePasswordSchema } from "../../_lib/schemas.js";
import { limit } from "../../_lib/rate-limit.js";

// Password policy: long enough to matter, and not a repeat of the old one.
const MIN_LENGTH = 10;
const MAX_LENGTH = 200;

function strengthProblem(password: string): string | null {
  if (password.length < MIN_LENGTH) return `The new password must be at least ${MIN_LENGTH} characters.`;
  if (password.length > MAX_LENGTH) return `The new password must be at most ${MAX_LENGTH} characters.`;
  if (!/[A-Za-z\u0600-\u06FF]/.test(password)) return "The new password must contain at least one letter.";
  if (!/[0-9]/.test(password)) return "The new password must contain at least one digit.";
  return null;
}

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const user = await requireUser(req, res);
    if (!user) return;

    limit(req, "auth.change-password", { max: 10 });
    const { currentPassword, newPassword } = parse(changePasswordSchema, req.body);

    const stored = await userRepository.findPasswordState(user.id);
    if (!stored) return res.status(403).json({ error: "This account is not provisioned for Team Ops." });

    const currentOk = await verifyPassword(currentPassword, stored.passwordHash ?? "");
    if (!currentOk) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    if (newPassword === currentPassword) {
      return res.status(400).json({ error: "The new password must be different from the current one." });
    }
    const problem = strengthProblem(newPassword);
    if (problem) return res.status(400).json({ error: problem });

    // Phase 1.1: a password change revokes every refresh token for the account and
    // issues one fresh pair for the device that made the change.
    const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;

    const passwordHash = await hashPassword(newPassword);
    // Phase 2.1: the write lives in the repository; the route keeps the policy.
    const row = await userRepository.applyNewPassword(user.id, passwordHash);
    const revoked = await revokeAllSessions(prisma, user.id);
    const account = { id: user.id, authSubject: stored.authSubject, tokenVersion: row.tokenVersion };
    // Same rule as sign-in: the web page gets an access token and no refresh token.
    const session =
      revoked < 0
        ? null
        : isWebClient(req)
          ? issueAccessOnly(account)
          : await issueSession(prisma, account, ua);
    if (!session) {
      return res.status(503).json({ error: "Authentication service is not configured." });
    }

    return res.status(200).json({ ok: true, sessionsInvalidated: true, ...session });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return res.status(500).json({ error: "The password change could not be completed." });
  }
}

export default withRequest("auth.change-password", handler);
