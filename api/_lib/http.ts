import { randomUUID } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { childLogger } from "./logger.js";

/**
 * Phase 2.2: every route answers a failure in one shape —
 * { code, message, requestId } — and never leaks an internal message.
 */
/**
 * True when the caller says it is the web page (`X-Client-Type: web`).
 *
 * It decides one thing only: whether that client is given a refresh token. A token the
 * page cannot revoke is a token a script on the page can carry off for thirty days, so
 * the web gets an access token and signs in again when it runs out. The header opts out
 * rather than in, because an installed Android app that never sends it must keep working.
 */
export function isWebClient(req: VercelRequest): boolean {
  const header = req.headers["x-client-type"];
  const value = Array.isArray(header) ? header[0] : header;
  return typeof value === "string" && value.trim().toLowerCase() === "web";
}

export type ApiHandler = (req: VercelRequest, res: VercelResponse) => Promise<unknown> | unknown;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new ApiError(400, "BAD_REQUEST", message, details);
export const unauthorized = (message: string, code = "UNAUTHORIZED") => new ApiError(401, code, message);
export const forbidden = (message: string, code = "FORBIDDEN") => new ApiError(403, code, message);
export const notFound = (message: string) => new ApiError(404, "NOT_FOUND", message);
export const conflict = (message: string, code = "CONFLICT", details?: unknown) =>
  new ApiError(409, code, message, details);

export function requestIdOf(req: VercelRequest): string {
  const header = req.headers["x-request-id"];
  const raw = Array.isArray(header) ? header[0] : header;
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 100) : randomUUID();
}

export function sendError(res: VercelResponse, error: unknown, requestId: string) {
  if (error instanceof ApiError) {
    const body: Record<string, unknown> = {
      code: error.code,
      message: error.message,
      error: error.message,
      requestId
    };
    if (error.details !== undefined) {
      body.details = error.details;
      // The details are also lifted to the top level, so a client can read
      // expectedVersion/currentVersion without walking into a nested object.
      if (error.details && typeof error.details === "object" && !Array.isArray(error.details)) {
        for (const [key, value] of Object.entries(error.details as Record<string, unknown>)) {
          if (!(key in body)) body[key] = value;
        }
      }
    }
    return res.status(error.status).json(body);
  }
  // Anything unrecognised is a server fault: log it whole, tell the client nothing.
  childLogger(requestId).error({ err: error }, "unhandled error");
  return res.status(500).json({
    code: "INTERNAL_ERROR",
    message: "An unexpected server error occurred.",
    error: "An unexpected server error occurred.",
    requestId
  });
}

/**
 * Wraps a handler so every request gets a requestId, a structured log line, and
 * the unified error shape. Routes keep their own logic.
 */
export function withRequest(route: string, handler: ApiHandler): ApiHandler {
  return async (req, res) => {
    const requestId = requestIdOf(req);
    const log = childLogger(requestId);
    const startedAt = Date.now();
    res.setHeader("X-Request-Id", requestId);
    try {
      await handler(req, res);
    } catch (error) {
      sendError(res, error, requestId);
    } finally {
      log.info(
        {
          route,
          method: req.method,
          status: res.statusCode,
          durationMs: Date.now() - startedAt
        },
        "request"
      );
    }
  };
}
