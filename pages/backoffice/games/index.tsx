import { useState } from "react";
import Head from "next/head";
import useSWR from "swr";
import { fetchJson } from "lib/api-client";
import type {
  PendingGameItem,
  PendingGamesResponse,
} from "contracts/pending-games";
import { ItchGameReview } from "components/backoffice/ItchGameReview";
import { GameDecisionDialog } from "components/backoffice/GameDecisionDialog";
import { CheckCircle2, Eye, XCircle, Loader2, Search } from "lucide-react";
import {
  BackofficeLayout,
  useBackofficeAccess,
} from "components/backoffice/BackofficeLayout";
import { PriceRefreshPanel } from "components/backoffice/PriceRefreshPanel";
import { useI18n } from "lib/i18n";

interface BackofficeGame {
  id: string;
  slug: string;
  title: string;
  developer_name: string | null;
  status: "ACTIVE" | "ONLY_DISPLAY" | "INACTIVE" | "PRIVATE";
  created_at: string;
}

interface GamesResponse {
  games: BackofficeGame[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

const STATUS_TABS = [
  { value: "PRIVATE", label: "Pending" },
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
  { value: "", label: "All" },
] as const;

type GameRow =
  | (BackofficeGame & { kind: "game" })
  | (Extract<PendingGameItem, { kind: "itch" }> & { status: "PRIVATE" });

export default function BackofficeGamesPage() {
  const { locale, t, translateError } = useI18n();
  const { user } = useBackofficeAccess();
  const canReadGames = user?.features.includes("read:game:any");
  const canUpdateGames = user?.features.includes("update:game:status:any");
  const canReviewItch = user?.features.includes("review:itch_submission:any");
  const [itchReview, setItchReview] = useState<GameRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("PRIVATE");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [rejectTarget, setRejectTarget] = useState<GameRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const queryParams = new URLSearchParams();
  if (status && status !== "PRIVATE") queryParams.set("status", status);
  if (query.trim()) queryParams.set("q", query.trim());
  queryParams.set("page", String(page));
  queryParams.set("limit", "20");

  const pending = status === "PRIVATE";
  const key = pending
    ? "/api/v1/backoffice/games/pending"
    : "/api/v1/backoffice/games";
  const url = `${key}?${queryParams}`;
  const { data, isLoading, error, mutate } = useSWR(
    user && (pending ? canReadGames || canReviewItch : canReadGames)
      ? ([url, user.id] as const)
      : null,
    async ([path]) => {
      if (pending) {
        const { items, pagination } =
          await fetchJson<PendingGamesResponse>(path);
        const games: GameRow[] = items.map((item) => ({
          ...item,
          developer_name: item.developer_name ?? null,
          status: "PRIVATE",
        }));
        return { games, pagination };
      }
      const { games, pagination } = await fetchJson<GamesResponse>(path);
      return {
        games: games.map((game) => ({ ...game, kind: "game" as const })),
        pagination,
      };
    },
    {
      onSuccess({ pagination }) {
        if (page > Math.max(1, pagination.pages))
          setPage(Math.max(1, pagination.pages));
      },
    },
  );
  const games: GameRow[] = data?.games ?? [];
  const pagination = data?.pagination;
  const selectable = games.filter(
    (game) => game.kind === "game" && canUpdateGames,
  );
  const selectedGames = selectable.filter((game) => selected.has(game.id));
  function closeReview() {
    setItchReview(null);
  }
  function closeRejection() {
    setRejectTarget(null);
    setRejectReason("");
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected(
      selectedGames.length === selectable.length
        ? new Set()
        : new Set(selectable.map((game) => game.id)),
    );
  }

  async function approveGame(slug: string) {
    setActionError(null);
    const response = await fetch(`/api/v1/backoffice/games/${slug}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "ACTIVE" }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      setActionError(translateError(body?.message, "Failed to approve game."));
      return;
    }
    void mutate();
  }

  async function submitReject() {
    if (rejecting || !rejectTarget || !rejectReason.trim()) return;
    setActionError(null);
    setRejecting(true);
    try {
      const response = await fetch(
        rejectTarget.kind === "itch"
          ? `/api/v1/backoffice/itch-submissions/${rejectTarget.id}`
          : `/api/v1/backoffice/games/${encodeURIComponent(rejectTarget.slug)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            rejectTarget.kind === "itch"
              ? { decision: "reject", reason: rejectReason.trim() }
              : { status: "PRIVATE", reason: rejectReason.trim() },
          ),
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setActionError(translateError(body?.message, "Failed to reject game."));
        return;
      }
      closeRejection();
      setNotice(t("Game rejected."));
      void mutate();
    } catch {
      setActionError(t("Failed to reject game."));
    } finally {
      setRejecting(false);
    }
  }

  async function bulkApprove() {
    if (!selectedGames.length) return;
    const slugs = selectedGames.flatMap((game) =>
      game.kind === "game" ? [game.slug] : [],
    );
    const confirmed = window.confirm(
      `${t(
        slugs.length === 1 ? "Approve {count} game?" : "Approve {count} games?",
        {
          count: slugs.length,
        },
      )}\n\n${slugs.join(", ")}`,
    );
    if (!confirmed) return;

    setActionError(null);
    const response = await fetch("/api/v1/backoffice/games/bulk-status", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slugs, status: "ACTIVE" }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      setActionError(
        translateError(body?.message, "Failed to approve selected games."),
      );
      return;
    }
    setSelected(new Set());
    void mutate();
  }

  return (
    <>
      <Head>
        <title>{t("Games | Manifold Admin")}</title>
      </Head>

      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-black">{t("Games")}</h1>
          {selectedGames.length > 0 && (
            <button
              onClick={bulkApprove}
              className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-black uppercase tracking-wider text-white transition hover:brightness-110"
            >
              {t("Approve Selected ({count})", { count: selectedGames.length })}
            </button>
          )}
        </div>

        {canReadGames && <PriceRefreshPanel />}
        {notice && (
          <p role="status" className="text-sm text-emerald-300">
            {notice}
          </p>
        )}

        {actionError && (
          <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm font-bold">
            {actionError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1 bg-white/5 border border-white/10 rounded-xl p-1">
            {STATUS_TABS.filter(
              (tab) => canReadGames || tab.value === "PRIVATE",
            ).map((tab) => (
              <button
                key={tab.value}
                onClick={() => {
                  setStatus(tab.value);
                  setPage(1);
                  setSelected(new Set());
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors ${
                  status === tab.value
                    ? "bg-white text-black"
                    : "text-white/60 hover:text-white"
                }`}
              >
                {t(tab.label)}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30"
            />
            <input
              type="text"
              placeholder={t("Search by title...")}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelected(new Set());
                setPage(1);
              }}
              className="w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-4 py-2 text-sm font-bold text-white placeholder:text-white/30 outline-none focus:bg-white/10 focus:border-white/20"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
          <table className="w-full text-sm">
            <thead className="bg-white/5 text-white/50 text-xs uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 text-left w-10">
                  <input
                    type="checkbox"
                    disabled={!selectable.length}
                    checked={
                      selectedGames.length > 0 &&
                      selectedGames.length === selectable.length
                    }
                    onChange={toggleSelectAll}
                    aria-label={t("Select all games")}
                  />
                </th>
                <th className="px-4 py-3 text-left">{t("Title")}</th>
                <th className="px-4 py-3 text-left">{t("Studio")}</th>
                <th className="px-4 py-3 text-left">{t("Status")}</th>
                <th className="px-4 py-3 text-left">{t("Submitted")}</th>
                <th className="px-4 py-3 text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center">
                    <Loader2 className="animate-spin inline-block text-white/30" />
                  </td>
                </tr>
              ) : error ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-12 text-center text-rose-300 font-bold"
                  >
                    {t("Failed to load games.")}
                  </td>
                </tr>
              ) : games.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-12 text-center text-white/75 font-bold"
                  >
                    {t("No games found.")} ·{" "}
                    {t(
                      STATUS_TABS.find((tab) => tab.value === status)?.label ??
                        "All",
                    )}
                  </td>
                </tr>
              ) : (
                games.map((game) => (
                  <tr
                    key={`${game.kind}:${game.id}`}
                    className="border-t border-white/5"
                  >
                    <td className="px-4 py-3">
                      {game.kind === "game" && canUpdateGames && (
                        <input
                          type="checkbox"
                          checked={selected.has(game.id)}
                          onChange={() => toggleSelected(game.id)}
                          aria-label={t("Select {title}", {
                            title: game.title,
                          })}
                        />
                      )}
                    </td>
                    <td className="px-4 py-3 font-bold text-white">
                      {game.title}
                      {game.kind === "itch" && (
                        <span className="ml-2 text-xs font-semibold text-violet-300">
                          {game.is_refresh ? t("itch.io · Update") : "itch.io"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-white/60">
                      {game.developer_name || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-1 rounded-md text-xs font-black uppercase tracking-wider ${
                          game.status === "ACTIVE"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : game.status === "PRIVATE"
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-white/10 text-white/50"
                        }`}
                      >
                        {t(pending ? "Pending" : game.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-white/40">
                      {new Date(game.created_at).toLocaleDateString(locale)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {(game.kind === "itch"
                          ? canReviewItch
                          : canUpdateGames && game.status !== "ACTIVE") && (
                          <button
                            onClick={() => {
                              setNotice(null);
                              setActionError(null);
                              if (game.kind === "itch") setItchReview(game);
                              else void approveGame(game.slug);
                            }}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-xs font-black uppercase tracking-wider transition-colors"
                          >
                            {game.kind === "itch" ? (
                              <Eye size={14} />
                            ) : (
                              <CheckCircle2 size={14} />
                            )}
                            {t(
                              game.kind === "itch" ? "View details" : "Approve",
                            )}
                          </button>
                        )}
                        {(game.kind === "itch"
                          ? canReviewItch
                          : canUpdateGames) && (
                          <button
                            onClick={() => {
                              setActionError(null);
                              setNotice(null);
                              setRejectTarget(game);
                            }}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 text-xs font-black uppercase tracking-wider transition-colors"
                          >
                            <XCircle size={14} />
                            {t("Reject")}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {pagination && pagination.pages > 1 && (
          <div className="flex items-center justify-center gap-3">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 disabled:opacity-30"
            >
              {t("Previous")}
            </button>
            <span className="text-sm font-bold text-white/50">
              {t("Page {current} of {total}", {
                current: pagination.page,
                total: pagination.pages,
              })}
            </span>
            <button
              disabled={page >= pagination.pages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 disabled:opacity-30"
            >
              {t("Next")}
            </button>
          </div>
        )}
      </div>

      {itchReview && user && (
        <GameDecisionDialog title={itchReview.title} onClose={closeReview}>
          <ItchGameReview
            id={itchReview.id}
            userId={user.id}
            onApproved={() => {
              setItchReview((current) =>
                current?.id === itchReview.id ? null : current,
              );
              setNotice(t("Catalog entry published."));
              void mutate();
            }}
          />
        </GameDecisionDialog>
      )}
      {rejectTarget && (
        <GameDecisionDialog
          title={t("Reject {title}", { title: rejectTarget.title })}
          busy={rejecting}
          onClose={closeRejection}
        >
          <p className="text-sm text-white/50 font-bold mb-4">
            {t(
              rejectTarget.kind === "itch"
                ? "This submission will remain private."
                : "This makes the game private again. The Studio will see this reason.",
            )}
          </p>
          <textarea
            value={rejectReason}
            disabled={rejecting}
            onChange={(e) => setRejectReason(e.target.value)}
            aria-label={t("Rejection reason")}
            maxLength={rejectTarget.kind === "itch" ? 1000 : undefined}
            placeholder={t("Why is this game being rejected?")}
            rows={4}
            className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-white placeholder:text-white/30 outline-none focus:bg-white/10 focus:border-white/20 resize-none"
          />
          <div className="flex justify-end gap-3 mt-4">
            <button
              onClick={closeRejection}
              disabled={rejecting}
              className="px-4 py-2 rounded-xl text-white/60 hover:text-white font-bold text-sm"
            >
              {t("Cancel")}
            </button>
            <button
              onClick={submitReject}
              disabled={rejecting || !rejectReason.trim()}
              className="px-4 py-2 rounded-xl bg-rose-500 text-black font-black text-sm uppercase tracking-wider hover:bg-rose-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {t("Reject Game")}
            </button>
          </div>
          {actionError && (
            <p role="alert" className="text-rose-300">
              {actionError}
            </p>
          )}
        </GameDecisionDialog>
      )}
    </>
  );
}

BackofficeGamesPage.getLayout = function getLayout(page: React.ReactElement) {
  return <BackofficeLayout>{page}</BackofficeLayout>;
};
