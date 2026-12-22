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
import orchestrator from "tests/orchestrator";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

function projectPage(project_url: string): ItchMetadata {
  return {
    project_url,
    title: "Source revision fixture",
    summary: "A game used to verify review decisions.",
    studio: null,
    cover_url: "https://img.itch.zone/example/original/fixture.png",
    platforms: [],
    classification: "game",
    edition: "full",
    captured_at: new Date().toISOString(),
  };
}

test("a newer restriction prevents a late refresh or earlier preview from restoring the direct source", async () => {
  const reviewer = await orchestrator.createAdminUser();
  const project_url = "https://fixture.itch.io/source-revision";
  const source = projectPage(project_url);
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
  expect(after.needs_source_refresh).toBe(true);
  await expect(
    reviewItchSubmission(pending.id, reviewer.id, approve),
  ).rejects.toBeInstanceOf(ValidationError);
  expect(
    await prisma.game.count({ where: { itch_project_url: project_url } }),
  ).toBe(0);
});

test("direct refresh recovers a pending proposal without historical source data", async () => {
  const reviewer = await orchestrator.createAdminUser();
  const url = "https://fixture.itch.io/legacy-source";
  const record = await prisma.itchSubmission.create({
    data: { project_url: url },
  });
  await prisma.itchSubmissionReceipt.create({
    data: {
      user_id: reviewer.id,
      submission_id: record.id,
      suggested_title: "Legacy",
    },
  });
  const source = projectPage(url);
  const duplicate = await prepareItchPreview(
    reviewer.id,
    url,
    async () => source,
  );
  await submitItchProject(reviewer.id, {
    preview_id: duplicate.preview_id,
    edition: "full",
  });
  const fromQueue = (await listPendingItchSubmissions()).find(
    (row) => row.id === record.id,
  );
  expect(fromQueue).toMatchObject({
    metadata: null,
    needs_source_refresh: true,
  });
  const refreshed = await refreshItchReviewMetadata(
    record.id,
    reviewer.id,
    async () => source,
  );
  expect(refreshed).toMatchObject({
    metadata: source,
    needs_source_refresh: false,
  });
  expect(await prisma.game.count({ where: { itch_project_url: url } })).toBe(0);
});

test("old direct snapshots with obsolete Browse fields retain their source and can be reviewed", async () => {
  const reviewer = await orchestrator.createAdminUser();
  const url = "https://fixture.itch.io/old-source";
  const source = {
    ...projectPage(url),
    captured_at: "2020-01-01T00:00:00.000Z",
  };
  const record = await prisma.itchSubmission.create({
    data: {
      project_url: url,
      metadata: {
        ...source,
        discovery: "unverified",
        listing_evidence_url: null,
      },
      proposed_edition: "full",
    },
  });
  await prisma.itchSubmissionReceipt.create({
    data: {
      user_id: reviewer.id,
      submission_id: record.id,
      suggested_title: "Old source",
    },
  });
  const fromQueue = (await listPendingItchSubmissions()).find(
    (row) => row.id === record.id,
  );
  expect(fromQueue?.metadata).toEqual(source);
  expect(fromQueue?.needs_source_refresh).toBe(false);
  const decision = await reviewItchSubmission(record.id, reviewer.id, {
    decision: "approve",
    title: source.title!,
    description: source.summary!,
    cover_url: source.cover_url!,
    edition: "full",
    description_origin: "source",
    reuse_basis: "license",
  });
  expect(decision.status).toBe("APPROVED");
});
