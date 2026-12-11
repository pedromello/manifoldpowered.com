import Link from "next/link";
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
import { ItchMetadataPreview } from "components/store/ItchMetadataPreview";
import { ExternalImportReferenceForm } from "components/store/ExternalImportReferenceForm";
import { parseItchProjectUrl } from "lib/itch";
import { ExternalImportLayout } from "components/store/ExternalImportLayout";
import { StoreHomeLayout } from "components/store/StoreHomeLayout";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";
import {
  itchSubmissionInputSchema,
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
  return (
    <ExternalImportLayout
      permission="import:itch_game"
      title={t("Import from itch.io")}
      heading={t("Import from itch.io")}
      navigation={
        <Link
          href="/store"
          className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-violet-300 hover:text-violet-200"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t("Back to Manifold")}
        </Link>
      }
      description={t(
        "Paste the itch.io project link to preview its details and select the edition for the catalog.",
      )}
    >
      {(userId) => <ItchSubmissionForm key={userId} userId={userId} />}
    </ExternalImportLayout>
  );
}

ItchImportPage.getLayout = function getLayout(page: ReactElement) {
  return <StoreHomeLayout>{page}</StoreHomeLayout>;
};

function ItchSubmissionForm({ userId }: { userId: string }) {
  const { t, translateError } = useI18n();
  const [url, setUrl] = useState("");
  const [edition, setEdition] = useState<"demo" | "full" | "">("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [target, setTarget] = useState("");
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<ItchPreviewResult | null>(null);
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

  async function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setNotice(null);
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
        setEdition(snapshot.metadata.edition ?? "");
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
    const result = itchSubmissionInputSchema.safeParse({
      preview_id: preview.preview_id,
      edition,
      ...(target.trim() && { suggested_game_slug: target.trim() }),
    });
    if (!result.success) {
      setError(t("Enter the existing game's slug from its Manifold URL."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result.data),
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
      setEdition("");
      setUrl("");
      setTarget("");
    } catch {
      setError(t("Could not submit this project for review."));
    } finally {
      setBusy(false);
    }
  }

  function receiptMessage(receipt: ItchReceipt, created: boolean) {
    if (receipt.kind === "enrichment") {
      if (receipt.status === "PENDING") {
        return created
          ? t(
              "The game already has a public catalog entry. Your proposed changes are awaiting moderation.",
            )
          : t(
              "An update for this catalog entry is already awaiting moderation.",
            );
      }
      return receipt.status === "APPROVED"
        ? t("Moderation approved the update to this catalog entry.")
        : t("Moderation declined the proposed catalog changes.");
    }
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
          {(notice.receipt.status === "APPROVED" ||
            notice.receipt.kind === "enrichment") &&
            notice.receipt.game_slug && (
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
          <details>
            <summary className="cursor-pointer text-sm text-violet-200">
              {t("Suggest a match in the Manifold catalog")}
            </summary>
            <label className="mt-2 block text-sm font-bold">
              {t("Existing Manifold game slug (optional)")}
              <input
                maxLength={255}
                className={inputClass}
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              />
            </label>
          </details>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={buttonClass}
              disabled={
                busy || !edition || preview.metadata.classification === "other"
              }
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
              {t("Change project link")}
            </button>
          </div>
        </section>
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
            setTarget("");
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
                <p>
                  {receipt.kind === "enrichment"
                    ? t("Catalog update · {status}", {
                        status: statuses[receipt.status],
                      })
                    : statuses[receipt.status]}
                </p>
                {(receipt.status === "APPROVED" ||
                  receipt.kind === "enrichment") &&
                  receipt.game_slug && (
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
