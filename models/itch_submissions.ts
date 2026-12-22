import { randomUUID } from "node:crypto";
import { Prisma, type ItchSubmission } from "generated/prisma/client";
import {
  itchMetadataSchema,
  itchPreviewInputSchema,
  itchReviewInputSchema,
  itchReviewItemSchema,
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
import {
  publishItchMetadata,
  lockItchRefreshTarget,
} from "models/itch_publication";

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
  if (!result.success || result.data.project_url !== url) {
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
  SELECT r.id, (r.enrichment OR s.refresh_game_id IS NOT NULL) AS enrichment, s.project_url, r.suggested_title AS title,
    suggested.slug AS suggested_game_slug,
    CASE WHEN r.enrichment THEN s.enrichment_status ELSE s.status END AS status,
    CASE WHEN NOT r.enrichment OR s.enrichment_status = 'APPROVED' THEN g.slug END AS game_slug
  FROM itch_submission_receipts r
  JOIN itch_submissions s ON s.id = r.submission_id
  LEFT JOIN games suggested ON suggested.slug = r.suggested_game_slug AND suggested.status IN ('ACTIVE','ONLY_DISPLAY')
  LEFT JOIN games g ON g.id = COALESCE(s.refresh_game_id,s.game_id) AND g.itch_project_url = s.project_url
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

export async function findOwnItchReceipt(
  userId: string,
  id: string,
): Promise<ItchReceipt | null> {
  const [row] = await prisma.$queryRaw<ReceiptRow[]>`
    ${receiptQuery} WHERE r.user_id = ${userId} AND r.id = ${id}`;
  return row ? presentReceipt(row) : null;
}

// Old link suggestions and enrichment cases may be rejected, but cannot create a game.
const legacyTarget = Prisma.sql`(s.refresh_game_id IS NULL AND (s.game_id IS NOT NULL OR EXISTS (
  SELECT 1 FROM itch_submission_receipts prior WHERE prior.submission_id = s.id AND prior.suggested_game_slug IS NOT NULL
) OR EXISTS (SELECT 1 FROM games linked WHERE linked.itch_project_url = s.project_url)))`;

export const pendingItchReviewsQuery = Prisma.sql`
    SELECT s.id,s.created_at,s.project_url,r.suggested_title AS title,suggested.slug AS suggested_game_slug,
           s.refresh_game_id IS NOT NULL AS is_refresh,s.metadata,s.proposed_edition AS edition,g.slug AS linked_game_slug,
           ${legacyTarget} AS legacy_target, s.metadata_refresh_id IS NOT NULL AS needs_source_refresh
    FROM itch_submissions s
    JOIN LATERAL (
      SELECT suggested_title,suggested_game_slug FROM itch_submission_receipts
      WHERE submission_id = s.id AND enrichment = (s.enrichment_status IS NOT NULL AND s.status = 'APPROVED')
      ORDER BY (suggested_game_slug IS NULL),created_at,id LIMIT 1
    ) r ON TRUE
    LEFT JOIN games suggested ON suggested.slug = r.suggested_game_slug AND suggested.status IN ('ACTIVE','ONLY_DISPLAY')
    LEFT JOIN games g ON g.id=COALESCE(s.refresh_game_id,s.game_id) AND g.itch_project_url=s.project_url AND g.status IN ('ACTIVE','ONLY_DISPLAY')
    WHERE (s.status='PENDING' OR s.enrichment_status='PENDING')`;

function presentReview(row: ItchReviewItem): ItchReviewItem {
  const parsed = itchMetadataSchema.safeParse(row.metadata);
  const metadata =
    parsed.success && parsed.data.project_url === row.project_url
      ? parsed.data
      : null;
  return itchReviewItemSchema.parse({
    ...row,
    metadata,
    needs_source_refresh:
      row.needs_source_refresh ||
      !metadata ||
      metadata.classification === "unknown",
  });
}

export async function findPendingItchSubmission(
  id: string,
): Promise<ItchReviewItem | null> {
  const [row] = await prisma.$queryRaw<
    ItchReviewItem[]
  >`${pendingItchReviewsQuery} AND s.id=${id}`;
  return row ? presentReview(row) : null;
}

export async function listPendingItchSubmissions(
  options = firstPage,
): Promise<ItchReviewItem[]> {
  const rows = await prisma.$queryRaw<ItchReviewItem[]>`
    ${pendingItchReviewsQuery} ORDER BY s.created_at,s.id LIMIT ${options.take} OFFSET ${options.offset}`;
  return rows.map(presentReview);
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
  const { preview_id, edition, refresh_game_id } = parsed.data;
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
    const project_url = preview.project_url;
    const linked = await tx.game.findUnique({
      where: { itch_project_url: project_url },
      select: { id: true },
    });
    if ((!linked || refresh_game_id) && metadata.classification === "other")
      throw invalid(
        "This itch.io project is not a game.",
        "Choose an itch.io game project.",
      );
    let submissionId: string;
    let alreadyPending = false;
    if (refresh_game_id) {
      // Serialize concurrent refresh requests on the exact public source binding.
      await lockItchRefreshTarget(tx, refresh_game_id, project_url);
      const pending = await tx.itchSubmission.findFirst({
        where: { refresh_game_id, project_url, status: "PENDING" },
        select: { id: true },
      });
      if (preview.confirmed_at && !pending) throw reviewConflict();
      alreadyPending = Boolean(pending);
      const revision =
        pending ??
        (await tx.itchSubmission.create({
          data: {
            project_url,
            refresh_game_id,
            metadata,
            proposed_edition: edition,
          },
          select: { id: true },
        }));
      submissionId = revision.id;
    } else {
      await tx.itchSubmission.createMany({
        data: {
          project_url,
          ...(linked
            ? { status: "APPROVED", game_id: linked.id }
            : { metadata, proposed_edition: edition }),
        },
        skipDuplicates: true,
      });
      const [original] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM itch_submissions WHERE project_url=${project_url} AND refresh_game_id IS NULL FOR UPDATE`;
      submissionId = original.id;
    }
    // A new receipt identifies a new private submission. Existing receipts remain immutable.
    const inserted = await tx.itchSubmissionReceipt.createMany({
      data: {
        user_id: userId,
        submission_id: submissionId,
        suggested_title:
          metadata.title ?? new URL(project_url).pathname.slice(1, 256),
      },
      skipDuplicates: true,
    });
    const [receipt] = await tx.$queryRaw<ReceiptRow[]>`
      ${receiptQuery} WHERE r.user_id=${userId} AND r.submission_id=${submissionId} AND NOT r.enrichment`;
    return {
      created:
        !alreadyPending && inserted.count === 1 && receipt.status === "PENDING",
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
    (ItchSubmission & { legacy_target: boolean })[]
  >`SELECT s.*, ${legacyTarget} AS legacy_target FROM itch_submissions s WHERE s.id=${id} FOR UPDATE OF s`;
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
    // A failed or superseded fetch must never restore a snapshot for a restricted project.
    await tx.itchSubmission.update({
      where: { id },
      data: { metadata_refresh_id: revision },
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
    >`${pendingItchReviewsQuery} AND s.id=${id}`;
    return presentReview(item);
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
      if (s.legacy_target)
        throw new ConflictError({
          message: "This submission refers to an existing catalog entry.",
          action:
            "Keep it pending for separate review or reject the submission.",
        });
      const source = itchMetadataSchema.safeParse(s.metadata);
      if (
        s.metadata_refresh_id ||
        !source.success ||
        source.data.project_url !== s.project_url ||
        source.data.classification !== "game"
      ) {
        throw invalid(
          "The project page has not confirmed that this is a game.",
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
      observed = metadata;
      game = await publishItchMetadata(
        tx,
        s.project_url,
        {
          ...decision,
          gallery: decision.include_gallery ? metadata.gallery : undefined,
          rich_description: decision.include_source_body
            ? metadata.rich_description
            : undefined,
          creator: metadata.studio,
          platforms: metadata.platforms,
        },
        s.refresh_game_id,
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
                captured_at: observed!.captured_at,
                enrichment,
                refresh: Boolean(s.refresh_game_id),
                game_id: game!.id,
              }
            : {
                project_url: s.project_url,
                enrichment,
                ...(s.refresh_game_id
                  ? { refresh: true, game_id: s.refresh_game_id }
                  : {}),
              },
      },
      tx,
    );
    return { id, status, game_slug: game?.slug ?? null };
  });
}
