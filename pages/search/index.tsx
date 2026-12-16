import { useRef, useState } from "react";
import Link from "next/link";
import Head from "next/head";
import Form from "next/form";
import { useRouter } from "next/router";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { Search, SlidersHorizontal, SearchX } from "lucide-react";

import { CATEGORIES } from "lib/categories";
import { StoreHomeLayout } from "components/store/StoreHomeLayout";
import { GameListItem } from "components/store/GameListItem";
import { type GameApi } from "components/store/types";
import { useI18n } from "lib/i18n";

export default function SearchPage() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const searchParams = useSearchParams();
  const searchInput = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const q = searchParams.get("q") || "";
  const order = searchParams.get("order") || "newest";
  const selectedTags = searchParams.getAll("tags");

  const queryUrl = new URLSearchParams();
  if (q) queryUrl.set("q", q);
  if (order) queryUrl.set("order", order);
  if (selectedTags.length > 0) queryUrl.set("tags", selectedTags.join(","));
  queryUrl.set("locale", locale);

  const { data, isLoading, error, mutate } = useSWR<{ games: GameApi[] }>(
    `/api/v1/games?${queryUrl.toString()}`,
    async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Search failed");
      return response.json();
    },
  );

  const displayGames = data?.games || [];

  const handleTagToggle = (tag: string) => {
    const newTags = new Set(selectedTags);
    if (newTags.has(tag)) {
      newTags.delete(tag);
    } else {
      newTags.add(tag);
    }

    const params = new URLSearchParams(searchParams.toString());
    params.delete("tags");
    newTags.forEach((t) => params.append("tags", t));

    router.push(`/search?${params.toString()}`, undefined, { shallow: true });
  };

  const handleOrderChange = (newOrder: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("order", newOrder);
    router.push(`/search?${params.toString()}`, undefined, { shallow: true });
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0b0812] pb-24 text-white selection:bg-white selection:text-black">
      <Head>
        <title>{t("Search Results | Manifold Outlets")}</title>
        <meta name="theme-color" content="#0b0812" />
      </Head>

      <main className="flex w-full flex-col items-center py-10 lg:py-14">
        <div className="max-w-5xl mx-auto w-full px-4 md:px-10 flex flex-col lg:flex-row gap-8">
          <div className="min-w-0 flex-1 flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <h1 className="text-3xl font-black md:text-5xl text-white drop-shadow-sm">
                {t("Search Results")}
              </h1>
              {q && (
                <p className="break-words text-white/70 font-bold">
                  {t("Showing results for {query}", { query: `“${q}”` })}
                </p>
              )}
            </div>

            <Form action="/search" className="relative w-full group mt-2">
              <input
                type="search"
                key={q}
                ref={searchInput}
                aria-label={t("Search games...")}
                name="q"
                defaultValue={q}
                placeholder={t("Search games...")}
                className="w-full bg-white/5 border border-white/10 rounded-2xl py-4 pl-4 pr-14 text-white placeholder:text-white/60 focus:outline-none focus:ring-2 focus:ring-white/20 focus:bg-white/10 transition-all shadow-inner font-bold"
              />
              {/* Keep other params hidden so they persist on simple text search via form */}
              {order !== "newest" && (
                <input type="hidden" name="order" value={order} />
              )}
              {selectedTags.map((tag) => (
                <input key={tag} type="hidden" name="tags" value={tag} />
              ))}
              <button
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg bg-violet-600 p-3 hover:bg-violet-500"
                type="submit"
                aria-label={t("Search")}
              >
                <Search size={18} />
              </button>
            </Form>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={() => setOpen(!open)}
                aria-controls="categories"
                aria-expanded={open}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-4 py-3 text-sm font-bold hover:bg-white/10"
              >
                <SlidersHorizontal size={17} />
                {t("Filters")}
                {selectedTags.length > 0 && " (" + selectedTags.length + ")"}
              </button>
              <select
                aria-label={t("Sort games")}
                value={order}
                onChange={(event) => handleOrderChange(event.target.value)}
                className="max-w-full rounded-xl border border-white/20 bg-[#17121f] p-3 text-sm font-semibold"
              >
                {[
                  { value: "newest", label: "Newest First" },
                  { value: "oldest", label: "Oldest First" },
                  { value: "price_asc", label: "Lowest Price" },
                  { value: "price_desc", label: "Highest Price" },
                  { value: "title_asc", label: "Title (A-Z)" },
                ].map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
                ))}
              </select>
            </div>
            <div id="categories" hidden={!open}>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.filter((c) => c !== "For You").map((cat) => (
                  <label
                    key={cat}
                    className={`flex items-center gap-3 cursor-pointer p-3 rounded-xl transition-all ${
                      selectedTags.includes(cat)
                        ? "bg-indigo-500/20 text-indigo-200 border border-indigo-500/30"
                        : "hover:bg-white/5 text-white/60 border border-transparent"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedTags.includes(cat)}
                      onChange={() => handleTagToggle(cat)}
                      className="w-4 h-4 accent-indigo-500 rounded"
                    />
                    <span className="font-bold text-sm">{t(cat)}</span>
                  </label>
                ))}
              </div>
            </div>
            {selectedTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                {selectedTags.map((tag) => (
                  <button
                    className="rounded-full bg-violet-400/15 px-4 py-2 text-violet-100"
                    key={tag}
                    onClick={() => handleTagToggle(tag)}
                  >
                    {t(tag)} ×
                  </button>
                ))}
                <button
                  className="text-sm font-semibold text-violet-300 underline"
                  onClick={() => {
                    const params = new URLSearchParams(searchParams.toString());
                    params.delete("tags");
                    void router.push(
                      "/search?" + params.toString(),
                      undefined,
                      { shallow: true },
                    );
                  }}
                >
                  {t("Clear filters")}
                </button>
              </div>
            )}

            <section className="flex flex-col gap-4 mt-4">
              {isLoading ? (
                <div className="py-20 flex justify-center">
                  <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-white/20"></div>
                </div>
              ) : error ? (
                <button
                  className="py-8 text-violet-200 underline"
                  onClick={() => void mutate()}
                >
                  {t("Try again")}
                </button>
              ) : displayGames.length > 0 ? (
                displayGames.map((game) => (
                  <GameListItem
                    key={game.id}
                    game={game}
                    searchQuery={searchParams.toString()}
                  />
                ))
              ) : (
                <div className="py-14 px-5 text-center flex flex-col items-center gap-4 border border-violet-300/15 bg-linear-to-b from-violet-400/15 to-white/5 rounded-2xl">
                  <SearchX size={40} className="text-violet-300" />
                  <div role="status" className="text-2xl font-black">
                    {t("No matching games")}
                  </div>
                  <p className="text-white/75">
                    {t("Try adjusting your filters or search terms.")}
                  </p>
                  <div className="flex flex-wrap justify-center gap-3">
                    <button
                      className="rounded-lg bg-violet-600 px-5 py-3 font-bold hover:bg-violet-500"
                      onClick={() => {
                        searchInput.current?.focus();
                        searchInput.current?.select();
                      }}
                    >
                      {t("Edit search")}
                    </button>
                    <Link
                      href="/store#catalog"
                      className="rounded-lg border border-white/20 px-5 py-3 font-bold hover:bg-white/10"
                    >
                      {t("Browse games")}
                    </Link>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

SearchPage.getLayout = function getLayout(page: React.ReactElement) {
  return <StoreHomeLayout>{page}</StoreHomeLayout>;
};
