import type { VercelRequest } from "@vercel/node";

/**
 * Phase 4.2: one page-size rule for every list. A caller may ask for a page, but it
 * cannot ask for the whole table.
 */
export const PAGE_DEFAULT = 50;
export const PAGE_MAX = 200;

export interface Page {
  take: number;
  skip: number;
  limit: number;
  offset: number;
}

export function page(req: VercelRequest, { defaultSize = PAGE_DEFAULT, maxSize = PAGE_MAX } = {}): Page {
  const rawLimit = typeof req.query.limit === "string" ? Number(req.query.limit) : NaN;
  const rawOffset = typeof req.query.offset === "string" ? Number(req.query.offset) : NaN;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), maxSize)
    : defaultSize;
  const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;
  return { take: limit, skip: offset, limit, offset };
}
