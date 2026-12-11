import orchestrator from "tests/orchestrator";
import webserver from "infra/webserver";
import auditLog from "models/audit_log";
import { prisma } from "infra/database";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

async function patchBulkStatus(body: object, sessionToken?: string) {
  return fetch(`${webserver.getOrigin()}/api/v1/backoffice/games/bulk-status`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(sessionToken ? { Cookie: `session_id=${sessionToken}` } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/v1/backoffice/games/bulk-status", () => {
  describe("Anonymous user", () => {
    test("Should return 403 Forbidden", async () => {
      const response = await patchBulkStatus({
        slugs: ["some-game"],
        status: "ACTIVE",
      });
      expect(response.status).toBe(403);
    });
  });

  describe("Authenticated admin user", () => {
    test("a pending proposal ID cannot approve any member of a mixed batch", async () => {
      const admin = await orchestrator.createAdminUser();
      const token = (await orchestrator.createSession(admin.id)).token;
      const game = await orchestrator.createGame(admin.id);
      const proposal = await prisma.itchSubmission.create({
        data: { project_url: "https://fixture.itch.io/mixed-batch" },
      });
      const response = await patchBulkStatus(
        { slugs: [game.slug, proposal.id], status: "ACTIVE" },
        token,
      );
      expect(response.status).toBe(404);
      expect(
        await prisma.game.findUnique({ where: { id: game.id } }),
      ).toMatchObject({ status: "PRIVATE" });
      expect(
        await prisma.itchSubmission.findUnique({ where: { id: proposal.id } }),
      ).toMatchObject({ status: "PENDING", game_id: null });
      expect(
        await prisma.adminActionLog.count({ where: { target_id: game.id } }),
      ).toBe(0);
    });

    test("a catalog-only game rolls back the ordinary game and audit entry in the same batch", async () => {
      const admin = await orchestrator.createAdminUser();
      const token = (await orchestrator.createSession(admin.id)).token;
      const regular = await orchestrator.createGame(admin.id);
      const itch = await orchestrator.createGame(admin.id);
      await prisma.game.update({
        where: { id: itch.id },
        data: { status: "ONLY_DISPLAY", itch_catalog_only: true },
      });
      expect(
        (
          await patchBulkStatus(
            { slugs: [regular.slug, itch.slug], status: "ACTIVE" },
            token,
          )
        ).status,
      ).toBe(400);
      expect(
        await prisma.game.findUnique({ where: { id: regular.id } }),
      ).toMatchObject({ status: "PRIVATE" });
      expect(
        await prisma.adminActionLog.count({ where: { target_id: regular.id } }),
      ).toBe(0);
    });

    test("Approves multiple games in one request, each with its own audit log entry", async () => {
      const owner = await orchestrator.createUser();
      await orchestrator.activateUser(owner.id);
      const gameA = await orchestrator.createGame(owner.id, {
        title: "Bulk Game A",
      });
      const gameB = await orchestrator.createGame(owner.id, {
        title: "Bulk Game B",
      });

      const admin = await orchestrator.createAdminUser();
      const session = await orchestrator.createSession(admin.id);

      const response = await patchBulkStatus(
        { slugs: [gameA.slug, gameB.slug], status: "ACTIVE" },
        session.token,
      );
      expect(response.status).toBe(200);

      const responseBody = await response.json();
      expect(
        responseBody.games.every(
          (bulkGame: { status: string }) => bulkGame.status === "ACTIVE",
        ),
      ).toBe(true);

      const { logs: gameALogs } = await auditLog.findAllPaginated({
        target_type: "game",
        target_id: gameA.id,
      });
      const { logs: gameBLogs } = await auditLog.findAllPaginated({
        target_type: "game",
        target_id: gameB.id,
      });
      expect(gameALogs).toHaveLength(1);
      expect(gameBLogs).toHaveLength(1);
    });

    test("With an unknown slug in the batch returns 404 and updates nothing", async () => {
      const owner = await orchestrator.createUser();
      await orchestrator.activateUser(owner.id);
      const realGame = await orchestrator.createGame(owner.id, {
        title: "Real Bulk Game",
      });

      const admin = await orchestrator.createAdminUser();
      const session = await orchestrator.createSession(admin.id);

      const response = await patchBulkStatus(
        { slugs: [realGame.slug, "does-not-exist"], status: "ACTIVE" },
        session.token,
      );
      expect(response.status).toBe(404);

      const { logs } = await auditLog.findAllPaginated({
        target_type: "game",
        target_id: realGame.id,
      });
      expect(logs).toHaveLength(0);
    });
  });
});
