import Link from "next/link";
import { DiscountBadge } from "components/store/DiscountBadge";
import { GameArtwork } from "components/store/GameArtwork";
import { OutletRatingBadge } from "components/store/OutletRatingBadge";
import { discountBadgeColor } from "components/store/constants";
import {
  catalogDiscountLabel,
  formatCatalogBasePrice,
  formatCatalogPrice,
  isCatalogFree,
} from "lib/price";
import { itemHref as buildItemHref } from "lib/store-context";
import type { GameApi } from "components/store/types";
import { useI18n } from "lib/i18n";

// Re-exported for the importers that still reach for the type through this
// module. New code should import it from `components/store/types`.
export type { GameApi };

export function GameListItem({
  game,
  storeSlug,
  searchQuery,
}: {
  game: GameApi;
  storeSlug?: string;
  searchQuery?: string;
}) {
  const { t } = useI18n();
  const free = isCatalogFree(game);
  const discountLabel = catalogDiscountLabel(game);
  const isDiscounted = !free && formatCatalogBasePrice(game) !== null;
  const itemHref = buildItemHref(game.slug, storeSlug);

  return (
    <Link
      href={
        searchQuery === undefined
          ? itemHref
          : itemHref + "?fromSearch=" + encodeURIComponent(searchQuery)
      }
      data-storefront="game-link"
      className="group block rounded-3xl border border-white/10 bg-white/5 p-0 md:p-4 shadow-sm backdrop-blur transition-all duration-300 hover:shadow-[0_0_30px_rgba(165,180,252,0.1)] hover:border-white/20 motion-safe:hover:-translate-y-1 relative overflow-hidden"
    >
      <div className="flex items-stretch gap-2 md:gap-6">
        <GameArtwork
          src={game.media?.banner}
          className="w-32 sm:w-40 md:w-64 aspect-[920/430] rounded-l-3xl md:rounded-2xl overflow-hidden shrink-0 border border-white/5"
        />

        <div className="flex-1 flex md:flex-row md:items-center justify-between md:gap-4 py-2 md:py-4 px-2 md:px-6 min-w-0">
          <div className="gap-1 flex flex-col justify-between min-w-0">
            <div className="min-w-0">
              <h3 className="text-sm md:text-3xl font-black mb-1 text-white group-hover:text-indigo-200 transition-colors truncate">
                {game.title}
              </h3>
              {storeSlug && (
                <OutletRatingBadge rating={game.outlet_review?.rating} />
              )}
            </div>
            <div className="[overflow-wrap:anywhere] text-xs md:text-base text-white/70">
              {(game.tags || [])
                .slice(0, 3)
                .map((tag) => t(tag))
                .join(" \u00b7 ")}
            </div>
          </div>

          <div className="flex items-end gap-1 w-fit">
            <div className="flex w-full h-full">
              <div className="flex items-center">
                {isDiscounted && discountLabel && (
                  <DiscountBadge label={discountLabel} size="small" />
                )}
              </div>
            </div>
            <div className="flex flex-col h-full justify-center pr-2">
              {isDiscounted && (
                <span className="text-sm md:text-xl font-bold text-white/30 line-through">
                  {formatCatalogBasePrice(game)}
                </span>
              )}
              <div
                className={`text-lg md:text-3xl font-black uppercase ${isDiscounted ? "" : "text-white"}`}
                style={
                  isDiscounted
                    ? {
                        color: discountBadgeColor,
                        borderColor: discountBadgeColor,
                      }
                    : {}
                }
              >
                {free ? t("Free") : t(formatCatalogPrice(game))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Link>
  );
}
