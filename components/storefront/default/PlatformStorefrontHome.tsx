import Form from "next/form";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Search,
} from "lucide-react";

import { DiscoverOutlets } from "components/store/DiscoverOutlets";
import { OutletAffiliateLinks } from "components/store/OutletAffiliateLinks";
import { SelectionCarousel } from "components/storefront/default/SelectionCarousel";
import { DiscountBadge } from "components/store/DiscountBadge";
import { GameArtwork } from "components/store/GameArtwork";
import { OutletRatingBadge } from "components/store/OutletRatingBadge";
import { OutletRatingFilter } from "components/storefront/OutletRatingFilter";
import { EMPTY_OUTLET_RATING_FILTER } from "lib/outlet-rating-filter";
import { Pagination } from "components/Pagination";
import type { GameApi } from "components/store/types";
import type { DefaultStorefrontProps } from "components/storefront/types";
import {
  catalogDiscountLabel,
  formatCatalogBasePrice,
  formatCatalogPrice,
  isCatalogFree,
} from "lib/price";
import { useI18n } from "lib/i18n";

function Price({ game, large = false }: { game: GameApi; large?: boolean }) {
  const basePrice = formatCatalogBasePrice(game);
  const { t } = useI18n();

  return (
    <div className="flex items-baseline gap-2">
      {basePrice && (
        <span className="text-xs font-semibold text-white/35 line-through">
          {basePrice}
        </span>
      )}
      <span
        className={`${large ? "text-xl" : "text-sm"} font-black text-white`}
      >
        {isCatalogFree(game) ? t("Free") : t(formatCatalogPrice(game))}
      </span>
    </div>
  );
}

function commercialLabel(game: GameApi, t: (message: string) => string) {
  if (isCatalogFree(game)) {
    return game.purchase_mode === "PLATFORM" ? t("Free Demo") : t("Free");
  }
  const discountLabel = catalogDiscountLabel(game);
  if (discountLabel && formatCatalogBasePrice(game)) {
    return discountLabel;
  }
  return t(formatCatalogPrice(game));
}

function HeroSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid min-h-[340px] motion-safe:animate-pulse overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.035] md:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.75fr)]"
    >
      <div className="min-h-[240px] bg-white/[0.04]" />
      <div className="space-y-5 p-7">
        <div className="h-3 w-24 rounded bg-white/10" />
        <div className="h-10 w-4/5 rounded bg-white/10" />
        <div className="h-16 rounded bg-white/[0.06]" />
        <div className="h-11 rounded-lg bg-white/10" />
      </div>
    </div>
  );
}

function Spotlight({
  game,
  itemHref,
  storeName,
}: {
  game: GameApi;
  itemHref: string;
  storeName?: string;
}) {
  const { t } = useI18n();
  return (
    <article className="grid overflow-hidden rounded-xl border border-white/[0.1] bg-[#14101c] md:min-h-[360px] md:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.75fr)]">
      <Link
        href={itemHref}
        data-storefront="game-link"
        className="group relative min-h-[240px] overflow-hidden bg-[#21182f] md:min-h-full"
      >
        <GameArtwork
          src={game.media?.banner}
          alt={t("{title} banner", { title: game.title })}
          loading="eager"
          fill
        />
      </Link>

      <div className="flex flex-col justify-center p-6 sm:p-8">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-violet-300">
          {storeName
            ? t("Featured in {name}", { name: storeName })
            : t("Now on Manifold")}
        </p>
        <h2 className="mt-3 text-3xl font-black leading-tight tracking-[-0.025em] text-white sm:text-4xl">
          {game.title}
        </h2>
        {storeName && (
          <div className="mt-3">
            <OutletRatingBadge rating={game.outlet_review?.rating} />
          </div>
        )}
        <p className="mt-2 text-sm font-semibold text-white/45">
          {t("by {name}", { name: game.developer_name })}
        </p>
        {(game.recommendation_reason || game.description) && (
          <p className="mt-5 line-clamp-3 text-sm leading-6 text-white/60">
            {game.recommendation_reason || game.description}
          </p>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          {(game.tags || []).slice(0, 3).map((tag) => (
            <span
              key={tag}
              className="rounded-md border border-white/[0.09] px-2 py-1 text-[11px] font-semibold text-white/50"
            >
              {tag}
            </span>
          ))}
        </div>

        <div className="mt-7 flex items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
          <Price game={game} large />
          <Link
            href={itemHref}
            data-storefront="game-link"
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-gradient-to-r from-fuchsia-600 to-violet-600 px-5 text-sm font-bold text-white hover:from-fuchsia-500 hover:to-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-400 focus:ring-offset-2 focus:ring-offset-[#14101c]"
          >
            {t("View game")}
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </article>
  );
}

function SpotlightCarousel({
  games,
  itemHref,
  storeName,
}: {
  games: GameApi[];
  itemHref: (slug: string) => string;
  storeName?: string;
}) {
  const { t } = useI18n();
  const slides = games.slice(0, 3);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isUserPaused, setIsUserPaused] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);

  useEffect(() => {
    if (slides.length < 2 || isUserPaused || isInteracting) return;
    const interval = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % slides.length);
    }, 7000);
    return () => window.clearInterval(interval);
  }, [slides.length, isUserPaused, isInteracting]);

  if (slides.length === 0) return null;

  const displayedIndex = Math.min(activeIndex, slides.length - 1);
  const activeGame = slides[displayedIndex];

  return (
    <div
      aria-label={
        storeName
          ? t("Featured games in {name}", { name: storeName })
          : t("Featured games on Manifold")
      }
      onMouseEnter={() => setIsInteracting(true)}
      onMouseLeave={() => setIsInteracting(false)}
      onFocusCapture={() => setIsInteracting(true)}
      onBlurCapture={() => setIsInteracting(false)}
    >
      <Spotlight
        game={activeGame}
        itemHref={itemHref(activeGame.slug)}
        storeName={storeName}
      />

      {slides.length > 1 && (
        <>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-2 sm:hidden">
            <button
              type="button"
              onClick={() =>
                setActiveIndex(
                  (current) => (current - 1 + slides.length) % slides.length,
                )
              }
              className="rounded-lg border border-white/10 p-2.5 text-white/60 hover:bg-white/10 hover:text-white"
              aria-label={t("Previous Featured game")}
            >
              <ChevronLeft size={18} />
            </button>
            <span className="text-xs font-black uppercase tracking-[0.18em] text-white/45">
              {t("{current} of {total}", {
                current: displayedIndex + 1,
                total: slides.length,
              })}
            </span>
            <button
              type="button"
              onClick={() => setIsUserPaused((currentPaused) => !currentPaused)}
              className="rounded-lg border border-white/10 p-2.5 text-white/60 hover:bg-white/10 hover:text-white"
              aria-label={
                isUserPaused
                  ? t("Resume Featured carousel")
                  : t("Pause Featured carousel")
              }
            >
              {isUserPaused ? <Play size={16} /> : <Pause size={16} />}
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveIndex((current) => (current + 1) % slides.length)
              }
              className="rounded-lg border border-white/10 p-2.5 text-white/60 hover:bg-white/10 hover:text-white"
              aria-label={t("Next Featured game")}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div className="mt-3 hidden grid-cols-[auto_repeat(3,minmax(0,1fr))_auto] gap-2 sm:grid">
            <button
              type="button"
              onClick={() =>
                setActiveIndex(
                  (current) => (current - 1 + slides.length) % slides.length,
                )
              }
              className="flex items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.025] px-3 text-white/45 transition hover:border-white/20 hover:text-white"
              aria-label={t("Previous Featured game")}
            >
              <ChevronLeft size={19} />
            </button>

            {slides.map((game, index) => {
              const active = index === displayedIndex;
              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => setActiveIndex(index)}
                  aria-current={active ? "true" : undefined}
                  className={`min-w-0 rounded-xl border px-4 py-3 text-left transition ${
                    active
                      ? "border-violet-400/50 bg-violet-400/[0.09]"
                      : "border-white/[0.09] bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.045]"
                  }`}
                >
                  <span className="block truncate text-sm font-bold text-white">
                    {game.title}
                  </span>
                  <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.15em] text-white/35">
                    {commercialLabel(game, t)}
                  </span>
                </button>
              );
            })}

            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setIsUserPaused((currentPaused) => !currentPaused)
                }
                className="flex flex-1 items-center justify-center rounded-lg border border-white/[0.09] bg-white/[0.025] px-3 text-white/45 transition hover:border-white/20 hover:text-white"
                aria-label={
                  isUserPaused
                    ? t("Resume Featured carousel")
                    : t("Pause Featured carousel")
                }
              >
                {isUserPaused ? <Play size={15} /> : <Pause size={15} />}
              </button>
              <button
                type="button"
                onClick={() =>
                  setActiveIndex((current) => (current + 1) % slides.length)
                }
                className="flex flex-1 items-center justify-center rounded-lg border border-white/[0.09] bg-white/[0.025] px-3 text-white/45 transition hover:border-white/20 hover:text-white"
                aria-label={t("Next Featured game")}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function GameCard({
  game,
  href,
  outlet,
}: {
  game: GameApi;
  href: string;
  outlet: boolean;
}) {
  const discountLabel = catalogDiscountLabel(game);
  return (
    <Link
      href={href}
      data-storefront="game-link"
      className="group min-w-0 overflow-hidden rounded-xl border border-white/[0.09] bg-[#14101c] transition-colors hover:border-white/20 hover:bg-[#181320]"
    >
      <GameArtwork src={game.media?.banner} className="aspect-[920/430]" />

      <div className="p-4">
        {discountLabel && formatCatalogBasePrice(game) && (
          <div className="mb-3">
            <DiscountBadge label={discountLabel} size="small" />
          </div>
        )}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-white transition-colors group-hover:text-violet-200">
              {game.title}
            </h3>
            <p className="mt-1 truncate text-xs font-medium text-white/40">
              {game.developer_name}
            </p>
          </div>
          <Price game={game} />
        </div>
        {outlet && (
          <div className="mt-3">
            <OutletRatingBadge rating={game.outlet_review?.rating} />
          </div>
        )}
        {game.tags?.length > 0 && (
          <p className="mt-4 truncate text-xs text-white/35">
            {game.tags.slice(0, 3).join(" · ")}
          </p>
        )}
      </div>
    </Link>
  );
}

export function PlatformStorefrontHome({
  store,
  isPreview,
  followControl,
  featured,
  isFeaturedLoading,
  games,
  isLoading,
  q,
  activeCategory,
  categories,
  order,
  setOrder,
  itemHref,
  browseHref,
  searchAction,
  searchHiddenFields,
  ratingFilter,
  setRatingFilter,
  pagination,
  setPage,
  showDiscover,
  editorialSelections = [],
  homeCommunities = [],
}: DefaultStorefrontProps) {
  const { t } = useI18n();
  const spotlightGames = featured.slice(0, 3);
  const categoryLinks = useMemo(
    () =>
      categories.map((label) => ({
        label,
        value: label === "For You" ? null : label,
      })),
    [categories],
  );

  return (
    <main className="min-h-screen bg-[#0b0812] pb-16 text-white lg:pb-0">
      <section
        className={`mx-auto px-4 pb-8 pt-7 sm:px-6 lg:px-10 lg:pt-9 ${store ? "max-w-[1500px]" : "max-w-[1280px]"}`}
      >
        {store?.presentation?.cover_image_url && (
          <div className="mb-6 aspect-[3/1] min-h-36 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
            {/* Presentation URLs are selected by the server's versioned read
                model and may still be hosted outside Next's allowlist. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={store.presentation.cover_image_url}
              alt=""
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          {store ? (
            <div className="flex min-w-0 items-start gap-4">
              {store.logo_url && (
                // Outlet logos are arbitrary user-supplied URLs.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={store.logo_url}
                  alt={t("{name} logo", { name: store.name })}
                  className="h-14 w-14 shrink-0 rounded-xl border border-white/10 bg-white/[0.04] object-cover sm:h-16 sm:w-16"
                />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-violet-300">
                  {t("Outlet")}
                </p>
                <h1 className="mt-1 max-w-3xl break-words text-3xl font-black tracking-[-0.025em] sm:text-4xl">
                  {store.name}
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-white/50">
                  {store.presentation?.tagline ||
                    store.description ||
                    t("Explore {name}'s curated catalog on Manifold.", {
                      name: store.name,
                    })}
                </p>
              </div>
            </div>
          ) : (
            <div>
              <h1 className="max-w-5xl text-3xl font-black tracking-[-0.02em] sm:text-4xl">
                {t("Your next game starts with a good recommendation.")}
              </h1>
              <p className="mt-3 text-sm leading-6 text-white/55 sm:text-base">
                {t(
                  "Discover the game. Understand the recommendation. Keep exploring.",
                )}
              </p>
            </div>
          )}

          {store ? <div className="shrink-0">{followControl}</div> : null}
        </div>

        {store && (
          <div className="mb-6">
            <OutletAffiliateLinks store={store} isPreview={isPreview} />
          </div>
        )}

        {!store && editorialSelections.length > 0 ? (
          <SelectionCarousel selections={editorialSelections} />
        ) : isFeaturedLoading && spotlightGames.length === 0 ? (
          <HeroSkeleton />
        ) : spotlightGames.length > 0 ? (
          <SpotlightCarousel
            games={spotlightGames}
            itemHref={itemHref}
            storeName={store?.name}
          />
        ) : (
          <div className="flex min-h-[280px] items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.025] px-6 text-center text-white/40">
            {t("The first games are being prepared for the catalog.")}
          </div>
        )}
        {!store && showDiscover && (
          <div id="outlets" className="scroll-mt-20">
            <DiscoverOutlets outlets={homeCommunities} />
          </div>
        )}
        {!store && (
          <nav aria-label={t("Explore by your mood")} className="mt-7">
            <h2 className="mb-3 text-lg font-black">
              {t("Explore by your mood")}
            </h2>
            <div className="flex flex-wrap gap-2">
              {[
                ["Play with friends", "Co-op"],
                ["Unravel a mystery", "Mystery"],
                ["Build and manage", "Simulation"],
                ["On the track", "Racing"],
              ].map(([label, tag]) => (
                <Link
                  key={tag}
                  href={browseHref({ category: null, tags: [tag], page: 1 })}
                  className="inline-flex min-h-11 items-center rounded-xl border border-white/15 px-4 text-sm font-semibold text-white/70 hover:border-violet-400/60 hover:text-white"
                >
                  {t(label)}
                </Link>
              ))}
            </div>
          </nav>
        )}
      </section>

      <section
        id="catalog"
        data-storefront="game-list"
        aria-busy={isLoading}
        className="mx-auto max-w-[1500px] px-4 py-10 sm:px-6 lg:px-10 lg:py-14"
      >
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.17em] text-white/35">
              {store
                ? t("{name}'s catalog", { name: store.name })
                : t("Shared catalog")}
            </p>
            <h2 className="mt-2 text-3xl font-black tracking-[-0.025em]">
              {t("Explore games")}
            </h2>
          </div>

          <div className="flex w-full flex-col gap-3 sm:flex-row xl:w-auto">
            <Form action={searchAction} className="relative sm:w-72">
              {Object.entries(searchHiddenFields).map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))}
              <Search
                size={17}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/35"
              />
              <input
                type="search"
                name="q"
                data-storefront="search"
                defaultValue={q}
                placeholder={
                  store
                    ? t("Search games in this Outlet...")
                    : t("Search the catalog")
                }
                className="h-11 w-full rounded-lg border border-white/[0.1] bg-white/[0.035] pl-10 pr-4 text-sm text-white outline-none placeholder:text-white/30 focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/20"
              />
            </Form>

            <div className="relative sm:w-44">
              <select
                value={order}
                onChange={(event) =>
                  setOrder(
                    event.target.value as DefaultStorefrontProps["order"],
                  )
                }
                aria-label={t("Sort games")}
                className="h-11 w-full appearance-none rounded-lg border border-white/[0.1] bg-[#14101c] px-4 pr-10 text-sm font-semibold text-white/70 outline-none focus:border-violet-400/60 focus:ring-2 focus:ring-violet-500/20"
              >
                <option value="newest">{t("Newest")}</option>
                <option value="oldest">{t("Oldest")}</option>
                <option value="price_asc">{t("Price: low to high")}</option>
                <option value="price_desc">{t("Price: high to low")}</option>
                <option value="title_asc">{t("Title A–Z")}</option>
              </select>
              <ChevronDown
                size={16}
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-white/35"
              />
            </div>
          </div>
        </div>

        <div
          data-storefront="filters"
          className="no-scrollbar mt-6 flex gap-2 overflow-x-auto pb-2"
        >
          {categoryLinks.map(({ label, value }) => {
            const isActive = activeCategory === value;

            return (
              <Link
                key={label}
                href={browseHref({ category: value, page: 1 })}
                data-storefront="filter-option"
                aria-current={isActive ? "page" : undefined}
                className={`shrink-0 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
                  isActive
                    ? "border-white bg-white text-black"
                    : "border-white/[0.09] bg-white/[0.025] text-white/50 hover:border-white/20 hover:text-white"
                }`}
              >
                {t(label)}
              </Link>
            );
          })}
        </div>

        {store && (
          <OutletRatingFilter
            scale={store.rating_scale ?? null}
            filter={ratingFilter}
            onChange={setRatingFilter}
          />
        )}

        {isLoading ? (
          <div
            aria-hidden="true"
            className="grid grid-cols-1 gap-4 pt-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
          >
            {Array.from({ length: 8 }).map((_, index) => (
              <div
                key={index}
                className="overflow-hidden rounded-xl border border-white/[0.09] bg-[#14101c] motion-safe:animate-pulse"
              >
                <div className="aspect-[920/430] bg-white/[0.06]" />
                <div className="space-y-2 p-4">
                  <div className="flex justify-between">
                    <div className="h-5 w-3/5 rounded bg-white/10" />
                    <div className="h-5 w-1/5 rounded bg-white/10" />
                  </div>
                  <div className="h-3 w-2/5 rounded bg-white/[0.06]" />
                  <div className="h-3 w-1/2 rounded bg-white/[0.06]" />
                </div>
              </div>
            ))}
          </div>
        ) : games.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 pt-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {games.map((game) => (
              <GameCard
                key={game.id}
                game={game}
                href={itemHref(game.slug)}
                outlet={store !== null}
              />
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-2xl border border-violet-300/15 bg-linear-to-b from-violet-400/15 to-white/5 py-14 text-center">
            <p className="text-2xl font-black text-white">
              {t("No games found.")}
            </p>
            <Link
              href={browseHref({
                q: "",
                category: null,
                tags: [],
                page: 1,
                ...EMPTY_OUTLET_RATING_FILTER,
              })}
              className="mt-5 inline-flex rounded-lg bg-violet-600 px-5 py-3 text-sm font-bold text-white hover:bg-violet-500"
            >
              {t("Clear filters")}
            </Link>
          </div>
        )}
        <div className="mt-6">
          <Pagination pagination={pagination} onPageChange={setPage} />
        </div>
      </section>

      <style jsx global>{`
        .no-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .no-scrollbar {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
      `}</style>
    </main>
  );
}
