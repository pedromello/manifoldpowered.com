import { z } from "zod";

const pendingItem = z.object({
  id: z.uuid(),
  title: z.string(),
  developer_name: z.string().nullable(),
  created_at: z.iso.datetime(),
});

export const pendingCatalogGameSchema = pendingItem.extend({
  kind: z.literal("game"),
  slug: z.string(),
});

export const pendingItchGameSchema = pendingItem.extend({
  kind: z.literal("itch"),
  is_refresh: z.literal(true).optional(),
  project_url: z.string(),
});

export type PendingGameItem =
  | z.infer<typeof pendingCatalogGameSchema>
  | z.infer<typeof pendingItchGameSchema>;

export interface PendingGamesResponse {
  items: PendingGameItem[];
  pagination: { page: number; limit: number; total: number; pages: number };
}
