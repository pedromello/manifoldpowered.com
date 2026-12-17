import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import {
  ArrowUpRight,
  ChevronDown,
  LayoutGrid,
  List,
  ListFilter,
  X,
} from "lucide-react";
import { LibraryGameCard } from "components/library/LibraryGameCard";
import { StoreHomeLayout } from "components/store/StoreHomeLayout";
import type { GameApi } from "components/store/types";
import { useI18n } from "lib/i18n";
import { fetchJson, isAuthenticationError } from "lib/api-client";
import account from "components/account/Account.module.css";
import styles from "components/library/Library.module.css";

type LibraryItem = {
  id: string;
  acquired_at: string;
  game: GameApi | null;
};
type LibraryData = {
  games: LibraryItem[];
  pagination?: { total_pages: number };
};
const batchSize = 12;

// Filter and sort across the collection. Mount file requests only for displayed games.
async function loadCollection(url: string): Promise<LibraryData> {
  const first = await fetchJson<LibraryData>(url);
  const pages = first.pagination?.total_pages ?? 1;
  if (pages <= 1) return first;
  const entries = new Map(first.games.map((item) => [item.id, item]));
  for (let page = 2; page <= pages; page++) {
    const more = await fetchJson<LibraryData>(url + "&page=" + page);
    for (const item of more.games) entries.set(item.id, item);
    if (!more.games.length) break;
  }
  return { games: [...entries.values()] };
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function Collection({ games }: { games: LibraryItem[] }) {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [grid, setGrid] = useState(false);
  const [limit, setLimit] = useState(batchSize);
  const field = useRef<HTMLInputElement>(null);
  const visible = useMemo(() => {
    const term = normalize(query.trim());
    const matches = games.filter(
      ({ game }) =>
        !term ||
        (game &&
          normalize([game.title, game.developer_name].join(" ")).includes(
            term,
          )),
    );
    if (sort === "oldest") matches.reverse();
    if (sort === "title")
      matches.sort((a, b) => {
        if (!a.game || !b.game) return Number(!a.game) - Number(!b.game);
        return a.game.title.localeCompare(b.game.title, locale, {
          sensitivity: "base",
          numeric: true,
        });
      });
    return matches;
  }, [query, games, sort, locale]);
  function update(value: string) {
    setQuery(value);
    setLimit(batchSize);
  }
  function clear() {
    update("");
    field.current?.focus();
  }
  const filterLabel = t("Filter by game or studio");
  const sortOptions = [
    ["newest", t("Newest")],
    ["oldest", t("Oldest")],
    ["title", t("Title A–Z")],
  ];
  return (
    <>
      <div className={styles.controls}>
        <div className={styles.filter}>
          <ListFilter size={18} aria-hidden="true" />
          <input
            ref={field}
            value={query}
            type="search"
            placeholder={filterLabel}
            aria-label={filterLabel}
            onChange={(event) => update(event.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label={t("Clear search")}
              onClick={clear}
            >
              <X size={16} />
            </button>
          )}
        </div>
        <label className={styles.sort}>
          <span aria-hidden="true">
            {sortOptions.find(([key]) => key === sort)?.[1]}
          </span>
          <ChevronDown size={15} aria-hidden="true" />
          <select
            aria-label={t("Sort games")}
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
              setLimit(batchSize);
            }}
          >
            {sortOptions.map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.switcher}>
          <button
            type="button"
            title={t("View as list")}
            aria-label={t("View as list")}
            aria-pressed={!grid}
            onClick={() => setGrid(false)}
          >
            <List size={19} />
          </button>
          <button
            type="button"
            title={t("View as grid")}
            aria-label={t("View as grid")}
            aria-pressed={grid}
            onClick={() => setGrid(true)}
          >
            <LayoutGrid size={18} />
          </button>
        </div>
      </div>
      <span className="sr-only" role="status">
        {query.trim() &&
          t(visible.length === 1 ? "{count} game" : "{count} games", {
            count: visible.length,
          })}
      </span>
      {!visible.length ? (
        <div className={account.empty}>
          <strong>{t("No matching games in your library")}</strong>
          <button type="button" className={account.secondary} onClick={clear}>
            {t("Clear search")}
          </button>
        </div>
      ) : (
        <>
          <div className={grid ? styles.grid : styles.list}>
            {visible.slice(0, limit).map((item) =>
              item.game ? (
                <LibraryGameCard
                  key={item.id}
                  gameItem={{ ...item, game: item.game }}
                />
              ) : (
                <article className={styles.unavailable} key={item.id}>
                  <h2>{t("Game unavailable")}</h2>
                  <p>
                    {t("Added {date}", {
                      date: new Date(item.acquired_at).toLocaleDateString(
                        locale,
                      ),
                    })}
                  </p>
                </article>
              ),
            )}
          </div>
          {visible.length > limit && (
            <div className={styles.more}>
              <button
                type="button"
                className={account.secondary}
                onClick={() => setLimit((value) => value + batchSize)}
              >
                {t("Show more games")}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function LibraryPage() {
  const router = useRouter();
  const { locale, t } = useI18n();
  const { data, error, isLoading, mutate } = useSWR<LibraryData>(
    "/api/v1/library?limit=100",
    loadCollection,
    { shouldRetryOnError: false },
  );
  const isLoggedOut = isAuthenticationError(error);
  const loginUrl = "/login?callbackUrl=" + encodeURIComponent(router.asPath);
  useEffect(() => {
    if (isLoggedOut && router.isReady) void router.replace(loginUrl);
  }, [isLoggedOut, router, loginUrl]);
  const games = data?.games ?? [];
  return (
    <>
      <Head>
        <title>{t("My Library | Manifold")}</title>
        <meta name="theme-color" content="#0b0812" />
      </Head>
      <main className={styles.page}>
        <div className={account.panel}>
          <div className={`${account.masthead} ${styles.heading}`}>
            <div>
              <h1>{t("My Library")}</h1>
              {!isLoggedOut && (
                <div className={styles.meta}>
                  {data && !error && (
                    <span>
                      {t(
                        games.length === 1 ? "{count} game" : "{count} games",
                        { count: games.length.toLocaleString(locale) },
                      )}
                    </span>
                  )}
                  <Link href="/library/purchases">
                    {t("Purchase history")}
                    <ArrowUpRight aria-hidden="true" size={15} />
                  </Link>
                </div>
              )}
            </div>
            <span aria-hidden="true" className={styles.cartridges} />
          </div>
          {isLoggedOut ? (
            <section className={account.empty}>
              <h2>{t("Log in to see your games")}</h2>
              <Link href={loginUrl}>{t("Log in to Manifold")}</Link>
            </section>
          ) : error ? (
            <section role="alert" className={account.empty}>
              <p>{t("We could not load your library right now.")}</p>
              <button
                className={account.secondary}
                type="button"
                onClick={() => void mutate()}
              >
                {t("Try again")}
              </button>
            </section>
          ) : isLoading ? (
            <div role="status" className={account.empty}>
              {t("Loading library")}…
            </div>
          ) : games.length ? (
            <Collection games={games} />
          ) : (
            <section className={account.empty}>
              <strong>{t("Your library is empty")}</strong>
              <p>{t("Games you add will appear here.")}</p>
              <div className={styles.links}>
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

LibraryPage.getLayout = function getLayout(page: React.ReactElement) {
  return <StoreHomeLayout compactSidebar>{page}</StoreHomeLayout>;
};
