import type { VercelRequest, VercelResponse } from "@vercel/node";
import login from "../../_lib/handlers/auth/login.js";
import logout from "../../_lib/handlers/auth/logout.js";
import refresh from "../../_lib/handlers/auth/refresh.js";
import changePassword from "../../_lib/handlers/auth/change-password.js";

/**
 * The four auth endpoints, served by one function.
 *
 * Vercel's Hobby plan allows twelve functions per deployment and `api/` had fifteen, so
 * the deploy failed with `exceeded_serverless_functions_per_deployment`. A catch-all route
 * costs one function instead of four, and the handlers themselves are untouched: they moved
 * to `api/_lib/handlers/auth/`, which Vercel does not deploy as functions because of the
 * underscore. Each one still runs its own `withRequest` wrapper, rate limit and validation,
 * so the behaviour of `/api/v1/auth/login` and the rest is exactly what it was.
 *
 * The public URLs do not change: `/api/v1/auth/login` is still `/api/v1/auth/login`, and
 * `src/server.ts` keeps importing the handlers directly for the Docker deployment.
 */
type Handler = (req: VercelRequest, res: VercelResponse) => Promise<unknown> | unknown;

const routes: Record<string, Handler> = {
  login,
  logout,
  refresh,
  "change-password": changePassword
};

/** The part of the request path after `/api/v1/auth/`, with the query string dropped. */
const PREFIX = "/api/v1/auth/";

/**
 * The segment that picks a handler.
 *
 * `req.query.path` is what a catch-all is documented to give, and Express-style callers and
 * tests supply it — but on the first Vercel deployment it came back empty, so the function
 * answered 404 for every endpoint while the same code passed locally. The URL is the
 * request itself, so it is read directly when the query has nothing: `req.url` carries the
 * path on Vercel and on the Express server alike.
 */
function segmentsOf(req: VercelRequest): string[] {
  const fromQuery = req.query?.path;
  const querySegments = Array.isArray(fromQuery)
    ? fromQuery
    : typeof fromQuery === "string"
      ? [fromQuery]
      : [];
  if (querySegments.length > 0) return querySegments;

  const url = typeof req.url === "string" ? req.url : "";
  try {
    const pathname = new URL(url, "http://localhost").pathname;
    if (!pathname.startsWith(PREFIX)) return [];
    return pathname
      .slice(PREFIX.length)
      .split("/")
      .filter((segment) => segment.length > 0);
  } catch {
    return [];
  }
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  const segments = segmentsOf(req);
  const route = routes[segments[0] ?? ""];
  if (!route) {
    // A 404 rather than a pass-through: an unknown segment under /api/v1/auth/ has no
    // handler, and answering with one of the others would be worse than answering nothing.
    res.status(404).json({ error: "Not found." });
    return;
  }
  return route(req, res);
}
