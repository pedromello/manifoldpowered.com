import type { NextApiRequest, NextApiResponse } from "next";
import type { NextHandler } from "next-connect";
import { z } from "zod";
import { ValidationError } from "infra/errors";

export function privateItchResponse(
  _req: NextApiRequest,
  res: NextApiResponse,
  next: NextHandler,
) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Vary", "Cookie");
  return next();
}

export function parseItchInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError({
      message: "The itch.io submission input is invalid.",
      action: "Check the project URL and the fields required for this action.",
      context: result.error.issues,
    });
  }
  return result.data;
}

const pageSchema = z.coerce.number().int().min(1).max(2147483647).default(1);
const pageSize = 25;

export function itchSubmissionPage(query: NextApiRequest["query"]) {
  const page = parseItchInput(pageSchema, query.page);
  // One lookahead row avoids a count scan on the full queue.
  return { page, offset: (page - 1) * pageSize, take: pageSize + 1 };
}

export function presentItchPage<T>(
  rows: T[],
  page: number,
  present: (row: T) => unknown,
) {
  return {
    submissions: rows.slice(0, pageSize).map(present),
    ...(rows.length > pageSize ? { next_page: page + 1 } : {}),
  };
}
