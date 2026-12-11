import { randomUUID } from "node:crypto";
import { prisma } from "infra/database";
import webserver from "infra/webserver";
import orchestrator from "tests/orchestrator";
import type { ItchReviewItem } from "contracts/itch-submissions";

const ownPath = "/api/v1/items/games/itch-import";
const pendingPath = "/api/v1/backoffice/itch-submissions";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

test("private history and the moderation queue paginate with stable ordering and account isolation", async () => {
  const owner = await orchestrator.createAdminUser();
  const other = await orchestrator.createUser();
  await orchestrator.activateUser(other.id);
  const session = await orchestrator.createSession(owner.id);
  const cases = Array.from({ length: 27 }, (_, i) => ({
    id: randomUUID(),
    project_url: `https://review-fixtures.itch.io/edition-${i}`,
    created_at: new Date(1735689600000 + i * 1000),
  }));
  await prisma.itchSubmission.createMany({ data: cases });
  await prisma.itchSubmissionReceipt.createMany({
    data: cases.map((item, i) => ({
      submission_id: item.id,
      user_id: i === 26 ? other.id : owner.id,
      suggested_title: `Game ${i}`,
      created_at: item.created_at,
    })),
  });

  async function get(path: string, page: number) {
    const response = await fetch(
      `${webserver.getOrigin()}${path}?page=${page}`,
      {
        headers: { Cookie: `session_id=${session.token}` },
      },
    );
    expect(response.status).toBe(200);
    const body: { submissions: ItchReviewItem[]; next_page?: number } =
      await response.json();
    return {
      urls: body.submissions.map((item) => item.project_url),
      next: body.next_page,
    };
  }

  const receipts = await prisma.itchSubmissionReceipt.findMany({
    where: { submission_id: { in: [cases[0].id, cases[26].id] } },
    select: { id: true, user_id: true },
  });
  for (const receipt of receipts) {
    const response = await fetch(
      `${webserver.getOrigin()}${ownPath}?receipt_id=${receipt.id}`,
      { headers: { Cookie: `session_id=${session.token}` } },
    );
    expect(response.status).toBe(200);
    const { submissions } = await response.json();
    expect(submissions.map((item: { id: string }) => item.id)).toEqual(
      receipt.user_id === owner.id ? [receipt.id] : [],
    );
  }

  const own = cases
    .slice(0, 26)
    .reverse()
    .map((item) => item.project_url);
  const pending = cases.map((item) => item.project_url);
  expect(await get(ownPath, 1)).toEqual({ urls: own.slice(0, 25), next: 2 });
  expect(await get(ownPath, 2)).toEqual({
    urls: own.slice(25),
    next: undefined,
  });
  expect(await get(pendingPath, 1)).toEqual({
    urls: pending.slice(0, 25),
    next: 2,
  });
  expect(await get(pendingPath, 2)).toEqual({
    urls: pending.slice(25),
    next: undefined,
  });
});
