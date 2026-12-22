import { GameArtwork } from "components/store/GameArtwork";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { useEffect, useRef, useState } from "react";
import {
  Loader2,
  Building2,
  Copy,
  Check,
  Gamepad2,
  Pencil,
  X,
} from "lucide-react";
import { CreatorWorkspaceLayout } from "components/creator/CreatorWorkspaceLayout";
import { ReviewSummary } from "components/store/ReviewSummary";
import { type GameApi } from "components/store/types";
import { Pagination, type PaginationApi } from "components/Pagination";
import { formatCatalogPrice, formatMoney, isCatalogFree } from "lib/price";
import { useI18n } from "lib/i18n";

interface Studio {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  logo_url: string | null;
  is_publisher: boolean;
  can_edit: boolean;
}

// No buyer field of any kind, matching the read:studio_sale filter branch. A
// studio is a supplier, not an affiliate, and has no use for telling one buyer
// from another — so the server does not send one to be typed here.
interface StudioSaleApi {
  id: string;
  game_id: string;
  game_title: string;
  game_slug: string | null;
  store_id: string | null;
  price_at_sale: string;
  currency: string;
  created_at: string;
}

type Tab = "games" | "sales";

const fetcher = (url: string) =>
  fetch(url).then(async (res) => {
    if (!res.ok) throw new Error("Failed to load studio.");
    return res.json();
  });

const STATUS_STYLES: Record<string, string> = {
  ACTIVE: "bg-emerald-500/20 text-emerald-300",
  ONLY_DISPLAY: "bg-violet-500/20 text-violet-300",
  PRIVATE: "bg-amber-500/20 text-amber-300",
  INACTIVE: "bg-white/10 text-white/50",
};

export default function StudioPage() {
  const router = useRouter();
  const { t } = useI18n();
  const slug = router.query.slug as string | undefined;
  const [tab, setTab] = useState<Tab>("games");
  const [isEditing, setIsEditing] = useState(false);

  const {
    data: studio,
    isLoading,
    error,
    mutate,
  } = useSWR<Studio>(slug ? `/api/v1/studios/${slug}` : null, fetcher);

  const { data: gamesData, isLoading: isLoadingGames } = useSWR<{
    games: GameApi[];
  }>(studio ? `/api/v1/studios/${studio.slug}/games` : null, fetcher);

  const games = gamesData?.games ?? [];

  return (
    <>
      <Head>
        <title>
          {studio
            ? t("{name} | Manifold", { name: studio.name })
            : t("Studio | Manifold")}
        </title>
      </Head>

      <div className="min-h-[calc(100vh-4rem)] bg-[#0b0812] px-4 py-10 text-white sm:px-6 lg:px-10 lg:py-14">
        {isLoading ? (
          <div className="flex items-center justify-center min-h-[60vh]">
            <Loader2 className="animate-spin text-white/30" />
          </div>
        ) : error || !studio ? (
          <div className="flex items-center justify-center min-h-[60vh]">
            <p className="text-rose-300 font-bold">{t("Studio not found.")}</p>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-8">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              {studio.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={studio.logo_url}
                  alt={t("{name} logo", { name: studio.name })}
                  className="h-16 w-16 shrink-0 rounded-xl border border-white/10 bg-white/5 object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/30">
                  <Building2 size={28} />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <h1 className="text-2xl font-black break-words">
                  {studio.name}
                </h1>
                {studio.is_publisher && (
                  <span className="inline-block mt-1 px-2 py-0.5 rounded-lg bg-white/10 text-white/60 text-xs font-black uppercase tracking-wider">
                    {t("Publisher")}
                  </span>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap gap-3">
                {studio.can_edit && (
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/20 px-4 py-3 text-sm font-black text-white transition hover:bg-white/10"
                  >
                    <Pencil size={16} />
                    {t("Edit Studio")}
                  </button>
                )}
                <Link
                  href={`/studio/${studio.slug}/games/steam-import`}
                  className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 text-center text-sm font-black uppercase tracking-wider text-white transition hover:brightness-110"
                >
                  {t("Import from Steam")}
                </Link>
              </div>
            </div>

            {studio.description && (
              <p className="text-white/70 text-sm leading-relaxed">
                {studio.description}
              </p>
            )}

            {isEditing && (
              <EditStudioDialog
                studio={studio}
                onClose={() => setIsEditing(false)}
                onSaved={async (updated) => {
                  await mutate(
                    { ...updated, can_edit: studio.can_edit },
                    { revalidate: false },
                  );
                  setIsEditing(false);
                  if (updated.slug !== studio.slug) {
                    await router.replace(`/studio/${updated.slug}`);
                  }
                }}
              />
            )}

            <div className="-mx-4 flex items-center gap-2 overflow-x-auto border-b border-white/10 px-4 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(
                [
                  ["games", "Your Games"],
                  ["sales", "Sales"],
                ] as [Tab, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => setTab(value)}
                  className={`shrink-0 px-4 py-3 text-sm font-black uppercase tracking-wider transition-colors border-b-2 ${
                    tab === value
                      ? "text-white border-white"
                      : "text-white/40 border-transparent hover:text-white/70"
                  }`}
                >
                  {t(label)}
                </button>
              ))}
            </div>

            {tab === "games" ? (
              <div className="flex flex-col gap-4">
                {isLoadingGames ? (
                  <div className="flex items-center justify-center py-12">
                    <Loader2 className="animate-spin text-white/30" />
                  </div>
                ) : games.length === 0 ? (
                  <div className="flex flex-col items-center gap-4 rounded-xl border border-white/[0.08] bg-[#14101c] px-6 py-12 text-center">
                    <Gamepad2 size={32} className="text-white/20" />
                    <p className="text-white/50 font-bold text-sm">
                      {t("No games yet.")}
                    </p>
                    <Link
                      href={`/studio/${studio.slug}/games/steam-import`}
                      className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2.5 text-sm font-black uppercase tracking-wider text-white transition hover:brightness-110"
                    >
                      {t("Import a Game from Steam")}
                    </Link>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {games.map((game) => (
                      <StudioGameCard key={game.id} game={game} />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <StudioSalesTab studioSlug={studio.slug} />
            )}
          </div>
        )}
      </div>
    </>
  );
}

function EditStudioDialog({
  studio,
  onClose,
  onSaved,
}: {
  studio: Studio;
  onClose: () => void;
  onSaved: (updated: Studio) => Promise<void>;
}) {
  const { t, translateError } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(studio.name);
  const [logoUrl, setLogoUrl] = useState(studio.logo_url ?? "");
  const [imageFailed, setImageFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const trimmedName = name.trim();
    const trimmedLogoUrl = logoUrl.trim();
    if (!trimmedName) {
      setError(t("Studio name is required."));
      return;
    }
    if (trimmedLogoUrl) {
      try {
        const url = new URL(trimmedLogoUrl);
        if (url.protocol !== "https:" && url.protocol !== "http:")
          throw new Error();
      } catch {
        setError(t("Enter a valid image URL."));
        return;
      }
    }

    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/studios/${studio.slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          logo_url: trimmedLogoUrl || null,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message);
      await onSaved(body);
    } catch (cause) {
      setError(
        translateError(
          cause instanceof Error ? cause.message : null,
          "We couldn't update this Studio. Try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-white/10 bg-[#14101c] p-0 text-white shadow-2xl backdrop:bg-black/80"
      aria-labelledby="edit-studio-title"
    >
      <form onSubmit={save} className="flex flex-col gap-5 p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <h2 id="edit-studio-title" className="text-xl font-black">
            {t("Edit Studio")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="text-white/50 hover:text-white"
          >
            <X size={22} />
          </button>
        </div>
        <label className="flex flex-col gap-2 text-sm font-bold">
          {t("Studio name")}
          <input
            autoFocus
            value={name}
            maxLength={255}
            required
            onChange={(event) => setName(event.target.value)}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-white outline-none focus:border-violet-400"
          />
        </label>
        <label className="flex flex-col gap-2 text-sm font-bold">
          {t("Studio image URL")}
          <input
            type="url"
            value={logoUrl}
            maxLength={2048}
            placeholder="https://example.com/logo.png"
            onChange={(event) => {
              setLogoUrl(event.target.value);
              setImageFailed(false);
            }}
            className="rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-white outline-none focus:border-violet-400"
          />
        </label>
        <div className="flex items-center gap-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
          {logoUrl.trim() && !imageFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl.trim()}
              alt={t("Studio image preview")}
              onError={() => setImageFailed(true)}
              className="h-16 w-16 rounded-xl border border-white/10 object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/30">
              <Building2 size={28} />
            </div>
          )}
          <span className="text-sm text-white/50">
            {imageFailed
              ? t("Image could not be loaded.")
              : t("Studio image preview")}
          </span>
        </div>
        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-xl border border-white/20 px-4 py-3 text-sm font-bold hover:bg-white/10 disabled:opacity-50"
          >
            {t("Cancel")}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 text-sm font-black text-white hover:brightness-110 disabled:opacity-50"
          >
            {saving && <Loader2 size={16} className="animate-spin" />}
            {t("Save changes")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

StudioPage.getLayout = function getLayout(page: React.ReactElement) {
  return <CreatorWorkspaceLayout>{page}</CreatorWorkspaceLayout>;
};

// Sales of this studio's own games, resolved server-side through the catalogue
// since Sale carries no studio_id.
//
// 403 rather than 404 is the interesting failure here: the studio exists, the
// viewer just is not on it. Worth saying so plainly rather than showing an
// empty list, which would read as "no sales".
function StudioSalesTab({ studioSlug }: { studioSlug: string }) {
  const [page, setPage] = useState(1);
  const { locale, t, translateError } = useI18n();

  const { data, isLoading, error } = useSWR<{
    sales: StudioSaleApi[];
    pagination: PaginationApi;
  }>(
    `/api/v1/studios/${studioSlug}/sales?page=${page}`,
    async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || "Failed to load sales.");
      }
      return response.json();
    },
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="animate-spin text-white/30" />
      </div>
    );
  }

  if (error) {
    return (
      <p className="text-rose-300 font-bold text-sm">
        {translateError(error.message, "Failed to load sales.")}
      </p>
    );
  }

  const sales = data?.sales ?? [];
  const total = data?.pagination.total ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-white/50 text-sm font-bold">
        {t(
          total === 1
            ? "{count} sale of your games."
            : "{count} sales of your games.",
          {
            count: total.toLocaleString(locale),
          },
        )}
      </p>

      {sales.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-white/[0.08] bg-[#14101c] px-6 py-12 text-center">
          <Gamepad2 size={32} className="text-white/20" />
          <p className="text-white/50 font-bold text-sm">
            {t("No sales yet.")}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {sales.map((sale) => (
              <div
                key={sale.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 rounded-xl border border-white/10 bg-white/5"
              >
                {sale.game_slug ? (
                  <Link
                    href={`/item/${sale.game_slug}`}
                    className="min-w-0 flex-1 font-bold text-sm text-white truncate hover:underline"
                  >
                    {sale.game_title}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 font-bold text-sm text-white truncate">
                    {sale.game_title}
                  </span>
                )}
                <div className="flex items-center gap-4 shrink-0">
                  <span className="font-black text-sm text-emerald-300">
                    {formatMoney(sale.price_at_sale, sale.currency)}
                  </span>
                  <span className="text-white/40 text-xs font-bold">
                    {new Date(sale.created_at).toLocaleDateString(locale)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <Pagination pagination={data?.pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

function StudioGameCard({ game }: { game: GameApi }) {
  const [copied, setCopied] = useState(false);
  const { locale, t } = useI18n();

  const free = isCatalogFree(game);

  const launchDate = game.launch_date
    ? new Date(game.launch_date).toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : t("To be announced");

  async function handleCopyLink() {
    const url = `${window.location.origin}/item/${game.slug}`;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#14101c]">
      <GameArtwork src={game.media.banner} className="aspect-[16/9] w-full" />

      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-black text-white truncate">{game.title}</h3>
          {game.status && (
            <span
              className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                STATUS_STYLES[game.status] ?? STATUS_STYLES.INACTIVE
              }`}
            >
              {t(game.status)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs text-white/40 font-bold">
          <span>{free ? t("Free") : formatCatalogPrice(game)}</span>
          <span className="text-white/20">•</span>
          <span>{launchDate}</span>
        </div>

        <ReviewSummary
          positive={game.positive_reviews ?? 0}
          negative={game.negative_reviews ?? 0}
          reviewScore={game.review_score ?? null}
        />

        <button
          onClick={handleCopyLink}
          className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-white/10 bg-white/5 hover:bg-white/10 text-white/70 hover:text-white text-xs font-black uppercase tracking-wider transition-colors"
        >
          {copied ? (
            <>
              <Check size={14} className="text-emerald-400" />
              {t("Copied!")}
            </>
          ) : (
            <>
              <Copy size={14} />
              {t("Copy Link")}
            </>
          )}
        </button>
      </div>
    </div>
  );
}
