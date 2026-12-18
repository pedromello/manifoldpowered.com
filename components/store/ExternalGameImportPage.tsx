import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Clock3, Info } from "lucide-react";
import useSWR from "swr";
import { Pagination } from "components/Pagination";
import { ItchReceiptPanel } from "./ItchReceiptPanel";
import { ItchMetadataPreview } from "./ItchMetadataPreview";
import { ExternalImportReferenceForm } from "./ExternalImportReferenceForm";
import { ExternalImportLayout } from "./ExternalImportLayout";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";
import {
  itchReceiptSchema,
  type ItchReceipt,
} from "contracts/itch-submissions";
import { itchEndpoint as endpoint, type ImportSource } from "lib/game_import";
import {
  useExternalGameImport,
  type Confirmation,
} from "hooks/useExternalGameImport";
import css from "./GameImport.module.css";

export function ExternalGameImportPage() {
  return (
    <ExternalImportLayout>
      {(userId, sources) => (
        <ImportWorkspace
          key={userId + ":" + sources.join(",")}
          userId={userId}
          sources={sources}
        />
      )}
    </ExternalImportLayout>
  );
}

type ReceiptPage = { submissions: ItchReceipt[]; next_page?: number };

function ImportWorkspace({
  userId,
  sources,
}: {
  userId: string;
  sources: ImportSource[];
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const query = router.query.receipt;
  const parsedId = itchReceiptSchema.shape.id.safeParse(query);
  const selectedId = parsedId.success ? parsedId.data : null;
  const canReview = sources.includes("itch");
  const studio =
    router.pathname.startsWith("/studio/") &&
    typeof router.query.slug === "string"
      ? router.query.slug
      : null;
  const destination = (receipt?: string) => ({
    pathname: router.pathname,
    query: {
      ...(studio ? { slug: studio } : {}),
      ...(receipt ? { receipt } : {}),
    },
  });
  const history = useSWR<ReceiptPage>(
    canReview && historyOpen ? [`${endpoint}?page=${page}`, userId] : null,
    ([path]: [string, string]) => fetchJson(path),
  );
  const selected = useSWR<ReceiptPage>(
    canReview && selectedId
      ? [`${endpoint}?receipt_id=${selectedId}`, userId]
      : null,
    ([path]: [string, string]) => fetchJson(path),
    { shouldRetryOnError: false },
  );
  const immediate =
    confirmation?.receipt.id === selectedId ? confirmation : null;
  const receipt = selected.data
    ? selected.data.submissions.find((entry) => entry.id === selectedId)
    : immediate?.receipt;
  const refreshHistory = history.mutate;
  useEffect(() => {
    if (confirmation && historyOpen && page === 1) void refreshHistory();
  }, [confirmation, historyOpen, page, refreshHistory]);

  async function onConfirmed(result: Confirmation) {
    setConfirmation(result);
    setPage(1);
    await router.replace(destination(result.receipt.id), undefined, {
      shallow: true,
      scroll: false,
    });
  }

  const statusLabels = {
    PENDING: t("Pending"),
    APPROVED: t("Approved"),
    REJECTED: t("Rejected"),
  };

  return (
    <div className="space-y-6">
      {query !== undefined ? (
        <>
          {selected.error ||
          !selectedId ||
          (!selected.isLoading && !receipt) ? (
            <div role="alert" className="space-y-2">
              <p>
                {selected.error
                  ? t("Could not load this receipt.")
                  : t("This receipt is unavailable.")}
              </p>
              {selected.error && (
                <button
                  type="button"
                  className="font-bold text-violet-200 underline"
                  onClick={() => void selected.mutate()}
                >
                  {t("Try again")}
                </button>
              )}
            </div>
          ) : receipt ? (
            <ItchReceiptPanel
              receipt={receipt}
              created={immediate?.created}
              statusLabel={statusLabels[receipt.status]}
            />
          ) : (
            <p role="status">{t("Loading...")}</p>
          )}
          <div className="flex flex-wrap gap-3">
            <Link href="/store" className={css.primary}>
              {t("Home")}
            </Link>
            <Link
              href={destination()}
              shallow
              scroll={false}
              onClick={() => setConfirmation(null)}
              className={css.textButton}
            >
              {t("Import another")}
            </Link>
          </div>
        </>
      ) : (
        <ImportForm
          key={router.asPath}
          sources={sources}
          onConfirmed={onConfirmed}
          inStudio={!!studio}
        />
      )}

      {canReview && (
        <details
          className={css.history}
          open={historyOpen}
          onToggle={(e) => setHistoryOpen(e.currentTarget.open)}
        >
          <summary>
            <Clock3 size={16} aria-hidden="true" />
            {t("My itch.io submissions")}
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <section aria-labelledby="itch-history" className="space-y-3">
            <h2 id="itch-history" className="sr-only">
              {t("Your submissions")}
            </h2>
            {history.isLoading ? (
              <p>{t("Loading...")}</p>
            ) : history.error ? (
              <p role="alert">{t("Could not load your submissions.")}</p>
            ) : !history.data?.submissions.length ? (
              <p>{t("No submissions yet.")}</p>
            ) : (
              <ul className="divide-y divide-white/15">
                {history.data.submissions.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2 text-sm"
                  >
                    <Link
                      href={destination(entry.id)}
                      shallow
                      scroll={false}
                      onClick={() => setConfirmation(null)}
                      className="break-words font-semibold text-violet-200 underline"
                    >
                      {entry.title}
                    </Link>
                    <span className="text-white/75">
                      {entry.kind === "enrichment"
                        ? t("Catalog update · {status}", {
                            status: statusLabels[entry.status],
                          })
                        : statusLabels[entry.status]}
                    </span>
                    {entry.status === "APPROVED" && entry.game_slug && (
                      <Link
                        href={`/item/${encodeURIComponent(entry.game_slug)}`}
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
              nextPage={history.data?.next_page}
              onPageChange={setPage}
            />
          </section>
        </details>
      )}
    </div>
  );
}

function ImportForm({
  sources,
  onConfirmed,
  inStudio,
}: {
  sources: ImportSource[];
  onConfirmed: (result: Confirmation) => Promise<void>;
  inStudio: boolean;
}) {
  const { t } = useI18n();
  const form = useExternalGameImport(sources, onConfirmed);
  const {
    preview,
    updating,
    input,
    edition,
    setEdition,
    busy,
    error,
    confirm,
    change,
    submit,
  } = form;
  const previewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (preview) previewHeading.current?.focus();
  }, [preview]);
  if (preview)
    return (
      <section aria-labelledby="itch-preview" className={css.preview}>
        <h2
          ref={previewHeading}
          tabIndex={-1}
          id="itch-preview"
          className="text-xl font-bold"
        >
          {t("Private preview")}
        </h2>
        <ItchMetadataPreview metadata={preview.metadata} />
        <p className="break-all text-sm text-white/65">{input}</p>
        <label className="block font-bold">
          {t("Edition on itch.io")}
          <select
            required
            className={css.edition}
            disabled={busy}
            value={edition}
            onChange={(event) =>
              setEdition(
                event.target.value === "demo"
                  ? "demo"
                  : event.target.value === "full"
                    ? "full"
                    : "",
              )
            }
          >
            <option disabled value="">
              {t("Select an edition")}
            </option>
            <option value="demo">{t("Demo")}</option>
            <option value="full">{t("Full game")}</option>
          </select>
        </label>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={css.primary}
            disabled={
              busy || !edition || preview.metadata.classification === "other"
            }
            onClick={confirm}
          >
            {busy
              ? t("Sending...")
              : updating
                ? t("Submit update for review")
                : t("Confirm import")}
          </button>
          <button
            type="button"
            className={css.textButton}
            disabled={busy}
            onClick={() => {
              change(input);
            }}
          >
            {updating ? t("Back") : t("Change project link")}
          </button>
        </div>

        {error && (
          <p role="alert" className={css.error}>
            {error}
          </p>
        )}
      </section>
    );
  if (updating)
    return (
      <form onSubmit={submit} className={css.preview}>
        <p className="break-all">{input}</p>
        {error && (
          <p role="alert" className={css.error}>
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className={css.primary}>
          {busy ? t("Loading...") : t("Preview update")}
        </button>
      </form>
    );
  return (
    <>
      <ExternalImportReferenceForm sources={sources} form={form} />
      <div className={css.note}>
        <Info size={17} aria-hidden="true" />
        <div>
          <p>
            {form.reference?.source === "itch"
              ? t(
                  "You can check the project and choose the edition before submitting it for review.",
                )
              : t(
                  "Importing a game does not grant ownership or link it to a Studio.",
                )}
          </p>
          {inStudio && (
            <Link href="/studio/ownership-claims">
              {t("Claim ownership")} <ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
