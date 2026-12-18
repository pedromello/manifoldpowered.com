import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import useSWR from "swr";
import { ArrowLeft, Check, ChevronDown, Copy, Loader2 } from "lucide-react";

import { Pagination, type PaginationApi } from "components/Pagination";
import { StoreHomeLayout } from "components/store/StoreHomeLayout";
import { GameArtwork } from "components/store/GameArtwork";
import account from "components/account/Account.module.css";
import library from "components/library/Library.module.css";
import css from "components/library/Purchases.module.css";
import { formatMoney } from "lib/price";
import { useI18n } from "lib/i18n";
import { fetchJson, isAuthenticationError } from "lib/api-client";

interface PurchaseApi {
  id: string;
  game_id: string;
  game_title: string;
  game_slug: string | null;
  game_banner: string | null;
  store_name: string | null;
  store_id: string | null;
  price_at_sale: string;
  currency: string;
  created_at: string;
}

function PurchaseRow({ purchase }: { purchase: PurchaseApi }) {
  const { locale, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<"ready" | "copied" | "failed">("ready");
  const details = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const title =
    purchase.game_title === "Unknown game" && !purchase.game_slug
      ? t("Game unavailable")
      : purchase.game_title;
  const date = new Date(purchase.created_at);
  const day = date.toLocaleDateString(locale, { dateStyle: "medium" });
  useEffect(() => {
    if (copy === "ready") return;
    const timer = window.setTimeout(() => setCopy("ready"), 2500);
    return () => window.clearTimeout(timer);
  }, [copy]);
  async function copyId() {
    try {
      await navigator.clipboard.writeText(purchase.id);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  }
  return (
    <li
      className={css.purchase}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }
      }}
    >
      <div className={css.summary}>
        <GameArtwork className={css.cover} src={purchase.game_banner} />
        <div className={css.game}>
          <h2>
            {purchase.game_slug ? (
              <Link href={`/item/${purchase.game_slug}`}>{title}</Link>
            ) : (
              title
            )}
          </h2>
          <span>
            {purchase.store_id
              ? purchase.store_name
                ? t("Via {outlet}", { outlet: purchase.store_name })
                : t("Via an Outlet")
              : "Manifold"}
          </span>
        </div>
        <time dateTime={purchase.created_at}>{day}</time>
        <strong className={css.price}>
          <span className="sr-only">{t("Amount paid")} </span>
          {formatMoney(purchase.price_at_sale, purchase.currency)}
        </strong>
        <button
          ref={trigger}
          className={css.toggle}
          type="button"
          aria-label={t("Purchase details for {game} on {date}", {
            game: title,
            date: day,
          })}
          aria-expanded={open}
          aria-controls={details}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown aria-hidden="true" size={18} />
        </button>
      </div>
      <div
        className={css.details}
        id={details}
        inert={!open}
        aria-hidden={!open}
      >
        <div>
          <dl>
            <div>
              <dt>{t("Seller")}</dt>
              <dd>Manifold</dd>
            </div>
            <div>
              <dt>{t("Local time")}</dt>
              <dd>{date.toLocaleTimeString(locale, { timeStyle: "short" })}</dd>
            </div>
            <div>
              <dt>{t("Purchase currency")}</dt>
              <dd>{purchase.currency}</dd>
            </div>
            <div className={css.code}>
              <dt>
                {t("Purchase ID")}
                <span role="status" className={css.feedback}>
                  {copy === "copied" ? t("Copied!") : ""}
                </span>
              </dt>
              <dd>
                <code>{purchase.id}</code>
                <button
                  type="button"
                  aria-label={t("Copy purchase ID")}
                  title={t("Copy purchase ID")}
                  onClick={copyId}
                >
                  {copy === "copied" ? (
                    <Check size={17} aria-hidden="true" />
                  ) : (
                    <Copy size={16} aria-hidden="true" />
                  )}
                </button>
              </dd>
              {copy === "failed" && (
                <dd role="status" className={css.manual}>
                  {t("Select the code to copy it manually.")}
                </dd>
              )}
            </div>
          </dl>
        </div>
      </div>
    </li>
  );
}

export default function PurchasesPage() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const [page, setPage] = useState(1);
  const { data, error, isLoading, mutate } = useSWR<{
    purchases: PurchaseApi[];
    pagination: PaginationApi;
  }>(`/api/v1/user/purchases?page=${page}`, fetchJson, {
    shouldRetryOnError: false,
  });

  const isLoggedOut = isAuthenticationError(error);
  const loginUrl = "/login?callbackUrl=" + encodeURIComponent(router.asPath);
  useEffect(() => {
    if (isLoggedOut && router.isReady) void router.replace(loginUrl);
  }, [isLoggedOut, router, loginUrl]);

  const purchases = data?.purchases ?? [];
  const total = data?.pagination.total ?? 0;

  const heading = useRef<HTMLHeadingElement>(null);

  return (
    <>
      <Head>
        <title>{t("Purchase History | Manifold")}</title>
        <meta name="theme-color" content="#0b0812" />
      </Head>
      <main className={library.page}>
        <div className={account.panel}>
          <header
            className={`${account.masthead} ${library.heading} ${css.heading}`}
          >
            <div>
              <h1 tabIndex={-1} ref={heading}>
                {t("Purchase history")}
              </h1>
              <div className={library.meta}>
                {total > 0 && !error && (
                  <span>
                    {t(total === 1 ? "{count} purchase" : "{count} purchases", {
                      count: total.toLocaleString(locale),
                    })}
                  </span>
                )}
                <Link href="/library">
                  <ArrowLeft aria-hidden="true" size={16} />
                  {t("Back to library")}
                </Link>
              </div>
            </div>
          </header>
          {isLoggedOut ? (
            <section className={account.empty}>
              <h2>{t("Log in to see your purchases")}</h2>
              <p>
                {t(
                  "Purchase history is private and attached to your Manifold account.",
                )}
              </p>
              <Link href={loginUrl}>{t("Log in")}</Link>
            </section>
          ) : error ? (
            <section role="alert" className={account.empty}>
              <p>{t("We could not load your purchase history right now.")}</p>
              <button
                className={account.secondary}
                type="button"
                onClick={() => void mutate()}
              >
                {t("Try again")}
              </button>
            </section>
          ) : isLoading ? (
            <div role="status" className={css.loading}>
              <Loader2
                size={18}
                aria-hidden="true"
                className="motion-safe:animate-spin"
              />
              {t("Loading purchase history")}
            </div>
          ) : purchases.length ? (
            <section aria-label={t("Purchase history")}>
              <div className={css.columns} aria-hidden="true">
                <span>{t("Game")}</span>
                <span>{t("Purchase date")}</span>
                <span>{t("Amount paid")}</span>
              </div>
              <ul className={css.history} key={page}>
                {purchases.map((purchase) => (
                  <PurchaseRow key={purchase.id} purchase={purchase} />
                ))}
              </ul>
              {data.pagination.pages > 1 && (
                <nav
                  className={css.pages}
                  aria-label={t("Purchase history pages")}
                >
                  <Pagination
                    pagination={data.pagination}
                    onPageChange={(next) => {
                      setPage(next);
                      heading.current?.focus({ preventScroll: true });
                      heading.current?.scrollIntoView({ block: "start" });
                    }}
                  />
                </nav>
              )}
              <p className={css.note}>
                {t(
                  "Manifold sells each game. The Outlet shown is the one that referred you.",
                )}
              </p>
            </section>
          ) : (
            <section className={account.empty}>
              <strong>{t("No purchases yet")}</strong>
              <p>
                {t(
                  "When you buy a game, it will appear here with the amount you paid.",
                )}
              </p>
              <div className={library.links}>
                <Link href="/store">{t("Browse games")}</Link>
                <Link href="/store#outlets">{t("Discover Outlets")}</Link>
              </div>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

PurchasesPage.getLayout = function getLayout(page: ReactElement) {
  return <StoreHomeLayout compactSidebar>{page}</StoreHomeLayout>;
};
