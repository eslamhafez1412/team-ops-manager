import type { VercelRequest, VercelResponse } from "@vercel/node";
import { rotateSession } from "../../_lib/refresh.js";
import { ApiError, withRequest } from "../../_lib/http.js";
import { parse } from "../../_lib/validate.js";
import { refreshSchema } from "../../_lib/schemas.js";
import { limit } from "../../_lib/rate-limit.js";

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  limit(req, "auth.refresh", { max: 60 });
  const { refreshToken } = parse(refreshSchema, req.body);
  const ua = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null;
  const result = await rotateSession(refreshToken, ua);

  if (!result.ok) {
    const message =
      result.reason === "expired"
        ? "This session has expired. Sign in again."
        : result.reason === "unconfigured"
          ? "Authentication service is not configured."
          : "This session is no longer valid. Sign in again.";
    throw new ApiError(result.reason === "unconfigured" ? 503 : 401, result.reason, message);
  }

  return res.status(200).json(result.session);
}

export default withRequest("auth.refresh", handler);
