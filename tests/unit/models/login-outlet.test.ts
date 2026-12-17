import type { NextApiRequest } from "next";
import { prisma } from "infra/database";
import { loginOutlet } from "models/login_outlet";

jest.mock("infra/database", () => ({
  prisma: {
    store: { findMany: jest.fn() },
    storeRevision: { findMany: jest.fn() },
    game: { findMany: jest.fn() },
    gameLocalization: { findMany: jest.fn() },
  },
}));
jest.mock("models/storefront_pricing", () => ({
  __esModule: true,
  default: {
    idConstraintForRequest: async () => ({ gameIds: null, locale: "pt-BR" }),
  },
}));
jest.mock("models/store_revision", () => ({
  parseStoreRevision: (row: { broken?: boolean }) => {
    if (row.broken) throw Error("invalid");
    return row;
  },
}));
const req = {} as NextApiRequest;
const stores = ["a", "b", "c", "d", "e", "f"].map((slug) => ({
  slug,
  id: slug,
  published_revision_id: "rev-" + slug,
}));
const revisions = stores.map((s) => ({
  id: s.published_revision_id,
  store_id: s.id,
  name: "Published " + s.slug,
  presentation: { cover_image_url: null },
  logo_url: null,
  catalog: {
    catalog_mode: "ALL",
    game_overrides: [{ game_id: "hidden", visibility: "HIDE" }],
    tag_filters: [],
  },
  featured_games: [
    { game_id: "second", position: 2 },
    { game_id: "hidden", position: 3 },
    { game_id: "first", position: 1 },
  ],
}));
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(prisma.store.findMany).mockResolvedValue(stores as never);
  jest
    .mocked(prisma.storeRevision.findMany)
    .mockResolvedValue(revisions as never);
  jest
    .mocked(prisma.game.findMany)
    .mockResolvedValue(
      ["second", "hidden", "first"].map((id) => ({
        id,
        tags: [],
        title: id,
        media: { banner: "https://example.org/" + id },
      })) as never,
    );
  jest.mocked(prisma.gameLocalization.findMany).mockResolvedValue([]);
});
test("rotates past the last published outlet and keeps only ordered, visible picks", async () => {
  const result = await loginOutlet(req, "f");
  expect(result).toEqual({
    slug: "a",
    name: "Published a",
    logo: null,
    cover: "https://example.org/first",
    games: [
      { title: "first", banner: "https://example.org/first" },
      { title: "second", banner: "https://example.org/second" },
    ],
  });
  expect(prisma.store.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { status: "PUBLISHED", published_revision_id: { not: null } },
    }),
  );
  expect(prisma.game.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        status: { in: ["ACTIVE", "ONLY_DISPLAY"] },
      }),
    }),
  );
});
test("skips missing, mismatched, empty and invalid revisions across batches", async () => {
  jest
    .mocked(prisma.storeRevision.findMany)
    .mockResolvedValue([
      revisions[0],
      { ...revisions[2], store_id: "other" },
      { ...revisions[3], featured_games: [] },
      { ...revisions[4], broken: true },
      revisions[5],
    ] as never);
  expect((await loginOutlet(req, "a"))?.slug).toBe("f");
  expect(prisma.storeRevision.findMany).toHaveBeenCalledTimes(2);
});
test("returns no artwork when no eligible game has a secure image", async () => {
  jest
    .mocked(prisma.game.findMany)
    .mockResolvedValue([
      { id: "first", tags: [], media: { banner: "http://example.org/banner" } },
    ] as never);
  expect(await loginOutlet(req, "c")).toBeNull();
});
test("handles an empty catalog without querying games", async () => {
  jest.mocked(prisma.store.findMany).mockResolvedValue([]);
  expect(await loginOutlet(req)).toBeNull();
  expect(prisma.game.findMany).not.toHaveBeenCalled();
});
