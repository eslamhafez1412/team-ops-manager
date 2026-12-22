import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireUser } from "../_lib/auth.js";
import { ApiError, withRequest } from "../_lib/http.js";

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const user = await requireUser(req, res);
    if (!user) return;
    return res.status(200).json({ user });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return res.status(500).json({ error: "Unable to load the authenticated account." });
  }
}

export default withRequest("me", handler);
