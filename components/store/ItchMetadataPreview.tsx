import { MediaGallery } from "components/store/MediaGallery";
import { ItchDescription } from "components/store/ItchDescription";
import { GameArtwork } from "components/store/GameArtwork";
import { useState } from "react";
import type { ItchMetadata } from "contracts/itch-submissions";
import { useI18n } from "lib/i18n";
import { isItchCoverUrl } from "lib/itch";

interface Props {
  metadata: ItchMetadata;
  coverUrl?: string | null;
  onCoverStatus?: (url: string, loaded: boolean) => void;
}

function ProjectCover({
  url,
  onCoverStatus,
}: {
  url: string;
  onCoverStatus?: Props["onCoverStatus"];
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  return (
    <>
      <GameArtwork
        src={url}
        alt={t("Project cover from itch.io")}
        background="neutral"
        loading="eager"
        className="aspect-[16/9] w-full"
        onArtworkStatus={(src, loaded) => {
          setStatus(loaded ? "ready" : "failed");
          onCoverStatus?.(src, loaded);
        }}
      />
      {status !== "ready" && (
        <p role="status" className="px-4 pt-3 text-sm text-white/75">
          {status === "failed"
            ? t("The cover image could not be loaded.")
            : t("Loading cover image…")}
        </p>
      )}
    </>
  );
}

export function ItchMetadataPreview({
  metadata,
  coverUrl = metadata.cover_url,
  onCoverStatus,
}: Props) {
  const { t } = useI18n();
  const { title, summary, studio, platforms } = metadata;
  const browserPlay = platforms.includes("HTML5");
  const downloads: readonly string[] = metadata.download_platforms ?? [];
  const declaredPlatforms = platforms.filter(
    (platform) => platform !== "HTML5" && !downloads.includes(platform),
  );
  const hasCover = coverUrl && isItchCoverUrl(coverUrl);
  const missing = [
    !title && t("Title"),
    !summary && t("Summary"),
    !studio && t("Studio"),
    !platforms.length && !downloads.length && t("Platforms"),
    !hasCover && t("Cover"),
  ].filter(Boolean);

  return (
    <div className="overflow-hidden rounded-xl border border-white/15 bg-black/15">
      {hasCover && (
        <ProjectCover
          key={coverUrl}
          url={coverUrl!}
          onCoverStatus={onCoverStatus}
        />
      )}
      {coverUrl && !hasCover && (
        <p role="alert" className="px-4 pt-3 text-sm text-rose-300">
          {t("Use an itch.io image CDN cover URL.")}
        </p>
      )}
      <div className="space-y-3 p-4">
        {title && <h3 className="break-words text-xl font-bold">{title}</h3>}
        {studio && (
          <p className="text-sm text-white/75">
            {t("By {creator}", { creator: studio })}
          </p>
        )}
        {summary && (
          <p className="whitespace-pre-line break-words text-sm leading-relaxed">
            {summary}
          </p>
        )}
        {browserPlay && (
          <p className="text-sm">{t("Playable in the browser (HTML5)")}</p>
        )}
        {downloads.length > 0 && (
          <p className="text-sm">
            <strong>{t("Download platforms")}</strong> · {downloads.join(", ")}
          </p>
        )}
        {declaredPlatforms.length > 0 && (
          <p className="text-sm">
            <strong>{t("Platforms listed on itch.io")}</strong> ·{" "}
            {declaredPlatforms.join(", ")}
          </p>
        )}
        {metadata.gallery && (
          <MediaGallery
            images={metadata.gallery.screenshots}
            videos={metadata.gallery.videos}
            gameTitle={title ?? t("Game")}
          />
        )}
        <ItchDescription blocks={metadata.rich_description} />
        {missing.length > 0 && (
          <p className="text-sm text-white/65">
            {t("Missing from the source: {fields}.", {
              fields: missing.join(", "),
            })}
          </p>
        )}
        {metadata.classification !== "game" && (
          <p className="text-sm text-amber-200">
            {metadata.classification === "other"
              ? t("The source classifies this as a non-game project.")
              : t("The source has not confirmed a game classification.")}
          </p>
        )}
      </div>
    </div>
  );
}
