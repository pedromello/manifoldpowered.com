import { prisma } from "infra/database";
import game from "models/game";
import gameFile from "models/game_file";
import gameRelease from "models/game_release";
import library from "models/library";
import {
  createClaimDirect,
  createUnclaimedGame,
} from "tests/integration/_helpers/game_ownership_claim";
import orchestrator from "tests/orchestrator";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

test("an itch.io catalog entry stays informational when hidden and restored", async () => {
  const user = await orchestrator.createUser();
  const studio = await orchestrator.createStudio(user.id);
  const entry = await createUnclaimedGame("Catalog demo");
  await prisma.game.update({
    where: { id: entry.id },
    data: {
      itch_catalog_only: true,
      itch_project_url: "https://okendi.itch.io/cecilia",
      itch_edition: "demo",
    },
  });

  await game.setStatus(entry.id, "PRIVATE");
  expect(await game.findOnePublicBySlug(entry.slug)).toBeNull();
  await expect(game.makePublic(entry.id)).rejects.toThrow("catalog-only");
  await game.setStatus(entry.id, "ONLY_DISPLAY");
  expect(await game.findOnePublicBySlug(entry.slug)).toMatchObject({
    itch_edition: "demo",
    studio_id: null,
  });

  await expect(library.acquireGame(user.id, entry.slug)).rejects.toThrow(
    "not available for purchase",
  );
  await expect(library.add(user.id, entry.id)).rejects.toThrow("catalog-only");
  expect(await library.hasItem(user.id, entry.id)).toBe(false);
  await expect(
    createClaimDirect({
      userId: user.id,
      studioId: studio.id,
      studioName: studio.name,
      gameId: entry.id,
      gameTitle: entry.title,
    }),
  ).rejects.toThrow(
    "Only unclaimed catalog games can receive ownership claims.",
  );
  await expect(
    gameRelease.createDraft({
      game_id: entry.id,
      version: "1.0",
    }),
  ).rejects.toThrow("catalog-only");
  await expect(
    gameFile.create({
      game_id: entry.id,
      display_name: "fixture",
      platform: "WINDOWS",
      file_url: "fixture",
      size_bytes: 1,
      version: "1.0",
    }),
  ).rejects.toThrow("catalog-only");
});

test("linking an itch.io edition retains an existing game's ownership claim eligibility", async () => {
  const user = await orchestrator.createUser();
  const studio = await orchestrator.createStudio(user.id);
  const entry = await createUnclaimedGame("Existing Steam catalog entry");
  await prisma.game.update({
    where: { id: entry.id },
    data: {
      steam_app_id: "3638080",
      itch_project_url: "https://devtitan.itch.io/outcity",
      itch_edition: "demo",
    },
  });
  await expect(
    createClaimDirect({
      userId: user.id,
      studioId: studio.id,
      studioName: studio.name,
      gameId: entry.id,
      gameTitle: entry.title,
    }),
  ).resolves.toMatchObject({ status: "PENDING" });
});
