import type { ReactNode } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import useSWR from "swr";
import { fetchJson } from "lib/api-client";
import {
  Gamepad2,
  Globe,
  ExternalLink,
  MessageSquare,
  Heart,
  BadgeCheck,
} from "lucide-react";
import { IconBrandItch, IconBrandX, IconBrandSteam } from "@tabler/icons-react";

import { DiscountBadge } from "components/store/DiscountBadge";
import { GameFeatures } from "components/store/GameFeatures";
import { SocialLink } from "components/store/SocialLink";
import { discountBadgeColor } from "components/store/constants";
import {
  formatCatalogBasePrice,
  formatCatalogPrice,
  isCatalogFree,
} from "lib/price";
import { catalogOffer } from "lib/catalog-offer";
import type { GameDetailApi } from "components/store/types";
import type { ItemWishlist } from "components/storefront/useItemController";
import { useI18n } from "lib/i18n";
import { NintendoRefreshButton } from "components/store/NintendoRefreshButton";
import { ExternalGameRefreshButton } from "components/store/ExternalGameRefreshButton";
import { extractSteamAppId } from "lib/steam";
import { parseItchProjectUrl } from "lib/itch";
import { trackExternalStore } from "lib/product-events-client";
import type { AffiliateLink } from "contracts/outlet-affiliates";
import { AffiliatePurchaseOptions } from "components/store/OutletAffiliateLinks";

function ItchRefreshButton({
  game,
  url,
}: {
  game: GameDetailApi;
  url: string;
}) {
  const { t } = useI18n();
  const { data } = useSWR<{ features: string[] }>("/api/v1/user", fetchJson, {
    shouldRetryOnError: false,
  });
  if (!data?.features?.includes("import:itch_game")) return null;
  return (
    <Link
      className="inline-flex py-2 text-sm font-semibold text-violet-300 underline"
      href={{
        pathname: "/games/itch-import",
        query: { refresh: game.id, url, edition: game.itch_edition },
      }}
    >
      {t("Update from itch.io")}
    </Link>
  );
}

export function PurchaseCard({
  game,
  storeSlug,
  storeName,
  affiliateLinks,
  affiliateRevisionId,
  isFreeGame,
  isInLibrary,
  isCheckingLibrary,
  isRedeeming,
  acquisitionError,
  onRedeem,
  wishlist,
  isPreview,
}: {
  game: GameDetailApi;
  storeSlug?: string;
  storeName?: string;
  affiliateLinks?: AffiliateLink[];
  affiliateRevisionId?: string | null;
  isFreeGame: boolean;
  isInLibrary: boolean;
  isCheckingLibrary: boolean;
  isRedeeming: boolean;
  acquisitionError: string | null;
  onRedeem: () => void;
  wishlist: ItemWishlist;
  isPreview: boolean;
}) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const itchProjectUrl = parseItchProjectUrl(game.itch_project_url ?? "");
  const isPlatformPurchase = game.purchase_mode === "PLATFORM";
  const free = isCatalogFree(game);
  const offer = catalogOffer(game);
  const basePrice = offer.discount_percent
    ? formatCatalogBasePrice(game)
    : null;
  const discountLabel = offer.discount_percent
    ? "-" + offer.discount_percent + "%"
    : null;
  const hasDisplayedPrice =
    isPlatformPurchase || game.external_offer?.amount != null;
  const isPlayStation = game.purchase_mode === "PLAYSTATION_ONLY";
  const isNintendo = game.purchase_mode === "NINTENDO_ONLY";
  const refreshSteamId =
    game.purchase_mode === "STEAM_ONLY" && game.ownership_status === "UNCLAIMED"
      ? extractSteamAppId(game.social_links.steam_page ?? "")
      : null;
  const externalUrl =
    isNintendo || isPlayStation
      ? game.external_offer?.url
      : game.social_links.steam_page;

  const hasSocialLinks = Boolean(
    game.social_links.twitter ||
    game.social_links.discord ||
    game.social_links.website ||
    (!isPreview && game.social_links.steam_page),
  );

  const trackOfficial = (
    provider: "steam" | "nintendo" | "playstation",
    placement: "purchase_card" | "social_store_link",
  ) => {
    if (isPreview) return;
    trackExternalStore({
      name: "external_store_clicked",
      target: {
        game_slug: game.slug,
        ...(storeSlug ? { store_slug: storeSlug } : {}),
      },
      properties: { locale, entry_surface: "game_page", provider, placement },
    });
  };
  const externalProvider = isNintendo
    ? "nintendo"
    : isPlayStation
      ? "playstation"
      : "steam";

  return (
    <div className="lg:sticky lg:top-24 rounded-xl border border-white/10 bg-[#14101c] p-6">
      <div className="flex flex-col gap-4">
        {isPreview && <h2 className="text-xl font-black">{game.title}</h2>}
        {!hasDisplayedPrice && !itchProjectUrl && (
          <p className="font-semibold text-white/75">
            {t("Price unavailable")}
          </p>
        )}
        {hasDisplayedPrice && (
          <div className="flex flex-col gap-3">
            {!isPlatformPurchase && externalUrl && (
              <p className="text-xs font-semibold text-white/55">
                {t("Price on {store}", {
                  store: isNintendo
                    ? "Nintendo eShop"
                    : isPlayStation
                      ? "PlayStation Store"
                      : "Steam",
                })}
              </p>
            )}
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col">
                {!free && basePrice && (
                  <span className="text-sm font-semibold text-white/35 line-through">
                    {basePrice}
                  </span>
                )}
                <span
                  className="text-3xl font-black uppercase tracking-tight"
                  style={{ color: discountBadgeColor }}
                >
                  {free ? t("Free") : t(formatCatalogPrice(game))}
                </span>
              </div>
              {!free && discountLabel && (
                <DiscountBadge label={discountLabel} />
              )}
            </div>
          </div>
        )}

        {isPreview && (
          <div className="rounded-lg border border-violet-300/25 bg-violet-400/10 px-4 py-3">
            <button
              type="button"
              disabled
              className="w-full cursor-not-allowed rounded-lg border border-white/10 bg-white/[0.04] px-5 py-3.5 text-sm font-black uppercase tracking-[0.08em] text-white/45"
            >
              {t("Purchasing is disabled in preview")}
            </button>
            <p className="mt-2 text-xs font-semibold leading-5 text-violet-100/70">
              {t(
                "Open the published Outlet to test acquisition and attribution.",
              )}
            </p>
          </div>
        )}

        {isPlatformPurchase &&
          !isPreview &&
          (isInLibrary ? (
            <button
              onClick={() => router.push("/library")}
              className="w-full rounded-lg border border-violet-400/30 bg-violet-500/15 px-5 py-3.5 text-sm font-bold text-violet-200 transition-colors hover:bg-violet-500/25"
            >
              {t("In Library")}
            </button>
          ) : (
            <button
              onClick={onRedeem}
              disabled={isCheckingLibrary || isRedeeming}
              className="w-full rounded-lg bg-gradient-to-r from-violet-600 to-fuchsia-500 px-5 py-3.5 text-sm font-black uppercase tracking-[0.08em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isCheckingLibrary
                ? t("Checking library...")
                : isRedeeming
                  ? isFreeGame
                    ? t("Adding...")
                    : t("Processing...")
                  : isFreeGame
                    ? t("Add to Library")
                    : t("Buy now · {price}", {
                        price: formatCatalogPrice(game),
                      })}
            </button>
          ))}

        {isPlatformPurchase && !isPreview && acquisitionError && (
          <p
            role="alert"
            className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-sm font-semibold leading-5 text-rose-200"
          >
            {acquisitionError}
          </p>
        )}

        {!isPreview && externalUrl && (
          <OfficialStoreLink
            href={externalUrl}
            onVisit={() => trackOfficial(externalProvider, "purchase_card")}
            icon={
              isNintendo || isPlayStation ? (
                <Gamepad2 size={24} />
              ) : (
                <IconBrandSteam size={24} className="text-white/65" />
              )
            }
            label={t(
              isNintendo
                ? "View on Nintendo eShop"
                : isPlayStation
                  ? "View on PlayStation Store"
                  : "View on Steam",
            )}
          />
        )}

        {!isPreview && itchProjectUrl && game.itch_edition && (
          <div className="space-y-2">
            <OfficialStoreLink
              href={itchProjectUrl}
              icon={<IconBrandItch size={24} aria-hidden="true" />}
              label={t("View game on itch.io")}
            />
            <p className="text-xs text-white/65">
              {t("Edition on itch.io")} ·{" "}
              {t(game.itch_edition === "demo" ? "Demo" : "Full game")}
            </p>
            {game.itch_refreshable && (
              <ItchRefreshButton game={game} url={itchProjectUrl} />
            )}
          </div>
        )}

        {storeSlug && storeName && (
          <AffiliatePurchaseOptions
            links={affiliateLinks}
            storeSlug={storeSlug}
            storeName={storeName}
            gameSlug={game.slug}
            publishedRevisionId={affiliateRevisionId}
            isPreview={isPreview}
          />
        )}

        {!isPreview && (
          <button
            type="button"
            onClick={wishlist.toggle}
            disabled={wishlist.isToggling}
            aria-pressed={wishlist.isWishlisted}
            className={`flex w-full items-center justify-center gap-3 rounded-lg border px-5 py-3 text-xs font-bold uppercase tracking-[0.08em] transition-colors disabled:cursor-not-allowed ${
              wishlist.isWishlisted
                ? "border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15"
                : "border-white/10 bg-white/[0.035] text-white/75 hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
            }`}
          >
            <Heart
              size={20}
              fill={wishlist.isWishlisted ? "currentColor" : "none"}
              className={wishlist.isToggling ? "opacity-50" : ""}
            />
            {wishlist.isWishlisted ? t("On Wishlist") : t("Add to Wishlist")}
          </button>
        )}

        {isPlayStation && (
          <div className="text-xs leading-5 text-white/60">
            <p>
              {t(
                game.external_offer?.country === "BR"
                  ? "PlayStation Store Brazil"
                  : "PlayStation Store United States",
              )}
            </p>
            {game.external_offer?.captured_at && (
              <p>
                {t("Reference price · checked {date}", {
                  date: new Date(
                    game.external_offer.captured_at,
                  ).toLocaleString(locale),
                })}
              </p>
            )}
            {!isPreview && externalUrl && (
              <ExternalGameRefreshButton
                provider="playstation"
                value={externalUrl}
              />
            )}
          </div>
        )}
        {isNintendo && (
          <div className="text-xs leading-5 text-white/60">
            <p>
              {t(
                game.external_offer?.country === "BR"
                  ? "Nintendo eShop Brazil"
                  : "Nintendo eShop United States",
              )}
            </p>
            {game.external_offer?.amount != null &&
              game.external_offer.captured_at && (
                <p>
                  {t("Reference price · checked {date}", {
                    date: new Date(
                      game.external_offer.captured_at,
                    ).toLocaleString(locale),
                  })}
                </p>
              )}
            {!isPreview && externalUrl && (
              <NintendoRefreshButton url={externalUrl} />
            )}
          </div>
        )}

        {!isPreview && refreshSteamId && (
          <div className="text-xs leading-5 text-white/60">
            {game.external_offer?.amount != null &&
              game.external_offer.captured_at && (
                <p>
                  {t("Reference price · checked {date}", {
                    date: new Date(
                      game.external_offer.captured_at,
                    ).toLocaleString(locale),
                  })}
                </p>
              )}
            <ExternalGameRefreshButton
              provider="steam"
              value={refreshSteamId}
            />
          </div>
        )}

        {!isNintendo &&
          !isPlayStation &&
          game.claimable !== false &&
          game.ownership_status === "UNCLAIMED" && (
            <Link
              href={`/studio/ownership-claims?game=${encodeURIComponent(game.slug)}`}
              className="flex w-full items-center justify-center gap-3 rounded-lg border border-violet-400/25 bg-violet-500/[0.08] px-5 py-3 text-xs font-bold uppercase tracking-[0.08em] text-violet-200 transition-colors hover:border-violet-400/40 hover:bg-violet-500/15"
            >
              <BadgeCheck size={20} />
              {t("Claim ownership")}
            </Link>
          )}

        <div className="flex flex-col gap-4 border-t border-white/10 pt-6 empty:hidden">
          {game.developer_name && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/35">
                {t("Developer")}
              </span>
              <span className="text-right text-sm font-semibold text-white/80">
                {game.developer_name}
              </span>
            </div>
          )}
          {(game.launch_date || !game.itch_project_url) && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-white/35">
                {t(
                  game.steam_coming_soon ? "Expected Release" : "Release Date",
                )}
              </span>
              <span className="text-sm font-semibold text-white/80">
                {game.launch_date
                  ? new Date(game.launch_date).toLocaleDateString(locale, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                      timeZone: "UTC",
                    })
                  : t("To be announced")}
              </span>
            </div>
          )}
        </div>

        <GameFeatures meta={game.meta_tags} />

        {hasSocialLinks && (
          <div className="flex flex-col gap-3">
            <h2 className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-white/30">
              {t("Stay Connected")}
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <SocialLink
                icon={IconBrandX}
                href={game.social_links.twitter}
                label="X"
              />
              {!isPreview && (
                <SocialLink
                  icon={IconBrandSteam}
                  href={game.social_links.steam_page}
                  label="Steam"
                  onClick={() => trackOfficial("steam", "social_store_link")}
                  onAuxClick={(event) => {
                    if (event.button === 1)
                      trackOfficial("steam", "social_store_link");
                  }}
                />
              )}
              <SocialLink
                icon={MessageSquare}
                href={game.social_links.discord}
                label="Discord"
              />
              <SocialLink
                icon={Globe}
                href={game.social_links.website}
                label={t("Website")}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function OfficialStoreLink({
  href,
  icon,
  label,
  onVisit,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  onVisit?: () => void;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onVisit}
      onAuxClick={(event) => {
        if (event.button === 1) onVisit?.();
      }}
      className="group flex w-full items-center justify-center gap-3 rounded-lg bg-linear-to-r from-violet-600 to-fuchsia-600 px-5 py-3 text-sm font-bold text-white hover:brightness-110"
    >
      {icon}
      <span>{label}</span>
      <ExternalLink
        aria-hidden="true"
        size={16}
        className="opacity-60 transition-opacity group-hover:opacity-100"
      />
    </a>
  );
}
