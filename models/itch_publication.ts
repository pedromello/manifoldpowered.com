import { createHash } from "node:crypto";
import { Prisma, type Game } from "generated/prisma/client";
import { ConflictError, NotFoundError, ValidationError } from "infra/errors";
import gameLocalization from "models/game_localization";

export interface ReviewedItchMetadata {
  title: string;
  description: string;
  cover_url: string;
  edition: "demo" | "full";
  creator?: string | null;
  platforms?: string[];
}

type LinkTarget = Pick<
  Game,
  | "id"
  | "studio_id"
  | "title"
  | "description"
  | "developer_name"
  | "media"
  | "meta_tags"
  | "itch_project_url"
  | "itch_edition"
>;

async function linkReviewedGame(
  tx: Prisma.TransactionClient,
  projectUrl: string,
  metadata: ReviewedItchMetadata,
  slug: string,
) {
  const [target] = await tx.$queryRaw<LinkTarget[]>`
    SELECT id, studio_id, title, description, developer_name, media, meta_tags,
           itch_project_url, itch_edition
    FROM games WHERE slug = ${slug} AND status IN ('ACTIVE', 'ONLY_DISPLAY')
    FOR UPDATE`;
  if (!target)
    throw new NotFoundError({
      message: "The selected catalog game was not found.",
      action: "Choose a visible catalog game or leave the field empty.",
    });
  if (
    (target.itch_project_url && target.itch_project_url !== projectUrl) ||
    (target.itch_edition && target.itch_edition !== metadata.edition)
  )
    throw new ConflictError({
      message: "This catalog game already has a different itch.io edition.",
      action: "Review the edition and choose its correct catalog entry.",
    });

  const media = target.media ?? {};
  if (
    typeof media !== "object" ||
    Array.isArray(media) ||
    (media.banner != null && typeof media.banner !== "string")
  )
    throw new ConflictError({
      message: "This game's media cannot be updated safely.",
      action: "Check the existing catalog media before linking the project.",
    });
  const hasCover = typeof media.banner === "string" && media.banner.trim();
  const tags = target.meta_tags ?? {};
  const missingPlatforms =
    typeof tags === "object" &&
    !Array.isArray(tags) &&
    (tags.platforms == null ||
      (Array.isArray(tags.platforms) && tags.platforms.length === 0));
  const game = await tx.game.update({
    where: { id: target.id },
    data: {
      itch_project_url: projectUrl,
      itch_edition: metadata.edition,
      title: target.title.trim() ? undefined : metadata.title,
      description: target.description.trim() ? undefined : metadata.description,
      developer_name:
        target.studio_id || target.developer_name.trim()
          ? undefined
          : (metadata.creator ?? undefined),
      meta_tags:
        missingPlatforms && metadata.platforms?.length
          ? { ...tags, platforms: metadata.platforms }
          : undefined,
      media: hasCover ? undefined : { ...media, banner: metadata.cover_url },
    },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      detailed_description: true,
    },
  });

  // Preserve translations and any previously written fallback text, including edits
  // made while this review was open. Older games may have no fallback row.
  const fallback = gameLocalization.portugueseFallback(game);
  await tx.$executeRaw`
    INSERT INTO game_localizations AS existing
      (id, game_id, locale, title, description, detailed_description, source, updated_at)
    VALUES
      (gen_random_uuid()::text, ${game.id}, ${fallback.locale}, ${fallback.title},
       ${fallback.description}, ${fallback.detailed_description}, 'FALLBACK', NOW())
    ON CONFLICT (game_id, locale) DO UPDATE SET
      title = CASE WHEN btrim(existing.title) = '' THEN EXCLUDED.title ELSE existing.title END,
      description = CASE WHEN btrim(existing.description) = '' THEN EXCLUDED.description ELSE existing.description END,
      updated_at = NOW()
    WHERE existing.source = 'FALLBACK'
      AND (btrim(existing.title) = '' OR btrim(existing.description) = '')`;
  return { id: game.id, slug: game.slug };
}

export async function publishItchMetadata(
  tx: Prisma.TransactionClient,
  projectUrl: string,
  metadata: ReviewedItchMetadata,
  targetSlug?: string,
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
    if (targetSlug)
      return await linkReviewedGame(tx, projectUrl, metadata, targetSlug);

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
    return await tx.game.create({
      data: {
        itch_project_url: projectUrl,
        itch_edition: metadata.edition,
        itch_catalog_only: true,
        ...copy,
        localizations: { create: gameLocalization.portugueseFallback(copy) },
        slug: `${projectSlug}-itch-${sourceId}`,
        developer_name: metadata.creator ?? "",
        meta_tags: metadata.platforms?.length
          ? { platforms: metadata.platforms }
          : undefined,
        media: { banner: metadata.cover_url, screenshots: [], videos: [] },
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
        action:
          "Check the source and select the matching catalog game explicitly.",
      });
    throw error;
  }
}
