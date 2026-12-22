import type { VercelRequest, VercelResponse } from "@vercel/node";
import { revokeSession } from "../../_lib/refresh.js";
import { withRequest } from "../../_lib/http.js";
import { parse } from "../../_lib/validate.js";
import { refreshSchema } from "../../_lib/schemas.js";
import { limit } from "../../_lib/rate-limit.js";

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  limit(req, "auth.logout", { max: 60 });
  const { refreshToken } = parse(refreshSchema, req.body);
  const revoked = await revokeSession(refreshToken);
  return res.status(200).json({ revoked });
}

export default withRequest("auth.logout", handler);
