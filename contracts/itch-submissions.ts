import { z } from "zod";
import { isItchCoverUrl, parseItchProjectUrl } from "../lib/itch";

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
const edition = z.enum(["demo", "full"]);
const cover = z
  .string()
  .max(2048)
  .refine(isItchCoverUrl, "Use an itch.io image CDN cover URL.");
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

function isBrowseEvidence(value: string) {
  try {
    const url = new URL(value);
    return (
      url.origin === "https://itch.io" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search &&
      !/[\s\\]/.test(value) &&
      /^\/games(?:\/[a-z0-9_-]+)*(?:\.xml)?\/?$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}

export const itchMetadataSchema = z.strictObject({
  project_url: projectUrl,
  title: title.nullable(),
  summary: z.string().trim().min(1).max(2000).nullable(),
  studio: title.nullable(),
  cover_url: cover.nullable(),
  platforms: z.array(z.string().trim().min(1).max(50)).max(20),
  download_platforms: z
    .array(z.enum(["Windows", "macOS", "Linux", "Android", "iOS"]))
    .min(1)
    .max(5)
    .optional(),
  classification: z.enum(["game", "other", "unknown"]),
  edition: edition.nullable(),
  discovery: z.enum(["verified", "unverified"]),
  listing_evidence_url: z
    .string()
    .max(2048)
    .refine(isBrowseEvidence)
    .nullable(),
  captured_at: z.iso.datetime(),
});
export type ItchMetadata = z.infer<typeof itchMetadataSchema>;

export function isItchMetadataFresh(metadata: ItchMetadata, now = Date.now()) {
  const age = now - Date.parse(metadata.captured_at);
  return age >= 0 && age < 24 * 60 * 60 * 1000;
}

export function hasItchListingEvidence(metadata: ItchMetadata) {
  return (
    metadata.discovery === "verified" &&
    Boolean(
      metadata.listing_evidence_url &&
      isBrowseEvidence(metadata.listing_evidence_url),
    )
  );
}

export const itchPreviewInputSchema = z.strictObject({
  project_url: projectUrl,
});
export const itchPreviewResultSchema = z.object({
  preview_id: z.uuid(),
  metadata: itchMetadataSchema,
});
export type ItchPreviewResult = z.infer<typeof itchPreviewResultSchema>;

export const itchSubmissionInputSchema = z.strictObject({
  preview_id: z.uuid(),
  edition,
  suggested_game_slug: gameSlug.optional(),
});

export const itchReviewInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({
    decision: z.literal("approve"),
    title,
    description: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .regex(/^[^\p{Cc}]+$/u),
    cover_url: cover,
    edition,
    description_origin: z.enum(["source", "editorial"]),
    reuse_basis: z.enum(["creator_permission", "license"]),
    rights_note: z.string().trim().max(1000).optional(),
    target_game_slug: gameSlug.optional(),
  }),
  z.strictObject({
    decision: z.literal("reject"),
    reason: z.string().trim().min(1).max(1000),
  }),
  z.strictObject({ decision: z.literal("refresh") }),
]);

const privateReference = z.object({
  id: z.uuid(),
  project_url: z.string(),
  title: z.string(),
  suggested_game_slug: z.string().nullable(),
});

export const itchReviewItemSchema = privateReference.extend({
  metadata: itchMetadataSchema.nullable(),
  edition: edition.nullable(),
  linked_game_slug: z.string().nullable(),
});
export const itchReceiptSchema = privateReference.extend({
  kind: z.literal("enrichment").optional(),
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
