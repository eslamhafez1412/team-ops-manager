import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { logger } from "../api/_lib/logger.js";
import { checkBootEnv } from "./env-guard.js";
import healthHandler from "../api/health.js";
import meHandler from "../api/v1/me.js";
import departmentsHandler from "../api/v1/departments.js";
import agentsHandler from "../api/v1/agents.js";
import tasksHandler from "../api/v1/tasks.js";
import approvalsHandler from "../api/v1/approvals.js";
import usersHandler from "../api/v1/users.js";
import auditHandler from "../api/v1/audit.js";
import loginHandler from "../api/_lib/handlers/auth/login.js";
import refreshHandler from "../api/_lib/handlers/auth/refresh.js";
import logoutHandler from "../api/_lib/handlers/auth/logout.js";
import changePasswordHandler from "../api/_lib/handlers/auth/change-password.js";
import openapiHandler from "../api/openapi.js";
import directoryHandler from "../api/v1/integration/directory.js";

type ApiHandler = (req: VercelRequest, res: VercelResponse) => unknown;

function bridge(handler: ApiHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req as unknown as VercelRequest, res as unknown as VercelResponse)).catch(next);
  };
}

// Issue #4: refuse to start on a missing or weak value, before the port is opened.
// Only the variable's name reaches the log; its value never does.
const bootProblems = checkBootEnv(process.env);
for (const problem of bootProblems) {
  if (problem.level === "fatal") logger.error({ variable: problem.variable }, problem.message);
  else logger.warn({ variable: problem.variable }, problem.message);
}
if (bootProblems.some((problem) => problem.level === "fatal")) {
  console.error("Refusing to start until the environment above is fixed.");
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
// Phase 2.2/2.3: every request carries an id, and every log line and error repeats it.
app.use((req, res, next) => {
  const requestId =
    typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"].trim()
      ? req.headers["x-request-id"].trim().slice(0, 100)
      : randomUUID();
  req.headers["x-request-id"] = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
});
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  next();
});

// The web UI is a static page in public/. Serving it here is what makes `npm run dev`
// open the app at http://localhost:3000, which is what the README promises.
const publicDir = resolve(process.cwd(), "public");
app.use(express.static(publicDir, { extensions: ["html"] }));
app.get("/login", (_req, res) => res.sendFile(resolve(publicDir, "index.html")));

app.get("/api", (_req, res) => {
  res.status(200).json({
    service: "Team Ops Manager API",
    status: "available",
    health: "/api/health"
  });
});

app.all("/api/health", bridge(healthHandler));
app.all("/api/v1/me", bridge(meHandler));
app.all("/api/v1/departments", bridge(departmentsHandler));
app.all("/api/v1/agents", bridge(agentsHandler));
app.all("/api/v1/tasks", bridge(tasksHandler));
app.all("/api/v1/approvals", bridge(approvalsHandler));
app.all("/api/v1/users", bridge(usersHandler));
app.all("/api/v1/audit", bridge(auditHandler));
app.all("/api/v1/integration/directory", bridge(directoryHandler));
app.all("/api/openapi.json", bridge(openapiHandler));
app.all("/api/v1/auth/login", bridge(loginHandler));
app.all("/api/v1/auth/refresh", bridge(refreshHandler));
app.all("/api/v1/auth/logout", bridge(logoutHandler));
app.all("/api/v1/auth/change-password", bridge(changePasswordHandler));

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found." });
});

const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  const requestId = typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"] : "";
  logger.error({ requestId, err: error }, "unhandled server error");
  res
    .status(500)
    .json({ code: "INTERNAL_ERROR", message: "An unexpected server error occurred.", requestId });
};
app.use(errorHandler);

const port = Number(process.env.PORT ?? 3000);
app.listen(port, "0.0.0.0", () => {
  console.log(`Team Ops API listening on 0.0.0.0:${port}`);
});
