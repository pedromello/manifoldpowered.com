import { useCallback, useState, type FormEvent } from "react";
import { ExternalLink } from "lucide-react";
import { parseItchProjectUrl } from "lib/itch";
import useSWR from "swr";
import { ItchMetadataPreview } from "components/store/ItchMetadataPreview";
import {
  itchReviewInputSchema,
  type ItchReviewItem,
  type ItchReviewInput,
} from "contracts/itch-submissions";
import { fetchJson } from "lib/api-client";
import { useI18n } from "lib/i18n";

const endpoint = "/api/v1/backoffice/itch-submissions";
const field =
  "mt-1 block w-full rounded-lg border border-white/20 bg-[#100c17] px-3 py-2 text-sm";
const button =
  "rounded-lg border border-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-50";

export function ItchGameReview({
  id,
  userId,
  onApproved,
}: {
  id: string;
  userId: string;
  onApproved: () => void;
}) {
  const { t } = useI18n();
  const { data, error, mutate } = useSWR(
    [`${endpoint}/${id}`, userId],
    ([url]: [string, string]) => fetchJson<ItchReviewItem>(url),
    { shouldRetryOnError: false },
  );
  if (error)
    return <p role="alert">{t("Could not load itch.io submissions.")}</p>;
  if (!data) return <p role="status">{t("Loading...")}</p>;
  return (
    <ReviewForm
      key={`${id}:${data.metadata?.captured_at}`}
      item={data}
      onApproved={onApproved}
      onRefresh={() => mutate()}
    />
  );
}

function ReviewForm({
  item,
  onApproved,
  onRefresh,
}: {
  item: ItchReviewItem;
  onApproved: () => void;
  onRefresh: () => Promise<unknown>;
}) {
  const { t, translateError } = useI18n();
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
  const blocked = Boolean(
    item.legacy_target ||
    item.needs_source_refresh ||
    metadata?.classification !== "game",
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || blocked || !coverLoaded) return;
    const fields = new FormData(event.currentTarget);
    const parsed = itchReviewInputSchema.safeParse({
      ...Object.fromEntries(fields),
      decision: "approve",
      include_gallery: fields.has("include_gallery") || undefined,
      include_source_body: fields.has("include_source_body") || undefined,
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
      if (input.decision === "refresh") await onRefresh();
      else onApproved();
    } catch {
      setError(t("Could not save the review."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {item.is_refresh && (
        <p className="font-bold text-violet-200">
          {t("Catalog update · {slug}", {
            slug: item.linked_game_slug ?? item.title,
          })}
        </p>
      )}
      {parseItchProjectUrl(item.project_url) === item.project_url && (
        <a
          href={item.project_url}
          target="_blank"
          rel="noopener noreferrer"
          className="block rounded-lg border border-violet-400/40 px-3 py-2 text-violet-200 hover:bg-violet-400/10 focus-visible:outline"
        >
          <span className="flex items-center gap-2 font-semibold">
            {t("Open on itch.io")} <ExternalLink size={15} aria-hidden />
          </span>
          <span className="select-text break-all text-sm underline">
            {item.project_url}
          </span>
        </a>
      )}
      {metadata && !blocked && (
        <label className="block">
          {t("Edition on itch.io")}
          <select
            className={field}
            name="edition"
            form={`approval-${item.id}`}
            disabled={busy}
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
      )}
      {metadata && (
        <ItchMetadataPreview
          metadata={metadata}
          coverUrl={currentCover.url}
          onCoverStatus={onCoverStatus}
        />
      )}
      <form
        id={`approval-${item.id}`}
        key={metadata?.captured_at}
        onSubmit={submit}
      >
        <fieldset
          disabled={busy}
          className="space-y-4 border-t border-white/10 pt-4 text-sm"
        >
          {item.legacy_target ? (
            <p className="text-amber-200">
              {t(
                "This older submission targets an existing game. You can keep it pending or reject it.",
              )}
            </p>
          ) : blocked ? (
            <>
              <p className="text-amber-200">
                {t(
                  "Refresh the project page to confirm that it is an accessible game.",
                )}
              </p>
              <button
                className={button}
                type="button"
                onClick={() => void sendDecision({ decision: "refresh" })}
              >
                {t("Refresh source preview")}
              </button>
            </>
          ) : (
            metadata && (
              <>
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
                    <span
                      className="text-white/65"
                      id={`description-${item.id}`}
                    >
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
                {metadata.gallery && (
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      name="include_gallery"
                      className="mt-1"
                    />
                    {t(
                      "I have permission to include the project gallery in the catalog.",
                    )}
                  </label>
                )}
                {Boolean(metadata.rich_description?.length) && (
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      name="include_source_body"
                      className="mt-1"
                    />
                    {t(
                      "I have permission to publish the full project description and its inline images. Include them in the catalog.",
                    )}
                  </label>
                )}
                <label className="block">
                  {t("Permission or license reference (optional)")}
                  <input
                    className={field}
                    name="rights_note"
                    maxLength={1000}
                  />
                </label>
              </>
            )
          )}
          {error && (
            <p className="text-rose-300" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={blocked || !coverLoaded}
            className={button + " bg-violet-500"}
          >
            {item.is_refresh ? t("Approve update") : t("Approve game")}
          </button>
        </fieldset>
      </form>
    </div>
  );
}
