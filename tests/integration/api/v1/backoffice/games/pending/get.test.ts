import { prisma } from "infra/database";
import webserver from "infra/webserver";
import orchestrator from "tests/orchestrator";
import type { PendingGamesResponse } from "contracts/pending-games";

const pending = "/api/v1/backoffice/games/pending";
const detail = "/api/v1/backoffice/itch-submissions/";
let gameId: string;
let proposalId: string;
let gameReviewer: string;
let itchReviewer: string;
let admin: string;

async function reviewer(feature: string) {
  const user = await orchestrator.createUser();
  await orchestrator.activateUser(user.id);
  await orchestrator.addFeaturesToUser(user.id, [feature]);
  return (await orchestrator.createSession(user.id)).token;
}

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
  const owner = await orchestrator.createAdminUser();
  admin = (await orchestrator.createSession(owner.id)).token;
  gameReviewer = await reviewer("read:game:any");
  itchReviewer = await reviewer("review:itch_submission:any");
  const game = await orchestrator.createGame(owner.id, {
    title: "Queue airplane",
  });
  gameId = game.id;
  const older = await prisma.itchSubmission.create({
    data: {
      project_url: "https://fixture.itch.io/queue-paper",
      created_at: new Date("2020-01-01"),
    },
  });
  proposalId = older.id;
  await prisma.itchSubmissionReceipt.create({
    data: {
      submission_id: older.id,
      user_id: owner.id,
      suggested_title: "Queue paper",
    },
  });
  const excluded = await orchestrator.createGame(owner.id, {
    title: "Queue public",
  });
  await prisma.game.update({
    where: { id: excluded.id },
    data: { status: "ACTIVE" },
  });
});

const get = (path: string, token?: string) =>
  fetch(webserver.getOrigin() + path, {
    headers: token ? { Cookie: `session_id=${token}` } : {},
  });

async function queue(
  token: string,
  query: string,
): Promise<PendingGamesResponse> {
  const response = await get(pending + "?" + query, token);
  expect(response.status).toBe(200);
  return response.json();
}

describe("GET /api/v1/backoffice/games/pending", () => {
  test("sorts and paginates a search across both sources with one total", async () => {
    const { items, pagination } = await queue(admin, "q=QUEUE&limit=1");
    expect(pagination).toEqual({ page: 1, limit: 1, total: 2, pages: 2 });
    expect(items).toEqual([
      {
        kind: "itch",
        id: proposalId,
        title: "Queue paper",
        developer_name: null,
        project_url: "https://fixture.itch.io/queue-paper",
        created_at: "2020-01-01T00:00:00.000Z",
      },
    ]);
    const second = await queue(admin, "q=QUEUE&limit=1&page=2");
    expect(second.items).toEqual([
      expect.objectContaining({ kind: "game", id: gameId }),
    ]);
    expect(await queue(admin, "q=QUEUE&limit=1&page=3")).toEqual({
      items: [],
      pagination: { page: 3, limit: 1, total: 2, pages: 2 },
    });
  });

  test("only includes visible sources in searches, counts and detail access", async () => {
    expect((await get(pending)).status).toBe(403);
    for (const [token, visible, hiddenTerm] of [
      [gameReviewer, gameId, "queue-paper"],
      [itchReviewer, proposalId, "airplane"],
    ]) {
      const page = await queue(token, "q=queue");
      expect(page.items.map(({ id }) => id)).toEqual([visible]);
      expect(page.pagination.total).toBe(1);
      expect(await queue(token, "q=" + hiddenTerm)).toEqual({
        items: [],
        pagination: { page: 1, limit: 20, total: 0, pages: 0 },
      });
    }
    expect((await get(detail + proposalId, gameReviewer)).status).toBe(403);
    const response = await get(detail + proposalId, itchReviewer);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: proposalId,
      title: "Queue paper",
    });
    expect((await get(detail + gameId, itchReviewer)).status).toBe(404);
  });
});
