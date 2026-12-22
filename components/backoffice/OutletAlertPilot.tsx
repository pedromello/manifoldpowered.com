import { useState } from "react";
import useSWR from "swr";
import { useI18n } from "lib/i18n";
import { selectionRequest } from "lib/selection-client";

export function OutletAlertPilot({ slug }: { slug: string }) {
  const { t } = useI18n();
  const url = `/api/v1/backoffice/stores/${encodeURIComponent(slug)}/alerts`;
  const { data, mutate, error } = useSWR<{ enabled: boolean }>(
    url,
    selectionRequest,
  );
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function toggle() {
    if (!data || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await mutate(
        selectionRequest<{ enabled: boolean }>(url, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: !data.enabled }),
        }),
        { revalidate: false },
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="space-y-2 border-y border-white/10 py-4 text-sm">
      <h2 className="font-bold">{t("Selection email pilot")}</h2>
      <p className="text-white/60">
        {t(
          "Up to two Outlets. Disabling pauses subscriptions and cancels queued alerts.",
        )}
      </p>
      {data && (
        <button
          className="min-h-10 rounded-xl border border-white/15 px-4 font-semibold hover:border-violet-400 disabled:opacity-50"
          disabled={saving}
          type="button"
          aria-pressed={data.enabled}
          onClick={toggle}
        >
          {t(data.enabled ? "Disable pilot" : "Enable pilot")}
        </button>
      )}
      {(error || failed) && (
        <p role="alert" className="text-rose-300">
          {t("Check permissions and pilot availability.")}
        </p>
      )}
    </section>
  );
}
