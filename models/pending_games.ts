import { z } from "zod";
import { Prisma } from "generated/prisma/client";
import { prisma } from "infra/database";
import { pendingItchReviewsQuery } from "models/itch_submissions";

export const pendingGamesQuery = z.strictObject({
  q: z.string().trim().max(512).default(""),
  page: z.coerce.number().int().min(1).max(2147483647).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

interface QueueRow {
  kind: "game" | "itch";
  is_refresh: boolean;
  id: string;
  slug: string | null;
  project_url: string | null;
  title: string;
  developer_name: string | null;
  created_at: Date;
}

export async function listPendingGames(
  { page, limit, q }: z.infer<typeof pendingGamesQuery>,
  scopes: { games: boolean; itch: boolean },
) {
  const sources: Prisma.Sql[] = [];
  if (scopes.games) {
    sources.push(Prisma.sql`
      SELECT 'game' AS kind, false AS is_refresh, id, slug, NULL::text AS project_url, title, developer_name, created_at
      FROM games WHERE status = 'PRIVATE'
      ${q ? Prisma.sql`AND strpos(lower(concat_ws(' ', title, description, slug, developer_name)), lower(${q})) > 0` : Prisma.empty}
    `);
  }
  if (scopes.itch) {
    sources.push(Prisma.sql`
      SELECT 'itch' AS kind, is_refresh, id, NULL::text AS slug, project_url, title, metadata->>'studio' AS developer_name, created_at
      FROM (${pendingItchReviewsQuery}) AS proposals
      ${q ? Prisma.sql`WHERE strpos(lower(concat_ws(' ', title, project_url, metadata->>'studio')), lower(${q})) > 0` : Prisma.empty}
    `);
  }
  if (!sources.length)
    return { items: [], pagination: { page, limit, total: 0, pages: 0 } };

  const from = Prisma.sql`FROM (${Prisma.join(sources, " UNION ALL ")}) AS pending`;
  // Count and page must see the same queue even if a reviewer decides a case concurrently.
  const [[{ total }], rows] = await prisma.$transaction(
    [
      prisma.$queryRaw<
        { total: number }[]
      >`SELECT count(*)::int AS total ${from}`,
      prisma.$queryRaw<QueueRow[]>`SELECT * ${from}
        ORDER BY created_at, kind, id LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  return {
    items: rows.map(({ is_refresh, ...row }) => ({
      ...row,
      ...(is_refresh ? { is_refresh: true as const } : {}),
      created_at: row.created_at.toISOString(),
    })),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}
