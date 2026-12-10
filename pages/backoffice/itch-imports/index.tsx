import Head from "next/head";
import {
  useCallback,
  useState,
  type FormEvent,
  type ReactElement,
} from "react";
import useSWR, { useSWRConfig } from "swr";
import { Pagination } from "components/Pagination";
import { ItchMetadataPreview } from "components/store/ItchMetadataPreview";
import {
  BackofficeLayout,
  useBackofficeAccess,
} from "components/backoffice/BackofficeLayout";
import {
  hasItchListingEvidence,
  isItchMetadataFresh,
  itchReviewInputSchema,
  type ItchReviewInput,
  type ItchReviewItem,
} from "contracts/itch-submissions";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";

interface Queue {
  submissions: ItchReviewItem[];
  next_page?: number;
}

type Decision = ItchReviewInput["decision"];

const endpoint = "/api/v1/backoffice/itch-submissions";
const field =
  "mt-1 block w-full rounded-lg border border-white/20 bg-[#100c17] px-3 py-2 text-sm";
const button =
  "rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50";

export default function ItchSubmissionsPage() {
  const { t } = useI18n();
  const { user } = useBackofficeAccess();
  const canReview = user?.features.includes("review:itch_submission:any");
  const [page, setPage] = useState(1);
  const { mutate } = useSWRConfig();
  const { data, error, isLoading } = useSWR(
    canReview ? ([endpoint, page, user.id] as const) : null,
    ([path, pageNumber]) => fetchJson<Queue>(`${path}?page=${pageNumber}`),
    {
      shouldRetryOnError: false,
      onSuccess(queue) {
        if (page > 1 && queue.submissions.length === 0) {
          setPage((current) => (current === page ? page - 1 : current));
        }
      },
    },
  );
  const [result, setResult] = useState<Decision | null>(null);

  async function complete(decision: Decision) {
    setResult(decision);
    await mutate(
      (key) => Array.isArray(key) && key[0] === endpoint && key[2] === user.id,
    );
  }

  return (
    <>
      <Head>
        <title>{t("itch.io submissions")} | Manifold</title>
      </Head>
      <h1 className="text-3xl font-black">{t("itch.io submissions")}</h1>
      <p role="status" className="mt-2 text-sm text-emerald-200">
        {result === "approve" && t("Catalog link published.")}
        {result === "reject" && t("Submission rejected.")}
        {result === "refresh" && t("Source preview refreshed.")}
      </p>
      {!canReview ? (
        <p>{t("You need review permission to open this queue.")}</p>
      ) : isLoading ? (
        <p role="status">{t("Loading...")}</p>
      ) : error ? (
        <p role="alert" className="text-rose-300">
          {t("Could not load itch.io submissions.")}
        </p>
      ) : data?.submissions.length ? (
        <div className="mt-6 space-y-4">
          {data.submissions.map((item) => (
            <Submission
              key={`${item.id}:${item.metadata?.captured_at}:${item.metadata?.cover_url}`}
              item={item}
              onComplete={complete}
            />
          ))}
        </div>
      ) : (
        <p>{t("No itch.io submissions are pending review.")}</p>
      )}
      {canReview && data && !error && (
        <Pagination
          page={page}
          nextPage={data.next_page}
          onPageChange={setPage}
        />
      )}
    </>
  );
}

ItchSubmissionsPage.getLayout = function getLayout(page: ReactElement) {
  return <BackofficeLayout>{page}</BackofficeLayout>;
};

function Submission({
  item,
  onComplete,
}: {
  item: ItchReviewItem;
  onComplete: (decision: Decision) => Promise<void>;
}) {
  const { t, translateError } = useI18n();
  const [decision, setDecision] = useState<"approve" | "reject">("approve");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const metadata =
    item.metadata?.project_url === item.project_url ? item.metadata : null;
  const [currentCover, setCurrentCover] = useState({
    url: metadata?.cover_url ?? "",
  });
  const [confirmedCover, setConfirmedCover] = useState({
    selection: currentCover,
    loaded: false,
  });
  const coverLoaded =
    confirmedCover.selection === currentCover && confirmedCover.loaded;
  // A reviewer can reselect the same URL while an earlier image is still loading.
  const onCoverStatus = useCallback(
    (url: string, loaded: boolean) => {
      setConfirmedCover((checked) =>
        checked.selection === currentCover &&
        url === currentCover.url &&
        checked.loaded !== loaded
          ? { selection: currentCover, loaded }
          : checked,
      );
    },
    [currentCover],
  );
  const summary = metadata?.summary?.replace(/\s+/g, " ").trim() ?? "";
  const fresh = metadata && isItchMetadataFresh(metadata);
  const listed = metadata && hasItchListingEvidence(metadata);
  const blocked = !fresh || !listed || metadata?.classification !== "game";
  const sourceProblem = !metadata
    ? t("This submission has no verified source preview.")
    : !fresh
      ? t("This preview has expired. Refresh the source before reviewing it.")
      : metadata.discovery === "verified" && !listed
        ? t(
            "Public listing could not be verified. The submission remains private.",
          )
        : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (decision === "approve" && (blocked || !coverLoaded))) return;
    const fields = new FormData(event.currentTarget);
    if (decision === "approve" && fields.get("cover_url") !== currentCover.url)
      return;
    for (const optionalField of ["target_game_slug", "rights_note"]) {
      if (!String(fields.get(optionalField) ?? "").trim()) {
        fields.delete(optionalField);
      }
    }
    const parsed = itchReviewInputSchema.safeParse({
      ...Object.fromEntries(fields),
      decision,
    });
    if (!parsed.success) {
      const name = String(parsed.error.issues[0]?.path[0] ?? "");
      const control = event.currentTarget.elements.namedItem(name);
      if (control instanceof HTMLElement) {
        control.closest("details")?.setAttribute("open", "");
        control.focus();
      }
      setError(
        name === "cover_url"
          ? t("Use an itch.io image CDN cover URL.")
          : t("Check the review fields before submitting."),
      );
      return;
    }
    await sendDecision(parsed.data);
  }

  async function sendDecision(input: ItchReviewInput) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${endpoint}/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        setError(
          translateError(failure?.message, "Could not save the review."),
        );
        return;
      }
      await onComplete(input.decision);
    } catch {
      setError(t("Could not save the review."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-5">
      <h2 className="break-words text-xl font-bold">{item.title}</h2>
      <a
        href={item.project_url}
        target="_blank"
        rel="noreferrer"
        className="block break-all text-sm text-violet-300 underline"
      >
        {item.project_url}
      </a>
      {item.suggested_game_slug && (
        <p className="text-sm text-white/70">
          {t("Suggested catalog game")} · {item.suggested_game_slug}
        </p>
      )}
      {item.linked_game_slug && (
        <p className="text-sm text-white/70">
          {t("Linked catalog game")} · {item.linked_game_slug}
        </p>
      )}
      {metadata && (
        <ItchMetadataPreview
          metadata={metadata}
          coverUrl={currentCover.url}
          onCoverStatus={onCoverStatus}
        />
      )}
      <form
        key={`${decision}-${metadata?.captured_at ?? ""}`}
        onSubmit={submit}
      >
        <fieldset
          disabled={busy}
          className="space-y-4 border-t border-white/10 pt-4 text-sm"
        >
          {decision === "approve" && blocked && (
            <>
              {sourceProblem && (
                <p className="text-amber-200">{sourceProblem}</p>
              )}
              <button
                className={button}
                type="button"
                onClick={() => void sendDecision({ decision: "refresh" })}
              >
                {t("Refresh source preview")}
              </button>
            </>
          )}
          {decision === "approve" && !blocked && metadata && (
            <>
              <label className="block">
                {t("Edition on itch.io")}
                <select
                  className={field}
                  name="edition"
                  required
                  defaultValue={item.edition ?? metadata.edition ?? ""}
                >
                  <option disabled value="">
                    {t("Select an edition")}
                  </option>
                  <option value="demo">{t("Demo")}</option>
                  <option value="full">{t("Full game")}</option>
                </select>
              </label>
              <details
                className="space-y-4"
                open={
                  !summary ||
                  summary.length > 300 ||
                  !metadata.cover_url ||
                  undefined
                }
              >
                <summary className="cursor-pointer font-semibold">
                  {t("Edit catalog fields")}
                </summary>
                <label className="block">
                  {t("Reviewed title")}
                  <input
                    className={field}
                    name="title"
                    required
                    maxLength={255}
                    defaultValue={metadata.title ?? item.title}
                  />
                </label>
                <label className="block">
                  {t("Description")}
                  <textarea
                    className={field}
                    name="description"
                    required
                    rows={4}
                    maxLength={300}
                    aria-describedby={`description-${item.id}`}
                    defaultValue={summary}
                  />
                  <span className="text-white/65" id={`description-${item.id}`}>
                    {t(
                      "Catalog descriptions are one line, up to 300 characters.",
                    )}
                  </span>
                </label>
                <label className="block">
                  {t("Description source")}
                  <select
                    className={field}
                    name="description_origin"
                    defaultValue={summary ? "source" : "editorial"}
                  >
                    <option value="source">
                      {t("Source description or adaptation")}
                    </option>
                    <option value="editorial">
                      {t("Original editorial text")}
                    </option>
                  </select>
                </label>
                <label className="block">
                  {t("Cover image URL")}
                  <input
                    type="url"
                    className={field}
                    name="cover_url"
                    required
                    maxLength={2048}
                    value={currentCover.url}
                    onChange={(event) => {
                      const selection = { url: event.target.value };
                      setCurrentCover(selection);
                      setConfirmedCover({ selection, loaded: false });
                    }}
                  />
                </label>
                <label className="block">
                  {t("Existing catalog game slug (optional)")}
                  <input
                    className={field}
                    name="target_game_slug"
                    defaultValue={item.linked_game_slug ?? ""}
                    readOnly={Boolean(item.linked_game_slug)}
                    maxLength={255}
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby={`target-${item.id}`}
                  />
                </label>
                <p className="text-white/65" id={`target-${item.id}`}>
                  {item.linked_game_slug
                    ? t("Approval updates this linked catalog entry.")
                    : t(
                        "Enter the matching catalog game to link this edition. Leave blank to create a catalog entry.",
                      )}
                </p>
              </details>
              <label className="block">
                {t("Permission to reuse the cover and source text")}
                <select
                  className={field}
                  name="reuse_basis"
                  required
                  defaultValue=""
                >
                  <option disabled value="">
                    {t("Select permission")}
                  </option>
                  <option value="creator_permission">
                    {t("Creator permission")}
                  </option>
                  <option value="license">{t("Reuse license")}</option>
                </select>
              </label>
              <label className="block">
                {t("Permission or license reference (optional)")}
                <input className={field} name="rights_note" maxLength={1000} />
              </label>
            </>
          )}
          {decision === "reject" && (
            <label className="block">
              {t("Rejection reason")}
              <textarea
                className={field}
                required
                name="reason"
                rows={3}
                maxLength={1000}
              />
            </label>
          )}
          {error && (
            <p className="text-rose-300" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={button}
              onClick={() => {
                setError(null);
                setDecision(decision === "approve" ? "reject" : "approve");
              }}
            >
              {decision === "approve" ? t("Reject") : t("Leave pending")}
            </button>
            <button
              type="submit"
              disabled={decision === "approve" && (blocked || !coverLoaded)}
              className={
                button +
                (decision === "approve" ? " bg-violet-500" : " bg-rose-600")
              }
            >
              {decision === "approve"
                ? t("Publish catalog link")
                : t("Confirm rejection")}
            </button>
          </div>
        </fieldset>
      </form>
    </article>
  );
}
