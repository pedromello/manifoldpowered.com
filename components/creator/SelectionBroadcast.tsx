import { useState } from "react";
import { Mail } from "lucide-react";
import useSWR from "swr";
import type { AlertPreview, AlertConfirmation } from "contracts/outlet-alerts";
import { useI18n } from "lib/i18n";
import { selectionRequest } from "lib/selection-client";

const messages = {
  empty: "No followers have email alerts on yet.",
  limit: "Weekly limit reached. You can still publish selections.",
  submitted: "This selection has already been sent to Resend.",
  queued: "Alert queued. Only active subscribers will receive it.",
  submitting: "Submission in progress. Do not resend.",
};

export function SelectionBroadcast({
  url,
  busy,
}: {
  url: string;
  busy: boolean;
}) {
  const { t } = useI18n();
  const [review, setReview] = useState<AlertConfirmation | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const { data, mutate, error } = useSWR<AlertPreview>(url, selectionRequest, {
    dedupingInterval: 0,
    refreshInterval: (preview) =>
      preview?.available && ["queued", "submitting"].includes(preview.status)
        ? 15000
        : 0,
  });
  async function confirm() {
    if (!review || sending || busy) return;
    setSending(true);
    setFailed(false);
    try {
      await mutate(
        selectionRequest<AlertPreview>(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(review),
        }),
        { revalidate: false },
      );
    } catch {
      setFailed(true);
      void mutate();
    } finally {
      setReview(null);
      setSending(false);
    }
  }
  if (error)
    return (
      <button
        type="button"
        className="text-sm text-white/60"
        onClick={() => void mutate()}
      >
        {t("Retry email alerts")}
      </button>
    );
  if (!data?.available) return null;
  const { status, subject, revision, audience } = data;
  const changed =
    review &&
    (review.revision !== revision ||
      review.subject !== subject ||
      review.audience !== audience);
  const secondary =
    "min-h-11 rounded-xl border border-white/15 px-4 font-semibold disabled:opacity-40";
  const primary =
    "min-h-11 rounded-xl bg-violet-600 px-4 font-bold disabled:opacity-40";
  function openPreview() {
    setFailed(false);
    setDismissed(false);
    setReview({ confirm: true, revision, audience, subject });
  }
  if (dismissed && status === "ready")
    return (
      <button
        type="button"
        onClick={openPreview}
        disabled={busy || sending}
        className={secondary}
      >
        {t("Notify subscribers")}
      </button>
    );
  return (
    <section className="space-y-3 rounded-xl border border-white/10 bg-white/[0.025] p-4 text-sm">
      <h3 className="flex items-center gap-2 font-bold">
        <Mail size={16} aria-hidden="true" />
        {t("Selection email")}
      </h3>
      <p className="text-white/65">
        {t(
          "{count} of 2 alerts left for this Outlet this week. Resets Monday, Brasília time.",
          { count: data.remaining },
        )}
      </p>
      {status !== "ready" ? (
        <p role="status" className="text-violet-200">
          {t(messages[status])}
        </p>
      ) : (
        <>
          {(failed || changed) && (
            <p className="text-amber-200" role="alert">
              {t("Review the latest selection and audience before confirming.")}
            </p>
          )}
          {review && !changed ? (
            <div className="space-y-3">
              <p className="font-bold">
                {t("Eligible subscribers: {count}", { count: audience })}
              </p>
              <p className="break-words">
                {t("Subject: {subject}", { subject })}
              </p>
              <div className="space-y-2 break-words rounded-xl border border-white/10 bg-[#0d0913] p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-violet-300">
                  Manifold · {data.outlet}
                </p>
                <h4 className="text-lg font-black">{data.title}</h4>
                <p className="whitespace-pre-wrap text-white/70">
                  {data.description}
                </p>
                <a
                  href={data.path}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block rounded-xl bg-violet-600 px-4 py-3 font-bold"
                >
                  Ver a seleção
                </a>
                <p className="text-xs text-white/60">
                  Você ativou os avisos de {data.outlet} no Manifold.
                </p>
                <p className="text-xs text-white/60">
                  Cancelar avisos desta outlet · Cancelar todos os avisos
                </p>
              </div>
              <p className="text-white/70">
                {t(
                  "This uses one alert. You can only send this selection once.",
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={secondary}
                  disabled={sending}
                  onClick={() => setReview(null)}
                >
                  {t("Back")}
                </button>
                <button
                  type="button"
                  className={primary}
                  disabled={busy || sending}
                  onClick={confirm}
                >
                  {t(sending ? "Submitting…" : "Confirm send")}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={secondary}
                onClick={() => {
                  setReview(null);
                  setDismissed(true);
                }}
              >
                {t("Finish without sending")}
              </button>
              <button
                type="button"
                className={primary}
                disabled={busy || sending}
                onClick={openPreview}
              >
                {t("Notify subscribers")}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
