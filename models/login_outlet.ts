import type { NextApiRequest } from "next";
import { prisma } from "infra/database";
import { httpsUrlSchema } from "contracts/creator-requests";
import {
  catalogMatchTags,
  gameMatchesCatalogSnapshot,
} from "models/store_catalog";
import { parseStoreRevision } from "models/store_revision";
import storefrontPricing from "models/storefront_pricing";

export type LoginOutlet = {
  slug: string;
  name: string;
  cover: string;
  logo: string | null;
  games: { title: string; banner: string }[];
};

function imageUrl(value: unknown) {
  const parsed = httpsUrlSchema.safeParse(value);
  if (!parsed.success) return null;
  const url = new URL(parsed.data);
  return url.username || url.password ? null : parsed.data;
}

function gallery(media: unknown) {
  const data = media as {
    banner?: unknown;
    icon?: unknown;
    screenshots?: unknown;
  } | null;
  const scene = Array.isArray(data?.screenshots)
    ? data.screenshots.map(imageUrl).find(Boolean)
    : null;
  return {
    scene,
    banner: imageUrl(data?.banner) ?? imageUrl(data?.icon) ?? scene,
  };
}

// Start anywhere on a first visit. A stable order gives every published Outlet a turn.
export async function loginOutlet(
  req: NextApiRequest,
  after?: string,
): Promise<LoginOutlet | null> {
  const stores = await prisma.store.findMany({
    where: { status: "PUBLISHED", published_revision_id: { not: null } },
    select: { id: true, slug: true, published_revision_id: true },
    orderBy: { slug: "asc" },
  });
  if (!stores.length) return null;
  const previous = stores.findIndex((s) => s.slug === after);
  const start =
    previous < 0 ? Math.floor(Math.random() * stores.length) : previous + 1;
  const candidates = [...stores.slice(start), ...stores.slice(0, start)];
  const { gameIds, locale } =
    await storefrontPricing.idConstraintForRequest(req);
  // Fetch snapshots and their game artwork in small batches, even for a large catalogue.
  const batchSize = 4;
  for (let offset = 0; offset < candidates.length; offset += batchSize) {
    const batch = candidates.slice(offset, offset + batchSize);
    const rows = await prisma.storeRevision.findMany({
      where: { id: { in: batch.map((s) => s.published_revision_id!) } },
    });
    const outlets = batch.flatMap((store) => {
      const row = rows.find(
        (r) => r.id === store.published_revision_id && r.store_id === store.id,
      );
      if (!row) return [];
      try {
        const revision = parseStoreRevision(row, store.slug);
        return revision.featured_games.length
          ? [{ slug: store.slug, ...revision }]
          : [];
      } catch {
        return [];
      }
    });
    if (!outlets.length) continue;
    const ids = outlets.flatMap((o) => o.featured_games.map((g) => g.game_id));
    const [tags, games] = await Promise.all([
      catalogMatchTags(outlets.map((o) => o.catalog)),
      prisma.game.findMany({
        where: {
          id: { in: ids },
          status: { in: ["ACTIVE", "ONLY_DISPLAY"] },
          ...(gameIds
            ? {
                OR: [
                  { status: "ONLY_DISPLAY" as const },
                  { id: { in: gameIds } },
                ],
              }
            : {}),
        },
        select: { id: true, title: true, tags: true, media: true },
      }),
    ]);
    for (const outlet of outlets) {
      const picks = outlet.featured_games
        .sort((a, b) => a.position - b.position)
        .flatMap((pick) => {
          const game = games.find((g) => g.id === pick.game_id);
          if (!game || !gameMatchesCatalogSnapshot(game, outlet.catalog, tags))
            return [];
          const { banner, scene } = gallery(game.media);
          return banner ? [{ ...game, banner, scene }] : [];
        })
        .slice(0, 3);
      if (!picks.length) continue;
      const translations = await prisma.gameLocalization.findMany({
        where: { game_id: { in: picks.map((p) => p.id) }, locale },
        select: { game_id: true, title: true },
      });
      return {
        slug: outlet.slug,
        name: outlet.name,
        logo: imageUrl(outlet.logo_url),
        cover:
          imageUrl(outlet.presentation.cover_image_url) ??
          picks[0].scene ??
          picks[0].banner,
        games: picks.map(({ id, title, banner }) => ({
          title: translations.find((t) => t.game_id === id)?.title ?? title,
          banner,
        })),
      };
    }
  }
  return null;
}
