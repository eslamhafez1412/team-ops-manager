import { z } from "zod";
import { badRequest } from "./http.js";

/**
 * Phase 2.2: one place where a request body becomes typed data. A failure is a 400
 * that names the fields, and never echoes the value that was sent.
 */
export function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.join(".") || "(body)",
    message: issue.message
  }));
  throw badRequest("The request body is invalid.", issues);
}

export function parseQuery<T extends z.ZodTypeAny>(schema: T, query: unknown): z.infer<T> {
  const result = schema.safeParse(query ?? {});
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.join(".") || "(query)",
    message: issue.message
  }));
  throw badRequest("The query is invalid.", issues);
}
