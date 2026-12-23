import type { VercelRequest, VercelResponse } from "@vercel/node";
import { userRepository } from "../../_lib/repositories/user-repository.js";
import { prisma } from "../../_lib/db.js";
import { DUMMY_HASH, verifyPassword } from "../../_lib/password.js";
import { issueAccessOnly, issueSession } from "../../_lib/refresh.js";
import { ApiError, isWebClient, withRequest } from "../../_lib/http.js";
import { parse } from "../../_lib/validate.js";
import { loginSchema } from "../../_lib/schemas.js";
import { limit } from "../../_lib/rate-limit.js";
import { isLocked, lockRefusal } from "../../_lib/lockout.js";
import { logger } from "../../_lib/logger.js";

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

  // The password is checked even while an account is locked, so the answer to a caller
  // who does not know the password stays the same whether or not the account exists.
  const passwordOk = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);

  if (lockRefusal({ known: Boolean(user), passwordOk, locked: isLocked(user) }) === "LOCKED") {
    throw new ApiError(429, "LOCKED", "Too many attempts. Try again later.");
  }

  if (!user || !passwordOk || !user.active) {
    if (user) {
      // Atomic: the count is taken under a row lock, so parallel attempts cannot
      // overwrite each other's step.
      await userRepository.recordFailedLogin(user.id);
    }
    logger.warn({ email, knownAccount: Boolean(user) }, "login refused");
    throw new ApiError(401, "INVALID_CREDENTIALS", GENERIC_ERROR);
  }

  const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
  // The web page keeps no refresh token (see isWebClient); everything else gets the pair.
  const web = isWebClient(req);
  const session = web ? issueAccessOnly(user) : await issueSession(prisma, user, ua);
  if (!session) throw new ApiError(503, "AUTH_NOT_CONFIGURED", "Authentication service is not configured.");

  if (!web) {
    // The header opts out, so a page that forgets it falls back to a refresh token. This
    // line makes that visible instead of silent: the value is the header or "missing".
    const header = req.headers["x-client-type"];
    const raw = Array.isArray(header) ? header[0] : header;
    logger.info(
      { clientType: typeof raw === "string" && raw.trim() ? raw.trim() : "missing" },
      "login issued a refresh token"
    );
  }

  await userRepository.resetLoginAndAudit(user.id);

  return res.status(200).json({
    ...session,
    user: { id: user.id, displayName: user.displayName, email: user.email, role: user.role }
  });
}

export default withRequest("auth.login", handler);
