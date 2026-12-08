import { useState, type ReactNode } from "react";
import type {
  ManualGiftOrderDetails,
  ManualGiftOrderRequest,
} from "contracts/gift-card-manual";
import type { GiftCardAdminOrder } from "models/gift_card_operations";
import { useI18n } from "lib/i18n";

const buttonClass =
  "rounded-lg border border-slate-400/60 px-3 py-2 text-sm font-semibold text-slate-100 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300 disabled:opacity-40";

export function ManualGiftOrderPanel({
  order,
  onUpdate,
  children,
}: {
  order: GiftCardAdminOrder;
  onUpdate: () => Promise<unknown>;
  children?: ReactNode;
}) {
  const { t, translateError } = useI18n();
  const [details, setDetails] = useState<ManualGiftOrderDetails | null>(null);
  const [reference, setReference] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [releaseConfirmed, setReleaseConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = order.id;
  const submitted = order.manual_delivery === "submitted";
  const reserved =
    order.manual_delivery === "reserved" || Boolean(details && !submitted);

  async function request(input: ManualGiftOrderRequest) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/backoffice/gift-cards/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.message);
      if (input.action === "take-over" || input.action === "details")
        setDetails(data);
      else {
        setDetails(null);
        setReference("");
        setConfirmed(false);
        setReleaseConfirmed(false);
      }
      if (input.action !== "details") await onUpdate();
    } catch (cause) {
      setError(
        translateError(
          cause instanceof Error ? cause.message : undefined,
          "The operation could not be completed.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  const canTakeOver = order.can_take_over && !reserved;

  return (
    <section
      className="space-y-3"
      aria-label={t("Manual gift card delivery")}
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-start gap-2">
        {children}
        {canTakeOver && (
          <button
            type="button"
            disabled={busy}
            className={buttonClass}
            aria-describedby={`gift-card-take-over-${id}`}
            onClick={() => void request({ action: "take-over", order_id: id })}
          >
            {t("Take over delivery")}
          </button>
        )}
      </div>
      {canTakeOver && (
        <p id={`gift-card-take-over-${id}`} className="text-sm text-slate-300">
          {t("Taking over pauses automatic delivery for this order.")}
        </p>
      )}
      {(reserved || submitted) && (
        <h3 className="font-semibold">{t("Manual gift card delivery")}</h3>
      )}
      {reserved && (
        <>
          {details ? (
            <div className="space-y-2 rounded-lg border border-white/10 bg-black/20 p-3 text-sm">
              {details.check_existing_submission && (
                <p className="text-amber-200">
                  {t(
                    "Check this order ID with the provider before creating another order.",
                  )}
                </p>
              )}
              <dl className="grid gap-2 sm:grid-cols-2">
                {[
                  ["Order ID", details.order_id],
                  ["Provider SKU", details.sku],
                  ["Recipient", details.name],
                  ["Delivery email", details.email],
                  ...(details.document
                    ? [["CPF / CNPJ", details.document]]
                    : []),
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-slate-300">{t(label)}</dt>
                    <dd className="break-all select-all">{value}</dd>
                  </div>
                ))}
              </dl>
              <button
                type="button"
                className={buttonClass}
                onClick={() => setDetails(null)}
              >
                {t("Hide manual delivery details")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              className={buttonClass}
              onClick={() => void request({ action: "details", order_id: id })}
            >
              {t("Show manual delivery details")}
            </button>
          )}
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (confirmed && reference.trim())
                void request({
                  action: "record-submission",
                  order_id: id,
                  reference,
                  confirmed: true,
                });
            }}
          >
            <label className="block text-sm">
              <span className="mb-1 block">
                {t("Gift card provider reference")}
              </span>
              <input
                required
                maxLength={120}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                className="w-full max-w-sm rounded-lg border border-white/20 bg-black/20 px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                required
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              {t("I confirmed this order in the provider dashboard.")}
            </label>
            <button
              disabled={busy || !confirmed || !reference.trim()}
              className={buttonClass}
            >
              {t("Record provider submission")}
            </button>
          </form>
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (releaseConfirmed)
                void request({
                  action: "release",
                  order_id: id,
                  confirmed: true,
                });
            }}
          >
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                required
                checked={releaseConfirmed}
                onChange={(event) => setReleaseConfirmed(event.target.checked)}
              />
              {t(
                "I verified that the provider has no order for this purchase.",
              )}
            </label>
            <button
              disabled={busy || !releaseConfirmed}
              className={buttonClass}
            >
              {t("Return to automatic delivery")}
            </button>
          </form>
        </>
      )}
      {submitted && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (confirmed)
              void request({
                action: "confirm-delivery",
                order_id: id,
                confirmed: true,
              });
          }}
        >
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            {t("The provider confirmed that the email was sent.")}
          </label>
          <button disabled={busy || !confirmed} className={buttonClass}>
            {t("Mark email as sent")}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
    </section>
  );
}
