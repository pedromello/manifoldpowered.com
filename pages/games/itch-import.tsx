import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import useSWR from "swr";
import { Pagination } from "components/Pagination";
import { ExternalImportLayout } from "components/store/ExternalImportLayout";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";
import {
  itchSubmissionInputSchema,
  itchReceiptSchema,
  type ItchSubmissionInput,
  type ItchReceipt,
} from "contracts/itch-submissions";

const endpoint = "/api/v1/items/games/itch-import";
const inputClass =
  "mt-2 w-full rounded-xl border border-white/20 bg-black/20 p-3 text-sm text-white";
const buttonClass =
  "rounded-xl bg-violet-500 px-4 py-3 font-bold text-white disabled:opacity-50";

export default function ItchImportPage() {
  const { t } = useI18n();
  return (
    <ExternalImportLayout
      permission="import:itch_game"
      title={t("Import from itch.io")}
      heading={t("Import from itch.io")}
      description={t(
        "Enter the project URL and title. A moderator checks its listing, category, and edition before it appears in the catalog.",
      )}
    >
      {(userId) => <ItchSubmissionForm key={userId} userId={userId} />}
    </ExternalImportLayout>
  );
}

function ItchSubmissionForm({ userId }: { userId: string }) {
  const { t, translateError } = useI18n();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<ItchSubmissionInput | null>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (preview) previewHeading.current?.focus();
  }, [preview]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    receipt: ItchReceipt;
    created: boolean;
  } | null>(null);
  const {
    data,
    error: historyError,
    isLoading,
    mutate,
  } = useSWR<{ submissions: ItchReceipt[]; next_page?: number }>(
    [`${endpoint}?page=${page}`, userId],
    ([url]: [string, string]) => fetchJson(url),
  );
  useEffect(() => {
    if (notice && page === 1) void mutate();
  }, [notice, page, mutate]);
  const statuses = {
    PENDING: t("Pending"),
    APPROVED: t("Approved"),
    REJECTED: t("Rejected"),
  };

  function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    const result = itchSubmissionInputSchema.safeParse({
      project_url: url,
      title,
      ...(target.trim() && { suggested_game_slug: target.trim() }),
    });
    if (!result.success) {
      const field = result.error.issues[0]?.path[0];
      setError(
        field === "project_url"
          ? t(
              "Enter a public itch.io project URL, such as https://creator.itch.io/game.",
            )
          : field === "title"
            ? t("Enter a project title of up to 255 characters.")
            : t("Enter the existing game's slug from its Manifold URL."),
      );
      return;
    }
    setError(null);
    setPreview(result.data);
  }

  async function confirm() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preview),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setError(
          translateError(
            body?.message,
            "Could not submit this project for review.",
          ),
        );
        return;
      }
      const receipt = itchReceiptSchema.parse(await response.json());
      setPage(1);
      setNotice({ receipt, created: response.status === 201 });
      setPreview(null);
      setTitle("");
      setUrl("");
      setTarget("");
    } catch {
      setError(t("Could not submit this project for review."));
    } finally {
      setBusy(false);
    }
  }

  function receiptMessage(receipt: ItchReceipt, created: boolean) {
    if (created)
      return t(
        "Game imported successfully. It is not public yet. Once moderation approves it, it will appear in the catalog.",
      );
    if (receipt.status === "PENDING")
      return t(
        "This game has already been imported and is awaiting moderation review.",
      );
    if (receipt.status === "REJECTED")
      return t("Moderation declined this submission.");
    return receipt.game_slug
      ? t("This project is already linked in the catalog.")
      : t(
          "This project was approved. The catalog entry is currently unavailable.",
        );
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div
          role="status"
          className="space-y-2 rounded-xl border border-violet-300/30 bg-violet-500/10 p-4"
        >
          <p>{receiptMessage(notice.receipt, notice.created)}</p>
          {notice.receipt.status === "APPROVED" && notice.receipt.game_slug && (
            <Link
              className="font-bold text-violet-200 underline"
              href={`/item/${encodeURIComponent(notice.receipt.game_slug)}`}
            >
              {t("View catalog entry")}
            </Link>
          )}
        </div>
      )}
      {preview ? (
        <section aria-labelledby="itch-preview" className="space-y-4">
          <h2
            ref={previewHeading}
            tabIndex={-1}
            id="itch-preview"
            className="text-xl font-bold"
          >
            {t("Private preview")}
          </h2>
          <dl className="space-y-2 text-sm">
            <dt className="font-bold">{t("Title")}</dt>
            <dd className="break-words">{preview.title}</dd>
            <dt className="font-bold">{t("itch.io project URL")}</dt>
            <dd className="break-all">{preview.project_url}</dd>
            {preview.suggested_game_slug && (
              <>
                <dt className="font-bold">{t("Suggested catalog game")}</dt>
                <dd>{preview.suggested_game_slug}</dd>
              </>
            )}
          </dl>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={confirm}
            >
              {busy ? t("Sending...") : t("Confirm import")}
            </button>
            <button
              type="button"
              className="rounded-xl px-4 py-3 text-violet-200 underline"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setError(null);
              }}
            >
              {t("Edit details")}
            </button>
          </div>
        </section>
      ) : (
        <form
          autoComplete="off"
          className="flex flex-col gap-4"
          onSubmit={showPreview}
        >
          <label className="font-bold">
            {t("itch.io project URL")}
            <input
              type="url"
              required
              className={inputClass}
              placeholder="https://creator.itch.io/game"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </label>
          <label className="font-bold">
            {t("Title")}
            <input
              required
              maxLength={255}
              className={inputClass}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="font-bold">
            {t("Existing Manifold game slug (optional)")}
            <input
              className={inputClass}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className={buttonClass}
            disabled={!url.trim() || !title.trim()}
          >
            {t("Preview project")}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-rose-300">
          {error}
        </p>
      )}
      <section
        aria-labelledby="itch-history"
        className="space-y-3 border-t border-white/15 pt-5"
      >
        <h2 id="itch-history" className="text-xl font-bold">
          {t("Your submissions")}
        </h2>
        {isLoading ? (
          <p>{t("Loading...")}</p>
        ) : historyError ? (
          <p role="alert">{t("Could not load your submissions.")}</p>
        ) : !data?.submissions.length ? (
          <p>{t("No submissions yet.")}</p>
        ) : (
          <ul className="divide-y divide-white/15">
            {data.submissions.map((receipt) => (
              <li key={receipt.id} className="space-y-1 py-3 text-sm">
                <p className="break-words font-bold">{receipt.title}</p>
                <p className="break-all text-white/65">{receipt.project_url}</p>
                <p>{statuses[receipt.status]}</p>
                {receipt.status === "APPROVED" && receipt.game_slug && (
                  <Link
                    href={`/item/${encodeURIComponent(receipt.game_slug)}`}
                    className="text-violet-200 underline"
                  >
                    {t("View catalog entry")}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pagination
          page={page}
          nextPage={data?.next_page}
          onPageChange={setPage}
        />
      </section>
    </div>
  );
}
