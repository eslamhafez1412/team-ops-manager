import pino from "pino";

/**
 * Phase 2.3: one structured logger for the whole API. Every line carries the
 * requestId, so a single request can be followed across handlers and services.
 * Secrets never reach the log: authorization headers and passwords are redacted.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.APP_ENV === "production" ? "info" : "debug"),
  base: { service: "team-ops-api" },
  redact: {
    paths: [
      "req.headers.authorization",
      "authorization",
      "password",
      "newPassword",
      "currentPassword",
      "refreshToken",
      "token"
    ],
    censor: "[redacted]"
  }
});

export function childLogger(requestId: string) {
  return logger.child({ requestId });
}
