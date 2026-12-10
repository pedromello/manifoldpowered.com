import { z } from "zod";
import { parseItchProjectUrl } from "../lib/itch";

const title = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[^\p{Cc}]+$/u);
const gameSlug = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9_-]+$/);

const projectUrl = z
  .string()
  .max(2048)
  .transform((input, ctx) => {
    const canonical = parseItchProjectUrl(input);
    if (canonical) return canonical;
    ctx.addIssue({
      code: "custom",
      message: "Enter a canonical public itch.io project URL.",
    });
    return z.NEVER;
  });

export const itchSubmissionInputSchema = z.strictObject({
  project_url: projectUrl,
  title,
  suggested_game_slug: gameSlug.optional(),
});

// The moderator verifies the exact project in Search & Browse. Storing this
// reference records that decision without fetching a user-supplied URL.
function isListingEvidence(value: string) {
  try {
    const url = new URL(value);
    if (
      url.origin !== "https://itch.io" ||
      url.username ||
      url.password ||
      url.hash ||
      /[\s\\]/.test(value)
    )
      return false;
    if (url.pathname === "/search")
      return Boolean(url.searchParams.get("q")?.trim());
    return /^\/games(?:\/[a-z0-9_-]+)*\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

export const itchReviewInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({
    decision: z.literal("approve"),
    title,
    classification: z.literal("game"),
    visibility: z.literal("listed"),
    listing_evidence_url: z
      .string()
      .trim()
      .max(2048)
      .refine(
        isListingEvidence,
        "Enter an itch.io Search or Browse results URL.",
      ),
    edition: z.enum(["demo", "full"]),
    target_game_slug: gameSlug.optional(),
  }),
  z.strictObject({
    decision: z.literal("reject"),
    reason: z.string().trim().min(1).max(1000),
  }),
]);

export const itchReviewItemSchema = z.object({
  id: z.uuid(),
  project_url: z.string(),
  title: z.string(),
  suggested_game_slug: z.string().nullable(),
});

export const itchReceiptSchema = itchReviewItemSchema.extend({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]),
  game_slug: z.string().nullable(),
});

export const itchDecisionResultSchema = z.object({
  id: z.uuid(),
  status: z.enum(["APPROVED", "REJECTED"]),
  game_slug: z.string().nullable(),
});

export type ItchSubmissionInput = z.infer<typeof itchSubmissionInputSchema>;
export type ItchReviewInput = z.infer<typeof itchReviewInputSchema>;
export type ItchReviewItem = z.infer<typeof itchReviewItemSchema>;
export type ItchReceipt = z.infer<typeof itchReceiptSchema>;
export type ItchDecisionResult = z.infer<typeof itchDecisionResultSchema>;
