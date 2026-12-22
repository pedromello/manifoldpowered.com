import { ValidationError } from "infra/errors";
import type { Prisma } from "generated/prisma/client";

export const claimableGameWhere: Prisma.GameWhereInput = {
  status: "ONLY_DISPLAY",
  studio_id: null,
  nintendo_nsuid: null,
  playstation_product_id: null,
  OR: [
    { itch_catalog_only: false },
    {
      itch_catalog_only: true,
      itch_edition: "full",
      itch_project_url: { not: null },
    },
  ],
};

export const catalogOnlyFields = {
  itch_catalog_only: true,
  nintendo_nsuid: true,
  playstation_product_id: true,
} as const;

type SourceFields = {
  itch_catalog_only?: boolean;
  nintendo_nsuid?: string | null;
  playstation_product_id?: string | null;
};

export function canClaimGame(
  game: SourceFields & {
    status: string;
    studio_id: string | null;
    itch_edition?: string | null;
    itch_project_url?: string | null;
  },
) {
  return (
    game.status === "ONLY_DISPLAY" &&
    game.studio_id === null &&
    !game.nintendo_nsuid &&
    !game.playstation_product_id &&
    (!game.itch_catalog_only ||
      (game.itch_edition === "full" && !!game.itch_project_url))
  );
}

export function catalogOnlySource(game: SourceFields | null) {
  if (game?.itch_catalog_only) return "itch.io";
  if (game?.playstation_product_id) return "PlayStation";
  if (game?.nintendo_nsuid) return "Nintendo";
  return null;
}

export function ensureDistributable(game: SourceFields | null) {
  const source = catalogOnlySource(game);
  if (!source) return;
  const actions = {
    "itch.io": "Visit the game's project page on itch.io.",
    Nintendo: "Open Nintendo eShop to access this game.",
    PlayStation: "Open PlayStation Store to access this game.",
  };
  throw new ValidationError({
    message: `${source} games are catalog-only.`,
    action: actions[source],
  });
}
