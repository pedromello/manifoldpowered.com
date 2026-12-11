import { z } from "zod";
import { isItchCoverUrl, parseItchProjectUrl } from "../lib/itch";

const title = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/^[^\p{Cc}]+$/u);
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

export const itchDescriptionLimits = {
  blocks: 48,
  images: 8,
  paragraph: 1500,
  text: 12000,
} as const;
const inlineText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u);
export const itchDescriptionSchema = z
  .array(
    z.discriminatedUnion("type", [
      z.strictObject({
        type: z.literal("paragraph"),
        text: inlineText(itchDescriptionLimits.paragraph),
      }),
      z.strictObject({
        type: z.literal("image"),
        url: cover,
        alt: inlineText(255).optional(),
      }),
    ]),
  )
  .min(1)
  .max(itchDescriptionLimits.blocks)
  .refine(
    (blocks) =>
      blocks.filter((block) => block.type === "image").length <=
        itchDescriptionLimits.images &&
      blocks.reduce(
        (size, block) =>
          size + (block.type === "paragraph" ? block.text.length : 0),
        0,
      ) <= itchDescriptionLimits.text,
  );
export type ItchDescription = z.infer<typeof itchDescriptionSchema>;

// Old server snapshots contain Browse fields. Only direct project metadata leaves this boundary.
export const maxItchScreenshots = 20;
export const itchMetadataSchema = z.object({
  project_url: projectUrl,
  title: title.nullable(),
  rich_description: itchDescriptionSchema.optional(),
  gallery: z
    .strictObject({
      screenshots: z.array(cover).max(maxItchScreenshots),
      videos: z
        .array(
          z
            .string()
            .regex(/^https:\/\/www\.youtube\.com\/watch\?v=[a-zA-Z0-9_-]{11}$/),
        )
        .max(1),
    })
    .optional(),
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
  captured_at: z.iso.datetime(),
});
export type ItchMetadata = z.infer<typeof itchMetadataSchema>;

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
  refresh_game_id: z.uuid().optional(),
  edition,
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
    include_gallery: z.literal(true).optional(),
    include_source_body: z.literal(true).optional(),
    rights_note: z.string().trim().max(1000).optional(),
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
  is_refresh: z.boolean().optional(),
  legacy_target: z.boolean().optional(),
  needs_source_refresh: z.boolean().optional(),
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
