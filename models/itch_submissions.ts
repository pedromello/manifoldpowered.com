import { randomUUID } from "node:crypto";
import { Prisma, type ItchSubmission } from "generated/prisma/client";
import {
  hasItchListingEvidence,
  isItchMetadataFresh,
  itchMetadataSchema,
  itchPreviewInputSchema,
  itchReviewInputSchema,
  itchSubmissionInputSchema,
  type ItchMetadata,
  type ItchPreviewResult,
  type ItchReceipt,
  type ItchReviewItem,
  type ItchDecisionResult,
  type ItchReviewInput,
  type ItchSubmissionInput,
} from "contracts/itch-submissions";
import { prisma } from "infra/database";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceError,
  ValidationError,
} from "infra/errors";
import auditLog from "models/audit_log";
import { checkImportQuota } from "models/external_import/attempts";
import { fetchItchMetadata } from "models/external_import/itch_strategy";
import { publishItchMetadata } from "models/itch_publication";

type Tx = Prisma.TransactionClient;
type ListOptions = { offset: number; take: number };
const firstPage: ListOptions = { offset: 0, take: 25 };
const itchQuota = {
  label: "itch.io",
  userLock: (userId: string) => `itch-user:${userId}`,
  count: (tx: Tx, userId: string, since: Date) =>
    tx.itchImportAttempt.count({
      where: { user_id: userId, created_at: { gte: since } },
    }),
};

function unavailableGame() {
  return new NotFoundError({
    message: "The selected catalog game was not found.",
    action: "Choose a visible catalog game or leave the field empty.",
  });
}
function reviewConflict() {
  return new ConflictError({
    message: "This itch.io submission has already been reviewed.",
    action: "Reload the review queue.",
  });
}
function invalid(message: string, action: string, context?: unknown) {
  return new ValidationError({ message, action, context });
}

async function recordAttempt(tx: Tx, userId: string) {
  if (!(await checkImportQuota(tx, userId, itchQuota)))
    throw new NotFoundError({
      message: "The submitting account was not found.",
      action: "Sign in again and retry the submission.",
    });
  await tx.itchImportAttempt.create({ data: { user_id: userId } });
}

async function collectMetadata(
  userId: string,
  url: string,
  fetchMetadata: typeof fetchItchMetadata,
) {
  await prisma.$transaction((tx) => recordAttempt(tx, userId));
  const result = itchMetadataSchema.safeParse(await fetchMetadata(url));
  if (
    !result.success ||
    result.data.project_url !== url ||
    !isItchMetadataFresh(result.data)
  ) {
    throw new ServiceError({
      message: "The itch.io source returned invalid project metadata.",
      action: "Refresh the preview and try again.",
    });
  }
  return result.data;
}

export async function prepareItchPreview(
  userId: string,
  inputUrl: string,
  fetchMetadata = fetchItchMetadata,
): Promise<ItchPreviewResult> {
  const parsed = itchPreviewInputSchema.safeParse({ project_url: inputUrl });
  if (!parsed.success)
    throw invalid(
      "The itch.io project URL is invalid.",
      "Enter an itch.io project URL.",
      parsed.error.issues,
    );
  const metadata = await collectMetadata(
    userId,
    parsed.data.project_url,
    fetchMetadata,
  );
  const preview = await prisma.$transaction(async (tx) => {
    await tx.itchProjectPreview.deleteMany({
      where: { expires_at: { lte: new Date() } },
    });
    return tx.itchProjectPreview.create({
      data: {
        user_id: userId,
        project_url: metadata.project_url,
        metadata,
        expires_at: new Date(Date.now() + 20 * 60 * 1000),
      },
      select: { id: true },
    });
  });
  return { preview_id: preview.id, metadata };
}

const receiptQuery = Prisma.sql`
  SELECT r.id, r.enrichment, s.project_url, r.suggested_title AS title,
    CASE WHEN NOT r.enrichment OR g.slug IS NOT NULL THEN r.suggested_game_slug END AS suggested_game_slug,
    CASE WHEN r.enrichment THEN s.enrichment_status ELSE s.status END AS status,
    CASE WHEN NOT r.enrichment OR s.enrichment_status = 'APPROVED' THEN g.slug END AS game_slug
  FROM itch_submission_receipts r
  JOIN itch_submissions s ON s.id = r.submission_id
  LEFT JOIN games g ON g.id = s.game_id AND g.itch_project_url = s.project_url
    AND g.status IN ('ACTIVE', 'ONLY_DISPLAY')`;

type ReceiptRow = Omit<ItchReceipt, "kind"> & { enrichment: boolean };
function presentReceipt({ enrichment, ...receipt }: ReceiptRow): ItchReceipt {
  return enrichment ? { ...receipt, kind: "enrichment" } : receipt;
}

export async function listOwnItchSubmissions(
  userId: string,
  options = firstPage,
): Promise<ItchReceipt[]> {
  const rows = await prisma.$queryRaw<ReceiptRow[]>`
    ${receiptQuery} WHERE r.user_id = ${userId} ORDER BY r.created_at DESC, r.id
    LIMIT ${options.take} OFFSET ${options.offset}`;
  return rows.map(presentReceipt);
}

const reviewQuery = Prisma.sql`
    SELECT s.id,s.project_url,r.suggested_title AS title,r.suggested_game_slug,
           s.metadata,s.proposed_edition AS edition,g.slug AS linked_game_slug
    FROM itch_submissions s
    JOIN LATERAL (
      SELECT suggested_title,suggested_game_slug FROM itch_submission_receipts
      WHERE submission_id = s.id AND enrichment = (s.enrichment_status IS NOT NULL AND s.status = 'APPROVED')
      ORDER BY (suggested_game_slug IS NULL),created_at,id LIMIT 1
    ) r ON TRUE
    LEFT JOIN games g ON g.id=s.game_id AND g.itch_project_url=s.project_url AND g.status IN ('ACTIVE','ONLY_DISPLAY')
    WHERE (s.status='PENDING' OR s.enrichment_status='PENDING')`;

export function listPendingItchSubmissions(
  options = firstPage,
): Promise<ItchReviewItem[]> {
  return prisma.$queryRaw<ItchReviewItem[]>`
    ${reviewQuery} ORDER BY s.created_at,s.id LIMIT ${options.take} OFFSET ${options.offset}`;
}

export async function submitItchProject(
  userId: string,
  input: ItchSubmissionInput,
): Promise<{ created: boolean; receipt: ItchReceipt }> {
  const parsed = itchSubmissionInputSchema.safeParse(input);
  if (!parsed.success)
    throw invalid(
      "The itch.io submission input is invalid.",
      "Check the preview and select an edition.",
      parsed.error.issues,
    );
  const { preview_id, edition, suggested_game_slug } = parsed.data;
  return prisma.$transaction(async (tx) => {
    const [preview] = await tx.$queryRaw<
      { project_url: string; metadata: unknown; confirmed_at: Date | null }[]
    >`
      SELECT project_url,metadata,confirmed_at FROM itch_project_previews
      WHERE id=${preview_id} AND user_id=${userId} AND expires_at>clock_timestamp() FOR UPDATE`;
    if (!preview)
      throw new NotFoundError({
        message: "This private itch.io preview is unavailable.",
        action: "Open a new preview and try again.",
      });
    if (preview.confirmed_at) await recordAttempt(tx, userId);
    else
      await tx.itchProjectPreview.update({
        where: { id: preview_id },
        data: { confirmed_at: new Date() },
      });
    const metadata = itchMetadataSchema.parse(preview.metadata);
    if (metadata.classification === "other")
      throw invalid(
        "This itch.io project is not a game.",
        "Choose an itch.io game project.",
      );
    const project_url = preview.project_url;
    const linked = await tx.game.findUnique({
      where: { itch_project_url: project_url },
      select: {
        id: true,
        slug: true,
        status: true,
        title: true,
        description: true,
        media: true,
      },
    });
    await tx.itchSubmission.createMany({
      data: {
        project_url,
        ...(linked ? { status: "APPROVED", game_id: linked.id } : {}),
      },
      skipDuplicates: true,
    });
    const [s] = await tx.$queryRaw<
      ItchSubmission[]
    >`SELECT * FROM itch_submissions WHERE project_url=${project_url} FOR UPDATE`;
    if (suggested_game_slug) {
      const candidate = await tx.game.findUnique({
        where: {
          slug: suggested_game_slug,
          status: { in: ["ACTIVE", "ONLY_DISPLAY"] },
        },
        select: { id: true },
      });
      if (!candidate) throw unavailableGame();
      if (linked && candidate.id !== linked.id)
        throw new ConflictError({
          message:
            "The project URL is already linked to another catalog entry.",
          action: "Use the existing catalog entry.",
        });
    }
    const linkedVisible =
      linked &&
      (linked.status === "ACTIVE" || linked.status === "ONLY_DISPLAY");
    const media = linked?.media;
    const hasCover =
      media &&
      typeof media === "object" &&
      !Array.isArray(media) &&
      typeof media.banner === "string" &&
      media.banner.trim();
    const sameVisibleGame = Boolean(
      s.status === "APPROVED" && linkedVisible && s.game_id === linked?.id,
    );
    const incomplete =
      sameVisibleGame &&
      (!linked!.title.trim() || !linked!.description.trim() || !hasCover);
    // A repeat after the decision retains the actor's receipt for this enrichment.
    if (
      s.enrichment_status === "APPROVED" ||
      s.enrichment_status === "REJECTED"
    ) {
      const [previous] = await tx.$queryRaw<ReceiptRow[]>`
        ${receiptQuery} WHERE r.user_id=${userId} AND r.submission_id=${s.id} AND r.enrichment`;
      if (previous)
        return { created: false, receipt: presentReceipt(previous) };
    }
    const enrichment =
      sameVisibleGame &&
      (s.enrichment_status === "PENDING" ||
        (!s.enrichment_status && incomplete));
    if (
      (s.status === "PENDING" || enrichment) &&
      !s.metadata_refresh_id &&
      (!s.metadata ||
        (enrichment && !s.enrichment_status) ||
        !isItchMetadataFresh(itchMetadataSchema.parse(s.metadata)))
    ) {
      await tx.itchSubmission.update({
        where: { id: s.id },
        data: {
          metadata,
          proposed_edition: edition,
          ...(enrichment ? { enrichment_status: "PENDING" } : {}),
        },
      });
    }
    // A new receipt identifies a new private submission. Existing receipts remain immutable.
    const inserted = await tx.itchSubmissionReceipt.createMany({
      data: {
        user_id: userId,
        submission_id: s.id,
        enrichment,
        suggested_title:
          metadata.title ?? new URL(project_url).pathname.slice(1, 256),
        suggested_game_slug: enrichment ? linked!.slug : suggested_game_slug,
      },
      skipDuplicates: true,
    });
    const [receipt] = await tx.$queryRaw<ReceiptRow[]>`
      ${receiptQuery} WHERE r.user_id=${userId} AND r.submission_id=${s.id} AND r.enrichment=${enrichment}`;
    return {
      created: inserted.count === 1 && receipt.status === "PENDING",
      receipt: presentReceipt(receipt),
    };
  });
}

async function lockReviewCase(tx: Tx, id: string, reviewerId: string) {
  const [reviewer] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM users WHERE id=${reviewerId} AND 'review:itch_submission:any'=ANY(features) FOR SHARE`;
  if (!reviewer)
    throw new ForbiddenError({
      message: "You do not have permission to review itch.io submissions.",
      action: "Ask an authorized catalog reviewer to review the submission.",
    });
  const [submission] = await tx.$queryRaw<
    ItchSubmission[]
  >`SELECT * FROM itch_submissions WHERE id=${id} FOR UPDATE`;
  if (!submission)
    throw new NotFoundError({
      message: "The itch.io submission was not found.",
      action: "Reload the review queue.",
    });
  if (
    submission.status !== "PENDING" &&
    submission.enrichment_status !== "PENDING"
  )
    throw reviewConflict();
  return submission;
}

export async function refreshItchReviewMetadata(
  id: string,
  reviewerId: string,
  fetchMetadata = fetchItchMetadata,
): Promise<ItchReviewItem> {
  const revision = randomUUID();
  const original = await prisma.$transaction(async (tx) => {
    const s = await lockReviewCase(tx, id, reviewerId);
    const prior = itchMetadataSchema.safeParse(s.metadata);
    // Suspend the previous listing evidence before opening the network request.
    // If collecting fails, a successful refresh is required to publish again.
    await tx.itchSubmission.update({
      where: { id },
      data: {
        metadata_refresh_id: revision,
        metadata: prior.success
          ? {
              ...prior.data,
              discovery: "unverified",
              listing_evidence_url: null,
            }
          : Prisma.DbNull,
      },
    });
    return s;
  });
  const metadata = await collectMetadata(
    reviewerId,
    original.project_url,
    fetchMetadata,
  );
  return prisma.$transaction(async (tx) => {
    const current = await lockReviewCase(tx, id, reviewerId);
    if (current.metadata_refresh_id === revision) {
      await tx.itchSubmission.update({
        where: { id },
        data: { metadata, metadata_refresh_id: null },
      });
    }
    const [item] = await tx.$queryRaw<
      ItchReviewItem[]
    >`${reviewQuery} AND s.id=${id}`;
    return item;
  });
}

export async function reviewItchSubmission(
  id: string,
  reviewerId: string,
  input: Exclude<ItchReviewInput, { decision: "refresh" }>,
): Promise<ItchDecisionResult> {
  const parsed = itchReviewInputSchema.safeParse(input);
  if (!parsed.success || parsed.data.decision === "refresh")
    throw invalid(
      "The itch.io review decision is invalid.",
      "Check the corrected catalog fields and reuse permission.",
    );
  const decision = parsed.data;
  return prisma.$transaction(async (tx) => {
    const s = await lockReviewCase(tx, id, reviewerId);
    const enrichment = s.enrichment_status === "PENDING";
    let game: { id: string; slug: string } | null = null;
    let observed: ItchMetadata | null = null;
    if (decision.decision === "approve") {
      const source = itchMetadataSchema.safeParse(s.metadata);
      if (
        s.metadata_refresh_id ||
        !source.success ||
        source.data.project_url !== s.project_url ||
        !isItchMetadataFresh(source.data) ||
        !hasItchListingEvidence(source.data) ||
        source.data.classification !== "game"
      ) {
        throw invalid(
          "This project lacks current evidence of a listed itch.io game.",
          "Refresh the source preview or keep the submission private.",
        );
      }
      const metadata = source.data;
      if (
        decision.description_origin === "editorial" &&
        metadata.summary?.trim() === decision.description.trim()
      ) {
        throw invalid(
          "The editorial description matches the source copy.",
          "Write original text or confirm permission to reuse the source description.",
        );
      }
      if (decision.description_origin === "source" && !metadata.summary) {
        throw invalid(
          "The source did not supply a description.",
          "Supply an original editorial description.",
        );
      }
      if (enrichment) {
        const linked = await tx.game.findUnique({
          where: {
            id: s.game_id!,
            itch_project_url: s.project_url,
            status: { in: ["ACTIVE", "ONLY_DISPLAY"] },
          },
          select: { slug: true },
        });
        if (!linked) throw unavailableGame();
        if (decision.target_game_slug !== linked.slug)
          throw invalid(
            "Enrichment must target the already linked catalog entry.",
            "Confirm the existing catalog game.",
          );
      }
      observed = metadata;
      game = await publishItchMetadata(
        tx,
        s.project_url,
        {
          ...decision,
          creator: metadata.studio,
          platforms: metadata.platforms,
        },
        decision.target_game_slug,
      );
    }
    const status = decision.decision === "approve" ? "APPROVED" : "REJECTED";
    await tx.itchSubmission.update({
      where: { id },
      data: enrichment
        ? { enrichment_status: status }
        : { status, game_id: game?.id ?? null },
    });
    await auditLog.record(
      {
        admin_user_id: reviewerId,
        action: `itch_submission:${decision.decision}`,
        target_type: "itch_submission",
        target_id: id,
        reason: decision.decision === "reject" ? decision.reason : undefined,
        metadata:
          decision.decision === "approve"
            ? {
                ...decision,
                project_url: s.project_url,
                classification: observed!.classification,
                visibility: "listed",
                listing_evidence_url: observed!.listing_evidence_url,
                captured_at: observed!.captured_at,
                enrichment,
                game_id: game!.id,
              }
            : { project_url: s.project_url, enrichment },
      },
      tx,
    );
    return { id, status, game_slug: game?.slug ?? null };
  });
}
