import { BellOff, BellRing, Loader2 } from "lucide-react";
import { useState } from "react";
import useSWR from "swr";
import { useI18n } from "lib/i18n";
import { selectionRequest } from "lib/selection-client";

type Preference = { available: boolean; enabled: boolean };

export function OutletBell({
  userId,
  slug,
  shape,
}: {
  userId: string;
  slug: string;
  shape: string;
}) {
  const { t } = useI18n();
  const url = `/api/v1/stores/${encodeURIComponent(slug)}/alerts`;
  const { data, mutate, error } = useSWR<Preference>(
    [url, userId],
    () => selectionRequest<Preference>(url),
    { dedupingInterval: 0 },
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  if (error && !data)
    return (
      <button
        type="button"
        onClick={() => void mutate()}
        className="min-h-10 text-xs text-sf-muted"
      >
        {t("Retry email alerts")}
      </button>
    );
  if (!data?.available) return null;
  const enabled = data.enabled;
  const Icon = saving ? Loader2 : enabled ? BellRing : BellOff;
  async function toggle() {
    if (saving) return;
    setSaving(true);
    setMessage("");
    try {
      const result = await mutate(
        selectionRequest<Preference>(url, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: !enabled }),
        }),
        { revalidate: false },
      );
      setMessage(
        result?.enabled
          ? "Email alerts are on."
          : "Alerts off. You still follow this Outlet.",
      );
    } catch {
      setMessage("Could not update alerts. Try again.");
      void mutate();
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        data-storefront="outlet-alerts"
        aria-pressed={enabled}
        aria-label={t(
          enabled ? "Turn off email alerts" : "Turn on email alerts",
        )}
        disabled={saving}
        onClick={toggle}
        className={`inline-flex min-h-10 items-center gap-2 border px-4 py-2 text-xs font-black uppercase tracking-wider transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent disabled:opacity-70 ${shape} ${enabled ? "border-sf-accent bg-sf-accent text-sf-accent-fg" : "border-sf-border bg-sf-surface text-sf-fg hover:border-sf-accent"}`}
      >
        <Icon
          size={15}
          aria-hidden="true"
          className={saving ? "animate-spin" : ""}
        />
        {t(enabled ? "Alerts on" : "Turn on email alerts")}
      </button>
      {message && (
        <span role="status" className="max-w-56 text-xs text-sf-muted">
          {t(message)}
        </span>
      )}
    </div>
  );
}
