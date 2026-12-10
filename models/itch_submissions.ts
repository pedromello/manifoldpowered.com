import { createHash } from "node:crypto";
import {
  Prisma,
  type GameStatus,
  type ItchSubmission,
} from "generated/prisma/client";
import {
  itchReviewInputSchema,
  itchSubmissionInputSchema,
  type ItchDecisionResult,
  type ItchReceipt,
  type ItchReviewInput,
  type ItchReviewItem,
  type ItchSubmissionInput,
} from "contracts/itch-submissions";
import { prisma } from "infra/database";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "infra/errors";
import auditLog from "models/audit_log";
import gameLocalization from "models/game_localization";
import { checkImportQuota } from "models/external_import/attempts";

type Tx = Prisma.TransactionClient;
type Case = Pick<ItchSubmission, "id" | "project_url" | "status" | "game_id">;
const publicStatuses: GameStatus[] = ["ACTIVE", "ONLY_DISPLAY"];

const itchQuota = {
  label: "itch.io",
  userLock: (userId: string) => `itch-user:${userId}`,
  count: (tx: Tx, userId: string, since: Date) =>
    tx.itchImportAttempt.count({
      where: { user_id: userId, created_at: { gte: since } },
    }),
};

function gameUnavailable() {
  return new NotFoundError({
    message: "The selected catalog game was not found.",
    action: "Choose a visible catalog game or leave the field empty.",
  });
}

const receiptQuery = Prisma.sql`
  SELECT r.id, s.project_url, r.suggested_title AS title, r.suggested_game_slug,
         s.status, g.slug AS game_slug
  FROM itch_submission_receipts r
  JOIN itch_submissions s ON s.id = r.submission_id
  LEFT JOIN games g ON g.id = s.game_id AND g.itch_project_url = s.project_url
    AND g.status IN ('ACTIVE', 'ONLY_DISPLAY')`;

type ListOptions = { offset: number; take: number };
const firstPage: ListOptions = { offset: 0, take: 25 };

export function listOwnItchSubmissions(
  userId: string,
  options: ListOptions = firstPage,
): Promise<ItchReceipt[]> {
  return prisma.$queryRaw<ItchReceipt[]>`
    ${receiptQuery} WHERE r.user_id = ${userId} ORDER BY r.created_at DESC, r.id
    LIMIT ${options.take} OFFSET ${options.offset}`;
}

export function listPendingItchSubmissions(
  options: ListOptions = firstPage,
): Promise<ItchReviewItem[]> {
  // Submitters have distinct receipts, while moderators see one case per URL.
  return prisma.$queryRaw<ItchReviewItem[]>`
    SELECT s.id, s.project_url, r.suggested_title AS title, r.suggested_game_slug
    FROM itch_submissions s
    JOIN LATERAL (
      SELECT suggested_title, suggested_game_slug FROM itch_submission_receipts
      WHERE submission_id = s.id
      ORDER BY (suggested_game_slug IS NULL), created_at, id LIMIT 1
    ) r ON TRUE
    WHERE s.status = 'PENDING' ORDER BY s.created_at, s.id
    LIMIT ${options.take} OFFSET ${options.offset}`;
}

export async function submitItchProject(
  userId: string,
  input: ItchSubmissionInput,
): Promise<{ created: boolean; receipt: ItchReceipt }> {
  const parsed = itchSubmissionInputSchema.safeParse(input);
  if (!parsed.success)
    throw new ValidationError({
      message: "The itch.io submission input is invalid.",
      action: "Check the project URL, title, and suggested game.",
      context: parsed.error.issues,
    });
  const { project_url, title, suggested_game_slug } = parsed.data;

  // As in the external import service, failed lookups and duplicate attempts count.
  await prisma.$transaction(async (tx) => {
    const account = await checkImportQuota(tx, userId, itchQuota);
    if (!account)
      throw new NotFoundError({
        message: "The submitting account was not found.",
        action: "Sign in again and retry the submission.",
      });
    await tx.itchImportAttempt.create({ data: { user_id: userId } });
  });

  return prisma.$transaction(async (tx) => {
    const linked = await tx.game.findUnique({
      where: { itch_project_url: project_url },
      select: { id: true },
    });
    // The unique URL handles simultaneous first submissions across processes.
    await tx.itchSubmission.createMany({
      data: {
        project_url,
        ...(linked ? { status: "APPROVED", game_id: linked.id } : {}),
      },
      skipDuplicates: true,
    });
    const [submission] = await tx.$queryRaw<Case[]>`
      SELECT id, project_url, status, game_id FROM itch_submissions
      WHERE project_url = ${project_url} FOR UPDATE`;
    let receipt = await tx.itchSubmissionReceipt.findUnique({
      where: {
        submission_id_user_id: {
          submission_id: submission.id,
          user_id: userId,
        },
      },
    });
    const created = !receipt && submission.status === "PENDING";
    if (!receipt) {
      if (suggested_game_slug) {
        const suggested = await tx.game.findUnique({
          where: { slug: suggested_game_slug, status: { in: publicStatuses } },
          select: { id: true },
        });
        if (!suggested) throw gameUnavailable();
      }
      receipt = await tx.itchSubmissionReceipt.create({
        data: {
          user_id: userId,
          submission_id: submission.id,
          suggested_title: title,
          suggested_game_slug,
        },
      });
    }
    const [own] = await tx.$queryRaw<ItchReceipt[]>`
      ${receiptQuery} WHERE r.id = ${receipt.id} AND r.user_id = ${userId}`;
    return { created, receipt: own };
  });
}

async function publishReviewedProject(
  tx: Tx,
  submission: Case,
  decision: Extract<ItchReviewInput, { decision: "approve" }>,
) {
  const source = {
    itch_project_url: submission.project_url,
    itch_edition: decision.edition,
  };
  if (decision.target_game_slug) {
    const [target] = await tx.$queryRaw<
      { id: string; itch_project_url: string | null }[]
    >`SELECT id, itch_project_url FROM games WHERE slug = ${decision.target_game_slug}
        AND status IN ('ACTIVE', 'ONLY_DISPLAY') FOR UPDATE`;
    if (!target) throw gameUnavailable();
    if (target.itch_project_url !== null)
      throw new ConflictError({
        message: "This catalog game already has an itch.io edition.",
        action: "Review the edition and choose its correct catalog entry.",
      });
    return tx.game.update({
      where: { id: target.id },
      data: source,
      select: { id: true, slug: true },
    });
  }
  const projectSlug = new URL(submission.project_url).pathname
    .slice(1, 175)
    .toLowerCase();
  const sourceId = createHash("sha256")
    .update(submission.project_url)
    .digest("hex")
    .slice(0, 16);
  const copy = {
    title: decision.title,
    description: "",
    detailed_description: "",
  };
  return tx.game
    .create({
      data: {
        ...source,
        itch_catalog_only: true,
        ...copy,
        localizations: { create: gameLocalization.portugueseFallback(copy) },
        slug: `${projectSlug}-itch-${sourceId}`,
        developer_name: "",
        media: { screenshots: [], videos: [] },
        status: "ONLY_DISPLAY",
        price: 0,
      },
      select: { id: true, slug: true },
    })
    .catch((error: unknown) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new ConflictError({
          message:
            "The reviewed project conflicts with an existing catalog entry.",
          action:
            "Check the source and select the matching catalog game explicitly.",
        });
      throw error;
    });
}

export async function reviewItchSubmission(
  id: string,
  reviewerId: string,
  input: ItchReviewInput,
): Promise<ItchDecisionResult> {
  const parsed = itchReviewInputSchema.safeParse(input);
  if (!parsed.success)
    throw new ValidationError({
      message: "The itch.io review decision is invalid.",
      action: "Check the listing evidence, edition, and classification.",
      context: parsed.error.issues,
    });
  const decision = parsed.data;
  return prisma.$transaction(async (tx) => {
    // Serialize this approval with a concurrent revocation of reviewer permissions.
    const [reviewer] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE id = ${reviewerId}
        AND 'review:itch_submission:any' = ANY(features) FOR SHARE`;
    if (!reviewer)
      throw new ForbiddenError({
        message: "You do not have permission to review itch.io submissions.",
        action: "Ask an authorized catalog reviewer to review the submission.",
      });
    const [submission] = await tx.$queryRaw<Case[]>`
      SELECT id, project_url, status, game_id FROM itch_submissions WHERE id = ${id} FOR UPDATE`;
    if (!submission)
      throw new NotFoundError({
        message: "The itch.io submission was not found.",
        action: "Reload the review queue.",
      });
    if (submission.status !== "PENDING")
      throw new ConflictError({
        message: "This itch.io submission has already been reviewed.",
        action: "Reload the review queue.",
      });
    const approved = decision.decision === "approve";
    const game = approved
      ? await publishReviewedProject(tx, submission, decision)
      : null;
    const status = approved ? "APPROVED" : "REJECTED";
    await tx.itchSubmission.update({
      where: { id },
      data: { status, game_id: game?.id ?? null },
    });
    await auditLog.record(
      {
        admin_user_id: reviewerId,
        action: `itch_submission:${decision.decision}`,
        target_type: "itch_submission",
        target_id: id,
        reason: approved ? undefined : decision.reason,
        metadata: approved
          ? {
              project_url: submission.project_url,
              title: decision.title,
              edition: decision.edition,
              classification: decision.classification,
              visibility: decision.visibility,
              listing_evidence_url: decision.listing_evidence_url,
              target_game_slug: decision.target_game_slug ?? null,
              game_id: game!.id,
            }
          : { project_url: submission.project_url },
      },
      tx,
    );
    return { id, status, game_slug: game?.slug ?? null };
  });
}
