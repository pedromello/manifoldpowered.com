import type { ItchMetadata, ItchReviewInput } from "contracts/itch-submissions";
import { prisma } from "infra/database";
import { NotFoundError, ValidationError } from "infra/errors";
import {
  listPendingItchSubmissions,
  prepareItchPreview,
  refreshItchReviewMetadata,
  reviewItchSubmission,
  submitItchProject,
} from "models/itch_submissions";
import { createUnclaimedGame } from "tests/integration/_helpers/game_ownership_claim";
import orchestrator from "tests/orchestrator";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

function listedGame(project_url: string): ItchMetadata {
  return {
    project_url,
    title: "Source revision fixture",
    summary: "A game used to verify review decisions.",
    studio: null,
    cover_url: "https://img.itch.zone/example/original/fixture.png",
    platforms: [],
    classification: "game",
    edition: "full",
    discovery: "verified",
    listing_evidence_url: "https://itch.io/games/tag-puzzle",
    captured_at: new Date().toISOString(),
  };
}

test("a newer restriction prevents a late refresh or earlier preview from restoring listing evidence", async () => {
  const reviewer = await orchestrator.createAdminUser();
  const project_url = "https://fixture.itch.io/source-revision";
  const source = listedGame(project_url);
  const preview = await prepareItchPreview(
    reviewer.id,
    project_url,
    async () => source,
  );
  const input = { preview_id: preview.preview_id, edition: "full" as const };
  await submitItchProject(reviewer.id, input);
  const [pending] = await listPendingItchSubmissions();
  const approve: Extract<ItchReviewInput, { decision: "approve" }> = {
    decision: "approve",
    title: source.title!,
    description: source.summary!,
    cover_url: source.cover_url!,
    edition: "full",
    description_origin: "source",
    reuse_basis: "license",
  };

  const started = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<ItchMetadata>();
  const inFlight = refreshItchReviewMetadata(
    pending.id,
    reviewer.id,
    async () => {
      started.resolve();
      return delayed.promise;
    },
  );
  await started.promise;
  try {
    await expect(
      reviewItchSubmission(pending.id, reviewer.id, approve),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      refreshItchReviewMetadata(pending.id, reviewer.id, async () => {
        throw new NotFoundError({
          message: "The project is restricted.",
          action: "Keep the submission private.",
        });
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
  } finally {
    delayed.resolve(source);
    await inFlight;
  }
  await submitItchProject(reviewer.id, input);
  const [after] = await listPendingItchSubmissions();
  expect(after.metadata).toMatchObject({
    discovery: "unverified",
    listing_evidence_url: null,
  });
  await expect(
    reviewItchSubmission(pending.id, reviewer.id, approve),
  ).rejects.toBeInstanceOf(ValidationError);
  expect(
    await prisma.game.count({ where: { itch_project_url: project_url } }),
  ).toBe(0);
});

test.each(["approve", "reject"] as const)(
  "a repeat after %s keeps the private enrichment receipt and the original catalog link",
  async (decision) => {
    const actor = await orchestrator.createAdminUser();
    const source = listedGame(`https://fixture.itch.io/enrichment-${decision}`);
    const game = await createUnclaimedGame(`Existing game ${decision}`);
    await prisma.game.update({
      where: { id: game.id },
      data: { itch_project_url: source.project_url, itch_edition: "full" },
    });
    const original = await prisma.itchSubmission.create({
      data: {
        status: "APPROVED",
        game_id: game.id,
        project_url: source.project_url,
      },
    });
    const preview = await prepareItchPreview(
      actor.id,
      source.project_url,
      async () => source,
    );
    const input = { preview_id: preview.preview_id, edition: "full" as const };
    const first = await submitItchProject(actor.id, input);
    expect(first).toMatchObject({
      created: true,
      receipt: { kind: "enrichment", status: "PENDING" },
    });
    await reviewItchSubmission(
      original.id,
      actor.id,
      decision === "reject"
        ? {
            decision: "reject",
            reason: "Reuse permission was not established.",
          }
        : {
            decision: "approve",
            title: source.title!,
            description: source.summary!,
            cover_url: source.cover_url!,
            edition: "full",
            description_origin: "source",
            reuse_basis: "license",
            target_game_slug: game.slug,
          },
    );
    const repeated = await submitItchProject(actor.id, input);
    expect(repeated).toMatchObject({
      created: false,
      receipt: {
        id: first.receipt.id,
        kind: "enrichment",
        status: decision === "reject" ? "REJECTED" : "APPROVED",
      },
    });
    const stored = await prisma.itchSubmission.findUniqueOrThrow({
      where: { id: original.id },
    });
    expect(stored).toMatchObject({ status: "APPROVED", game_id: game.id });
    expect(
      await prisma.itchSubmissionReceipt.count({
        where: { submission_id: original.id, user_id: actor.id },
      }),
    ).toBe(1);
  },
);
