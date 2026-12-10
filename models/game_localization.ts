import type { NextApiRequest } from "next";
import type { Game, GameLocalization } from "generated/prisma/client";
import { prisma } from "infra/database";
import { appLocaleFromQuery, type AppLocale } from "lib/locale";

function localeForRequest(req: NextApiRequest): AppLocale {
  return appLocaleFromQuery(req.query.locale as string | string[] | undefined);
}

async function forGames(gameIds: string[], locale: AppLocale) {
  if (gameIds.length === 0) {
    return new Map<string, GameLocalization>();
  }

  const rows = await prisma.gameLocalization.findMany({
    where: { game_id: { in: gameIds }, locale },
  });
  return new Map(rows.map((row) => [row.game_id, row]));
}

function apply<T extends Game>(game: T, localization?: GameLocalization): T {
  if (!localization) return game;
  return {
    ...game,
    title: localization.title,
    description: localization.description,
    detailed_description: localization.detailed_description,
  };
}

function portugueseFallback({
  title,
  description,
  detailed_description,
}: Pick<Game, "title" | "description" | "detailed_description">) {
  return {
    locale: "pt-BR",
    title,
    description,
    detailed_description,
    source: "FALLBACK" as const,
  };
}

const gameLocalization = {
  localeForRequest,
  forGames,
  apply,
  portugueseFallback,
};

export default gameLocalization;
