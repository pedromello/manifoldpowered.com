import type { ItchDescription, ItchMetadata } from "contracts/itch-submissions";
import { createHash } from "node:crypto";
import { Prisma } from "generated/prisma/client";
import { ConflictError, ValidationError } from "infra/errors";
import gameLocalization from "models/game_localization";

export interface ReviewedItchMetadata {
  title: string;
  description: string;
  cover_url: string;
  edition: "demo" | "full";
  creator?: string | null;
  platforms?: string[];
  gallery?: ItchMetadata["gallery"];
  rich_description?: ItchDescription;
}

export async function lockItchRefreshTarget(
  tx: Prisma.TransactionClient,
  id: string,
  url: string,
) {
  const [target] = await tx.$queryRaw<
    { id: string; media: Prisma.JsonObject; meta_tags: Prisma.JsonObject }[]
  >`
    SELECT id, media, meta_tags FROM games WHERE id=${id} AND itch_project_url=${url}
      AND itch_catalog_only AND status IN ('ONLY_DISPLAY','ACTIVE') AND studio_id IS NULL FOR UPDATE`;
  if (!target)
    throw new ConflictError({
      message:
        "This catalog entry cannot be updated from this itch.io project.",
      action: "Reload the game and check its official link.",
    });
  return target;
}

export async function publishItchMetadata(
  tx: Prisma.TransactionClient,
  projectUrl: string,
  metadata: ReviewedItchMetadata,
  refreshGameId?: string | null,
): Promise<{ id: string; slug: string }> {
  if (
    !metadata.title.trim() ||
    !metadata.description.trim() ||
    !metadata.cover_url.trim()
  )
    throw new ValidationError({
      message: "The reviewed catalog metadata is incomplete.",
      action:
        "Supply a title, description, and authorized cover before approving.",
    });

  try {
    const projectSlug = new URL(projectUrl).pathname
      .slice(1, 175)
      .toLowerCase();
    const sourceId = createHash("sha256")
      .update(projectUrl)
      .digest("hex")
      .slice(0, 16);
    const copy = {
      title: metadata.title,
      description: metadata.description,
      detailed_description: "",
    };
    if (refreshGameId) {
      const target = await lockItchRefreshTarget(tx, refreshGameId, projectUrl);
      const text = { title: copy.title, description: copy.description };
      await tx.gameLocalization.updateMany({
        where: { game_id: target.id, locale: "pt-BR", source: "FALLBACK" },
        data: text,
      });
      return await tx.game.update({
        where: { id: target.id },
        data: {
          ...text,
          itch_edition: metadata.edition,
          ...(metadata.creator ? { developer_name: metadata.creator } : {}),
          meta_tags: {
            ...target.meta_tags,
            ...(metadata.platforms?.length
              ? { platforms: metadata.platforms }
              : {}),
            ...(metadata.rich_description?.length
              ? { itch_description: metadata.rich_description }
              : {}),
          },
          media: {
            ...target.media,
            banner: metadata.cover_url,
            ...(metadata.gallery?.screenshots.length
              ? { screenshots: metadata.gallery.screenshots }
              : {}),
            ...(metadata.gallery?.videos.length
              ? { videos: metadata.gallery.videos }
              : {}),
          },
        },
        select: { id: true, slug: true },
      });
    }
    return await tx.game.create({
      data: {
        itch_project_url: projectUrl,
        itch_edition: metadata.edition,
        itch_catalog_only: true,
        ...copy,
        localizations: { create: gameLocalization.portugueseFallback(copy) },
        slug: `${projectSlug}-itch-${sourceId}`,
        developer_name: metadata.creator ?? "",
        meta_tags: {
          ...(metadata.platforms?.length
            ? { platforms: metadata.platforms }
            : {}),
          ...(metadata.rich_description?.length
            ? { itch_description: metadata.rich_description }
            : {}),
        },
        media: {
          banner: metadata.cover_url,
          screenshots: metadata.gallery?.screenshots ?? [],
          videos: metadata.gallery?.videos ?? [],
        },
        status: "ONLY_DISPLAY",
        price: 0,
      },
      select: { id: true, slug: true },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ConflictError({
        message:
          "The reviewed project conflicts with an existing catalog entry.",
        action: "Check whether this project is already in the catalog.",
      });
    throw error;
  }
}
