import Link from "next/link";
import { useRouter } from "next/router";
import { ArrowLeft } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from "react";
import useSWR from "swr";
import { Pagination } from "components/Pagination";
import { ItchReceiptPanel } from "components/store/ItchReceiptPanel";
import { ItchMetadataPreview } from "components/store/ItchMetadataPreview";
import { ExternalImportReferenceForm } from "components/store/ExternalImportReferenceForm";
import { parseItchProjectUrl } from "lib/itch";
import { ExternalImportLayout } from "components/store/ExternalImportLayout";
import { StoreHomeLayout } from "components/store/StoreHomeLayout";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";
import {
  itchReceiptSchema,
  itchPreviewResultSchema,
  type ItchPreviewResult,
  type ItchReceipt,
} from "contracts/itch-submissions";

const endpoint = "/api/v1/items/games/itch-import";
const inputClass =
  "mt-2 w-full rounded-xl border border-white/20 bg-black/20 p-3 text-sm text-white";
const buttonClass =
  "rounded-xl bg-violet-500 px-4 py-3 font-bold text-white disabled:opacity-50";

export default function ItchImportPage() {
  const { t } = useI18n();
  const router = useRouter();
  const viewingReceipt = router.query.receipt !== undefined;
  const updating = router.query.refresh !== undefined;
  const title = updating ? t("Update from itch.io") : t("Import from itch.io");
  return (
    <ExternalImportLayout
      permission="import:itch_game"
      title={title}
      heading={title}
      navigation={
        !viewingReceipt && (
          <Link
            href="/store"
            className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-violet-300 hover:text-violet-200"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {t("Back to Manifold")}
          </Link>
        )
      }
      description={
        viewingReceipt
          ? undefined
          : updating
            ? t(
                "Preview the latest project details. The current game stays public until moderation approves the update.",
              )
            : t(
                "Paste the itch.io project link to preview its details and select the edition for the catalog.",
              )
      }
    >
      {(userId) => <ItchSubmissions key={userId} userId={userId} />}
    </ExternalImportLayout>
  );
}

ItchImportPage.getLayout = function getLayout(page: ReactElement) {
  return <StoreHomeLayout>{page}</StoreHomeLayout>;
};

type ReceiptPage = { submissions: ItchReceipt[]; next_page?: number };
type Confirmation = { receipt: ItchReceipt; created: boolean };

function ItchSubmissions({ userId }: { userId: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const query = router.query.receipt;
  const parsedId = itchReceiptSchema.shape.id.safeParse(query);
  const selectedId = parsedId.success ? parsedId.data : null;
  const history = useSWR<ReceiptPage>(
    [`${endpoint}?page=${page}`, userId],
    ([path]: [string, string]) => fetchJson(path),
  );
  const selected = useSWR<ReceiptPage>(
    selectedId ? [`${endpoint}?receipt_id=${selectedId}`, userId] : null,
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
    if (confirmation && page === 1) void refreshHistory();
  }, [confirmation, page, refreshHistory]);

  async function onConfirmed(result: Confirmation) {
    setConfirmation(result);
    setPage(1);
    await router.replace(
      { pathname: router.pathname, query: { receipt: result.receipt.id } },
      undefined,
      { shallow: true, scroll: false },
    );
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
            <Link href="/store" className={buttonClass}>
              {t("Home")}
            </Link>
            <Link
              href={router.pathname}
              shallow
              scroll={false}
              onClick={() => setConfirmation(null)}
              className="rounded-xl border border-white/20 px-4 py-3 font-bold text-violet-200"
            >
              {t("Import another")}
            </Link>
          </div>
        </>
      ) : (
        <ProjectImportForm key={router.asPath} onConfirmed={onConfirmed} />
      )}
      <section
        aria-labelledby="itch-history"
        className="space-y-3 border-t border-white/15 pt-5"
      >
        <h2 id="itch-history" className="text-xl font-bold">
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
                  href={{
                    pathname: router.pathname,
                    query: { receipt: entry.id },
                  }}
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
    </div>
  );
}

function ProjectImportForm({
  onConfirmed,
}: {
  onConfirmed: (result: Confirmation) => Promise<void>;
}) {
  const { t, translateError } = useI18n();
  const { query } = useRouter();
  const updating = query.refresh !== undefined;
  const [url, setUrl] = useState(
    updating && typeof query.url === "string"
      ? (parseItchProjectUrl(query.url) ?? "")
      : "",
  );
  const [edition, setEdition] = useState<"demo" | "full" | "">("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [preview, setPreview] = useState<ItchPreviewResult | null>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (preview) previewHeading.current?.focus();
  }, [preview]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const canonical = parseItchProjectUrl(url);
    if (!canonical) {
      setError(
        t(
          "Enter a public itch.io project URL, such as https://creator.itch.io/game.",
        ),
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(endpoint + "/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_url: canonical }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        if (!controller.signal.aborted)
          setError(
            translateError(
              body?.message,
              "Could not load this itch.io project.",
            ),
          );
        return;
      }
      const snapshot = itchPreviewResultSchema.parse(await response.json());
      if (!controller.signal.aborted) {
        setUrl(canonical);
        setEdition(
          updating && (query.edition === "demo" || query.edition === "full")
            ? query.edition
            : (snapshot.metadata.edition ?? ""),
        );
        setPreview(snapshot);
      }
    } catch {
      if (!controller.signal.aborted)
        setError(t("Could not load this itch.io project."));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  async function confirm() {
    if (
      !preview ||
      busy ||
      !edition ||
      preview.metadata.classification === "other"
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          preview_id: preview.preview_id,
          edition,
          refresh_game_id: query.refresh,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        if (!controller.signal.aborted)
          setError(
            translateError(
              failure?.message,
              "Could not submit this project for review.",
            ),
          );
        return;
      }
      const receipt = itchReceiptSchema.parse(await response.json());
      if (!controller.signal.aborted)
        await onConfirmed({ receipt, created: response.status === 201 });
    } catch {
      if (!controller.signal.aborted)
        setError(t("Could not submit this project for review."));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <div className="space-y-6">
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
          <ItchMetadataPreview metadata={preview.metadata} />
          <p className="break-all text-sm text-white/65">{url}</p>
          <label className="block font-bold">
            {t("Edition on itch.io")}
            <select
              required
              className={inputClass}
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
              className={buttonClass}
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
              className="rounded-xl px-4 py-3 text-violet-200 underline"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setError(null);
              }}
            >
              {updating ? t("Back") : t("Change project link")}
            </button>
          </div>
        </section>
      ) : updating ? (
        <form onSubmit={showPreview} className="space-y-4">
          <p className="break-all text-sm">{url}</p>
          {error && (
            <p role="alert" className="text-rose-300">
              {error}
            </p>
          )}
          <button className={buttonClass} disabled={busy} type="submit">
            {busy ? t("Loading...") : t("Preview update")}
          </button>
        </form>
      ) : (
        <ExternalImportReferenceForm
          label={t("itch.io project URL")}
          type="url"
          placeholder="https://creator.itch.io/game"
          value={url}
          onChange={(value) => {
            if (request.current) {
              request.current.abort();
              request.current = null;
              setBusy(false);
            }
            setError(null);
            setUrl(value);
          }}
          onSubmit={showPreview}
          busy={busy}
          submitLabel={busy ? t("Loading...") : t("Preview project")}
          error={error}
        />
      )}
      {preview && error && (
        <p role="alert" className="text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
