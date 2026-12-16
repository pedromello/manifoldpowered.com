import { GameArtwork } from "components/store/GameArtwork";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";

import { ItchDescription } from "components/store/ItchDescription";
import { MediaGallery } from "components/store/MediaGallery";
import { OutletRatingBadge } from "components/store/OutletRatingBadge";
import type { GameDetailApi, GameApi } from "components/store/types";
import type { StoreContext } from "components/storefront/types";
import { useI18n } from "lib/i18n";
import { reviewTextParts, youtubeEmbedsFromText } from "lib/youtube";

function OutletReviewContent({ body }: { body: string }) {
  const { t } = useI18n();
  const embeds = youtubeEmbedsFromText(body);

  return (
    <>
      <p className="mt-4 whitespace-pre-line text-base leading-7 text-white/80">
        {reviewTextParts(body).map((part, index) =>
          part.kind === "link" ? (
            <a
              key={`${part.value}-${index}`}
              href={part.value}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all font-bold text-sf-accent underline decoration-sf-accent/40 underline-offset-4 hover:decoration-sf-accent"
            >
              {part.value}
            </a>
          ) : (
            part.value
          ),
        )}
      </p>
      {embeds.map(({ id }) => (
        <div
          key={id}
          className="mt-5 aspect-video overflow-hidden rounded-xl border border-white/10 bg-black"
        >
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${id}`}
            title={t("YouTube video in Outlet review")}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            className="h-full w-full border-0"
          />
        </div>
      ))}
    </>
  );
}

/**
 * The gallery and the studio's own long-form copy.
 *
 * `rehypeRaw` means the markdown may contain HTML — that is deliberate, it is
 * how studios embed trailers — so the `.markdown-content` rules in
 * styles/global.css are what keep arbitrary markup inside the page's design.
 */
export function ItemDescription({
  game,
  store,
  outletReview,
}: {
  game: GameDetailApi;
  store?: StoreContext | null;
  outletReview?: GameApi["outlet_review"];
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-10 empty:hidden lg:col-span-8">
      <div className="space-y-4 lg:hidden">
        <GameArtwork
          src={game.media.banner}
          alt={game.title}
          className="aspect-video rounded-xl"
        />
        <p className="leading-7 text-white/75">{game.description}</p>
        <div className="flex flex-wrap gap-2">
          {game.tags?.slice(0, 5).map((tag) => (
            <span
              key={tag}
              className="rounded-md bg-white/5 px-3 py-1 text-xs text-white/75"
            >
              {tag}
            </span>
          ))}
        </div>
      </div>
      <MediaGallery
        videos={game.media.videos ?? []}
        images={game.media.screenshots ?? []}
        gameTitle={game.title}
      />

      {store && outletReview && (
        <section className="rounded-xl border border-sf-accent/35 bg-sf-accent/[0.08] p-5 sm:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.18em] text-sf-accent">
                {t("Outlet review")}
              </p>
              <p className="mt-1 text-sm font-bold text-white">{store.name}</p>
            </div>
            <OutletRatingBadge rating={outletReview.rating} />
          </div>
          {outletReview.headline && (
            <h2 className="mt-3 text-2xl font-black text-white">
              {outletReview.headline}
            </h2>
          )}
          {outletReview.body && (
            <OutletReviewContent body={outletReview.body} />
          )}
        </section>
      )}

      {game.itch_project_url && game.meta_tags?.itch_description?.length ? (
        <section className="rounded-xl border border-white/[0.08] bg-[#100c17] p-5 sm:p-8">
          <h2 className="mb-5 text-2xl font-black text-white">
            {t("About the game")}
          </h2>
          <ItchDescription blocks={game.meta_tags.itch_description} />
        </section>
      ) : null}
      {game.detailed_description && (
        <section className="markdown-content rounded-xl border border-white/[0.08] bg-[#100c17] p-5 sm:p-8">
          {store && outletReview && (
            <h2 className="mb-5 text-2xl font-black text-white">
              {t("About the game")}
            </h2>
          )}
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeRaw]}
          >
            {game.detailed_description}
          </ReactMarkdown>
        </section>
      )}
    </div>
  );
}
