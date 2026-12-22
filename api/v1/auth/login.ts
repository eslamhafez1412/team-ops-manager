import type { VercelRequest, VercelResponse } from "@vercel/node";
import { userRepository } from "../../_lib/repositories/user-repository.js";
import { prisma } from "../../_lib/db.js";
import { DUMMY_HASH, verifyPassword } from "../../_lib/password.js";
import { issueSession } from "../../_lib/refresh.js";
import { ApiError, withRequest } from "../../_lib/http.js";
import { parse } from "../../_lib/validate.js";
import { loginSchema } from "../../_lib/schemas.js";
import { limit } from "../../_lib/rate-limit.js";
import { logger } from "../../_lib/logger.js";

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const GENERIC_ERROR = "Invalid email or password.";

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  // Phase 2.2: the burst limiter sits in front of the password check.
  limit(req, "auth.login", { max: 40 });
  const { email: rawEmail, password } = parse(loginSchema, req.body);
  const email = rawEmail.toLowerCase();

  const user = await userRepository.findForLogin(email);

  if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw new ApiError(429, "LOCKED", "Too many attempts. Try again later.");
  }

  const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !passwordOk || !user.active) {
    if (user) {
      const failedLoginCount = user.failedLoginCount + 1;
      await userRepository.recordFailedLogin(
        user.id,
        failedLoginCount,
        failedLoginCount >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000) : null
      );
    }
    logger.warn({ email, knownAccount: Boolean(user) }, "login refused");
    throw new ApiError(401, "INVALID_CREDENTIALS", GENERIC_ERROR);
  }

  const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
  const session = await issueSession(prisma, user, ua);
  if (!session) throw new ApiError(503, "AUTH_NOT_CONFIGURED", "Authentication service is not configured.");

  await userRepository.resetLoginAndAudit(user.id);

  return res.status(200).json({
    ...session,
    user: { id: user.id, displayName: user.displayName, email: user.email, role: user.role }
  });
}

export default withRequest("auth.login", handler);
