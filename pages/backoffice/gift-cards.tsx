import Head from "next/head";
import type { GetServerSidePropsContext } from "next";
import { Fragment, useState } from "react";
import useSWR from "swr";
import { Loader2, RefreshCw } from "lucide-react";
import { BackofficeLayout } from "components/backoffice/BackofficeLayout";
import { ManualGiftOrderPanel } from "components/backoffice/ManualGiftOrderPanel";
import { useI18n } from "lib/i18n";
import { formatMoney } from "lib/price";
import type {
  GiftCardAdminOrder,
  GiftCardOperationsSummary,
} from "models/gift_card_operations";

type Report = {
  processed: number;
  succeeded: number;
  failed: number;
  remaining: number;
  last_error: string | null;
};
type Feedback =
  | { key: string; label: string; state: "pending" }
  | { key: string; label: string; state: "complete"; report?: Report }
  | { key: string; label: string; state: "error"; message: string };

function isReport(value: unknown): value is Report {
  if (!value || typeof value !== "object") return false;
  const report = value as Record<string, unknown>;
  return (
    ["processed", "succeeded", "failed", "remaining"].every(
      (key) => Number.isSafeInteger(report[key]) && Number(report[key]) >= 0,
    ) &&
    (report.last_error === null || typeof report.last_error === "string")
  );
}
const paymentLabels: Record<string, string> = {
  UNPAID: "Awaiting payment",
  PENDING: "Awaiting payment",
  PROCESSING: "Payment under review",
  PAID: "Payment confirmed",
  FAILED: "Payment failed",
  CANCELLED: "Payment cancelled",
  REFUNDED: "Payment refunded",
  DISPUTED: "Payment disputed",
};

function deliveryStatus(order: GiftCardAdminOrder) {
  if (order.fulfillment_status === "DELIVERED") return "Delivered by email";
  if (order.fulfillment_status === "CANCELLED") return "Delivery cancelled";
  if (order.fulfillment_status === "REVIEW") return "Delivery needs review";
  if (order.manual_delivery === "reserved")
    return "Manual submission in progress";
  if (order.provider_confirmed) return "Awaiting email delivery";
  if (order.submitted_at) return "Submission awaiting confirmation";
  if (order.issuance_started_at) return "Submitting to gift card provider";
  return order.payment_status === "PAID"
    ? "Ready to send to gift card provider"
    : "Waiting for payment confirmation";
}

function GiftCardOrderProgress({ order }: { order: GiftCardAdminOrder }) {
  const { t, locale } = useI18n();
  const delivered = order.fulfillment_status === "DELIVERED";
  const stages = [
    { label: "Order opened", date: order.created_at, complete: true },
    {
      label: "Payment",
      detail: paymentLabels[order.payment_status] ?? "Payment under review",
      date: order.paid_at,
      complete: order.payment_status === "PAID",
    },
    {
      label: "Gift card provider submission",
      detail: order.provider_confirmed
        ? "Provider confirmed receipt"
        : deliveryStatus(order),
      date: order.issuance_started_at ?? order.submitted_at,
      dateLabel: "First submission attempt",
      complete: order.provider_confirmed,
    },
    {
      label: "Email delivery",
      detail: delivered
        ? "Order completed"
        : order.provider_confirmed ||
            ["REVIEW", "CANCELLED"].includes(order.fulfillment_status)
          ? deliveryStatus(order)
          : "Waiting for provider confirmation",
      date: order.fulfilled_at,
      complete: delivered,
    },
  ];
  return (
    <div className="space-y-3 bg-white/[0.02] p-4">
      <ol
        className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"
        aria-label={t("Order progress")}
      >
        {stages.map(({ label, detail, date, dateLabel, complete }) => (
          <li
            key={label}
            className={`rounded-lg border p-3 ${complete ? "border-emerald-400/35" : "border-white/10"}`}
          >
            <p
              className={`font-semibold ${complete ? "text-emerald-200" : "text-white/90"}`}
            >
              {t(label)}
            </p>
            {detail && <p className="mt-1 text-white/70">{t(detail)}</p>}
            {date && (
              <time
                className="mt-1 block text-xs text-white/60"
                dateTime={date}
              >
                {dateLabel && `${t(dateLabel)}: `}
                {new Date(date).toLocaleString(locale)}
              </time>
            )}
          </li>
        ))}
      </ol>
      {order.payment_environment && (
        <p className="text-xs text-white/65">
          {t("Payment environment")}:{" "}
          {t(
            order.payment_environment === "production"
              ? "Production"
              : "Sandbox",
          )}
        </p>
      )}
      {order.payment_provider && (
        <p className="text-xs text-white/65">
          {t("Payment provider")}:{" "}
          {order.payment_provider === "appmax"
            ? "Appmax"
            : order.payment_provider === "stripe"
              ? "Stripe"
              : order.payment_provider}
          {order.payment_reference &&
            ` · ${t("Payment reference")}: ${order.payment_reference}`}
        </p>
      )}
      {order.provider_reference && (
        <p className="text-xs text-white/65">
          {t("Gift card provider reference")}: {order.provider_reference}
        </p>
      )}
      {order.last_tracking_at && (
        <p className="text-xs text-white/65">
          {t("Last delivery check")}:{" "}
          {new Date(order.last_tracking_at).toLocaleString(locale)}
        </p>
      )}
      {order.last_error && (
        <p className="text-sm text-amber-200">
          {t("Last error")}: {t(order.last_error)}
          {order.provider_error && ` · ${t(order.provider_error)}`}
          {order.provider_http_status &&
            ` (HTTP ${order.provider_http_status})`}
        </p>
      )}
    </div>
  );
}
const actions = [
  {
    action: "sync-catalog",
    label: "Sync catalog",
    description: "Import the current gift card catalog.",
  },
  {
    action: "reconcile-payments",
    label: "Reconcile payments",
    description: "Verify pending payments with the payment service.",
  },
  {
    action: "submit-paid-orders",
    label: "Send paid orders",
    description: "Submit paid gift cards for delivery by email.",
  },
  {
    action: "track-deliveries",
    label: "Track deliveries",
    description: "Check deliveries that are due for an update.",
  },
] as const;

export default function GiftCardOperationsPage({
  manualTracking = false,
  initialOrder = "",
}: {
  manualTracking?: boolean;
  initialOrder?: string;
}) {
  const { t, locale, translateError } = useI18n();
  const [searchInput, setSearchInput] = useState(initialOrder);
  const [search, setSearch] = useState(initialOrder);
  const [status, setStatus] = useState(initialOrder ? "all" : "open");
  const [page, setPage] = useState(1);
  const [expandedOrder, setExpandedOrder] = useState(initialOrder);
  const orderQuery = new URLSearchParams({ status, page: String(page) });
  if (search) orderQuery.set("search", search);
  const { data, error, isLoading, mutate } = useSWR<GiftCardOperationsSummary>(
    `/api/v1/backoffice/gift-cards?${orderQuery}`,
    async (url: string) => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok)
        throw new Error("Gift card operations are unavailable.");
      return response.json();
    },
    { shouldRetryOnError: false, revalidateOnFocus: false },
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [orderId, setOrderId] = useState("");

  async function run(
    action: string,
    body: Record<string, unknown> = {},
    label = "Data updated recently",
    feedbackKey = action,
  ) {
    if (busy) return;
    setBusy(feedbackKey);
    setFeedback({ key: feedbackKey, label, state: "pending" });
    try {
      const response = await fetch(`/api/v1/backoffice/gift-cards/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          result?.message || "The operation could not be completed.",
        );
      if (action !== "products" && !isReport(result))
        throw new Error("The operation could not be completed.");
      setFeedback({
        key: feedbackKey,
        label,
        state: "complete",
        ...(action !== "products" ? { report: result as Report } : {}),
      });
    } catch (cause) {
      setFeedback({
        key: feedbackKey,
        label,
        state: "error",
        message: translateError(
          cause instanceof Error ? cause.message : undefined,
          "The operation could not be completed.",
        ),
      });
    } finally {
      try {
        // A failed operation may still record useful summary state. A refresh
        // failure must not replace its original result or error.
        await mutate();
      } catch {}
      setBusy(null);
    }
  }

  function feedbackFor(key: string) {
    if (feedback?.key !== key) return null;
    if (feedback.state === "pending")
      return (
        <p role="status" aria-atomic="true" className="text-sm text-violet-200">
          {t("Please wait")}
        </p>
      );
    if (feedback.state === "error")
      return (
        <p
          role="alert"
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200"
        >
          {feedback.message}
        </p>
      );
    const report = feedback.report;
    const failed = Boolean(report?.failed || report?.last_error);
    return (
      <div
        role={failed ? "alert" : "status"}
        aria-atomic="true"
        className={`rounded-lg border p-3 text-sm ${failed ? "border-amber-400/25 bg-amber-400/10 text-amber-200" : "border-emerald-500/25 bg-emerald-500/10 text-emerald-200"}`}
      >
        <p className="font-bold">{t(feedback.label)}</p>
        {report && (
          <p className="mt-2">
            {t("Processed")}: {report.processed} · {t("Succeeded")}:{" "}
            {report.succeeded} · {t("Failed")}: {report.failed} ·{" "}
            {t("Remaining")}: {report.remaining}
          </p>
        )}
        {report?.last_error && <p className="mt-2">{report.last_error}</p>}
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>{t("Gift cards")} | Manifold Admin</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <div className="space-y-7">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-black">{t("Gift cards")}</h1>
            <p className="mt-2 text-sm text-white/55">
              {t("Manage the catalog and email delivery of gift card orders.")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void mutate()}
            disabled={!!busy}
            className="rounded-lg border border-white/15 p-3 disabled:opacity-50"
            aria-label={t("Refresh")}
          >
            <RefreshCw size={17} />
          </button>
        </header>
        {isLoading && <p className="text-white/55">{t("Loading...")}</p>}
        {error && (
          <p role="alert" className="text-rose-300">
            {t("Gift card operations are unavailable.")}
          </p>
        )}
        <section className="space-y-3">
          <h2 className="text-xl font-black">{t("Gift card orders")}</h2>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <form
              className="flex min-w-0 flex-1 flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const value = searchInput.trim();
                setSearch(value);
                if (value) setStatus("all");
                setPage(1);
              }}
            >
              <label className="min-w-56 flex-1 text-sm font-medium">
                <span className="mb-1 block">
                  {t("Search gift card orders")}
                </span>
                <input
                  type="search"
                  maxLength={100}
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder={t("Order ID, product or amount")}
                  className="w-full rounded-lg border border-white/20 bg-black/20 px-3 py-2"
                />
              </label>
              <button
                type="submit"
                className="rounded-lg border border-white/20 px-4 py-2 font-semibold"
              >
                {t("Search")}
              </button>
            </form>
            <label className="text-sm font-medium">
              <span className="mb-1 block">{t("Show orders")}</span>
              <select
                className="rounded-lg border border-white/20 bg-[#1a1620] px-3 py-2"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
              >
                <option value="open">{t("Open orders")}</option>
                <option value="all">{t("All orders")}</option>
              </select>
            </label>
          </div>
          {data && (
            <>
              {!data.recent_orders?.length ? (
                <p className="rounded-lg border border-white/10 p-4 text-sm text-white/65">
                  {t("No gift card orders found.")}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-white/5">
                      <tr>
                        <th scope="col" className="p-3">
                          {t("Order")}
                        </th>
                        <th scope="col" className="p-3">
                          {t("Payment")}
                        </th>
                        <th scope="col" className="p-3">
                          {t("Gift card delivery")}
                        </th>
                        <th scope="col" className="p-3">
                          {t("Next delivery check")}
                        </th>
                        <th scope="col" className="p-3">
                          {t("Operations")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_orders.map((order) => {
                        const expanded = expandedOrder === order.id;
                        const submitKey = `submit-${order.id}`;
                        const trackingKey = `track-${order.id}`;
                        const paymentKey = `payment-${order.id}`;
                        const submitLabel = order.issuance_started_at
                          ? "Check submission"
                          : "Send order";
                        const controls = `gift-card-progress-${order.id}`;
                        const actionClass =
                          "whitespace-nowrap rounded-lg border border-white/20 px-2 py-1.5 font-semibold hover:bg-white/10 disabled:opacity-40";
                        return (
                          <Fragment key={order.id}>
                            <tr className="border-t border-white/10 align-top">
                              <th scope="row" className="p-3 font-normal">
                                <p className="font-semibold">
                                  {order.product_name}
                                </p>
                                <p className="mt-1 text-white/70">
                                  {formatMoney(
                                    (order.amount_minor / 100).toFixed(2),
                                    order.currency,
                                  )}
                                </p>
                                <p className="mt-1 whitespace-nowrap font-mono text-xs text-white/60">
                                  {order.id}
                                </p>
                              </th>
                              <td className="p-3">
                                {t(
                                  paymentLabels[order.payment_status] ??
                                    "Payment under review",
                                )}
                              </td>
                              <td className="p-3">
                                <p>{t(deliveryStatus(order))}</p>
                                {order.last_error && (
                                  <p className="mt-1 text-xs text-amber-200">
                                    {t(order.last_error)}
                                  </p>
                                )}
                              </td>
                              <td className="whitespace-nowrap p-3">
                                {order.next_tracking_at
                                  ? new Date(
                                      order.next_tracking_at,
                                    ).toLocaleString(locale)
                                  : "—"}
                              </td>
                              <td className="min-w-40 space-y-2 p-3">
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    aria-expanded={expanded}
                                    aria-controls={
                                      expanded ? controls : undefined
                                    }
                                    className={actionClass}
                                    onClick={() =>
                                      setExpandedOrder(expanded ? "" : order.id)
                                    }
                                  >
                                    {t(
                                      expanded
                                        ? "Hide progress"
                                        : "View progress",
                                    )}
                                  </button>
                                  {order.can_check_payment && (
                                    <button
                                      type="button"
                                      disabled={!!busy}
                                      className={actionClass}
                                      aria-label={`${t("Check payment")} ${order.id}`}
                                      onClick={() =>
                                        void run(
                                          "reconcile-payments",
                                          { order_id: order.id },
                                          "Check payment",
                                          paymentKey,
                                        )
                                      }
                                    >
                                      {t("Check payment")}
                                    </button>
                                  )}
                                  {order.can_submit && (
                                    <button
                                      type="button"
                                      disabled={!!busy}
                                      className={actionClass}
                                      aria-label={`${t(submitLabel)} ${order.id}`}
                                      onClick={() =>
                                        void run(
                                          "submit-paid-orders",
                                          { order_id: order.id },
                                          submitLabel,
                                          submitKey,
                                        )
                                      }
                                    >
                                      {t(submitLabel)}
                                    </button>
                                  )}
                                  {order.can_track && (
                                    <button
                                      type="button"
                                      disabled={!!busy}
                                      className={actionClass}
                                      aria-label={`${t("Check delivery")} ${order.id}`}
                                      onClick={() =>
                                        void run(
                                          "track-deliveries",
                                          {
                                            order_id: order.id,
                                            ...(manualTracking && {
                                              force: true,
                                            }),
                                          },
                                          "Check delivery",
                                          trackingKey,
                                        )
                                      }
                                    >
                                      {t("Check delivery")}
                                    </button>
                                  )}
                                </div>
                                {feedbackFor(paymentKey)}
                                {feedbackFor(submitKey)}
                                {feedbackFor(trackingKey)}
                              </td>
                            </tr>
                            {expanded && (
                              <tr
                                id={controls}
                                className="border-t border-white/10"
                              >
                                <td colSpan={5}>
                                  <GiftCardOrderProgress order={order} />
                                  {(order.can_take_over ||
                                    order.manual_delivery) && (
                                    <ManualGiftOrderPanel
                                      order={order}
                                      onUpdate={() => mutate()}
                                    />
                                  )}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {(page > 1 || data.has_more_orders) && (
                <nav
                  className="flex items-center justify-end gap-3 text-sm"
                  aria-label={t("Gift card order pages")}
                >
                  <button
                    type="button"
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                    className="rounded-lg border border-white/20 px-3 py-2 disabled:opacity-40"
                  >
                    {t("Previous")}
                  </button>
                  <span aria-live="polite">{page}</span>
                  <button
                    type="button"
                    disabled={!data.has_more_orders || page >= 10000}
                    onClick={() => setPage(page + 1)}
                    className="rounded-lg border border-white/20 px-3 py-2 disabled:opacity-40"
                  >
                    {t("Next")}
                  </button>
                </nav>
              )}
            </>
          )}
        </section>
        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ["Pending payments", data.payment_jobs],
                ["Orders to send", data.submission_jobs],
                ["Deliveries to track", data.tracking_jobs],
                ["Orders requiring review", data.review_orders],
              ].map(([label, count]) => (
                <div
                  key={label}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-4"
                >
                  <p className="text-xs text-white/50">{t(String(label))}</p>
                  <p className="mt-2 text-2xl font-black">{count}</p>
                </div>
              ))}
            </div>
            <section className="space-y-4">
              <h2 className="text-xl font-black">{t("Operations")}</h2>
              <p className="text-sm text-white/50">
                {t(
                  "Each action processes a limited batch. Run it again if work remains. Deliveries are checked every six hours.",
                )}
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                {actions.map(({ action, label, description }) => (
                  <div
                    key={action}
                    aria-busy={busy === action}
                    className="flex flex-col items-start gap-3 rounded-xl border border-white/10 p-5"
                  >
                    <h3 className="font-bold">{t(label)}</h3>
                    <p className="flex-1 text-sm text-white/50">
                      {t(description)}
                    </p>
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => void run(action, {}, label)}
                      className="inline-flex items-center gap-2 rounded-lg bg-violet-500 px-4 py-2 text-sm font-bold disabled:opacity-50"
                    >
                      {busy === action && (
                        <Loader2 size={15} className="animate-spin" />
                      )}
                      {t("Run now")}
                    </button>
                    {feedbackFor(action)}
                  </div>
                ))}
              </div>
            </section>
            {manualTracking && (
              <section className="space-y-3 rounded-xl border border-white/10 p-5">
                <h2 className="font-bold">{t("Check one delivery now")}</h2>
                <p className="text-sm text-white/50">
                  {t(
                    "Homologation only. Enter the Manifold order ID. A one-minute cooldown applies.",
                  )}
                </p>
                <form
                  className="flex flex-wrap gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(
                      "track-deliveries",
                      { order_id: orderId.trim(), force: true },
                      "Check one delivery now",
                      "early-tracking",
                    );
                  }}
                >
                  <label htmlFor="gift-card-order-id" className="sr-only">
                    {t("Order ID")}
                  </label>
                  <input
                    id="gift-card-order-id"
                    value={orderId}
                    onChange={(event) => setOrderId(event.target.value)}
                    required
                    pattern="[0-9a-fA-F-]{36}"
                    placeholder={t("Order ID")}
                    className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/20 px-3 py-2"
                  />
                  <button
                    disabled={!!busy}
                    className="rounded-lg border border-white/20 px-4 py-2 text-sm font-bold disabled:opacity-50"
                  >
                    {t("Check now")}
                  </button>
                </form>
                {feedbackFor("early-tracking")}
              </section>
            )}
            <section className="space-y-3">
              <h2 className="text-xl font-black">{t("Catalog")}</h2>
              <p className="text-sm text-white/50">
                {t("Last successful sync")}:{" "}
                {data.last_sync_at
                  ? new Date(data.last_sync_at).toLocaleString(locale)
                  : t("Never")}
              </p>
              {data.last_error && (
                <p className="text-sm text-amber-200">{data.last_error}</p>
              )}
              {feedbackFor("products")}
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-sm">
                  <thead className="bg-white/[0.04] text-white/50">
                    <tr>
                      <th className="p-4">{t("Product")}</th>
                      <th className="p-4">{t("Price")}</th>
                      <th className="p-4">{t("Availability")}</th>
                      <th className="p-4">{t("Sales")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.products.map((product) => (
                      <tr key={product.id} className="border-t border-white/10">
                        <td className="p-4">
                          <p className="font-semibold">{product.name}</p>
                          <p className="mt-1 text-xs text-white/40">
                            {product.code}
                          </p>
                        </td>
                        <td className="whitespace-nowrap p-4">
                          {formatMoney(
                            (product.amount_minor / 100).toFixed(2),
                            product.currency,
                          )}
                        </td>
                        <td className="p-4">
                          {product.available
                            ? t("Available")
                            : t("Unavailable")}
                        </td>
                        <td className="p-4">
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="whitespace-nowrap text-white/70">
                              {product.enabled ? t("Enabled") : t("Disabled")}
                            </span>
                            <button
                              type="button"
                              aria-label={`${t(product.enabled ? "Disable" : "Enable")}: ${product.name}`}
                              disabled={
                                !!busy ||
                                (!product.available && !product.enabled)
                              }
                              onClick={() =>
                                void run("products", {
                                  code: product.code,
                                  enabled: !product.enabled,
                                })
                              }
                              className="rounded-lg border border-white/20 px-3 py-2 font-bold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300 disabled:opacity-40"
                            >
                              {t(product.enabled ? "Disable" : "Enable")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.products.length && (
                  <p className="p-5 text-sm text-white/50">
                    {t(
                      "Sync the catalog to import products. New products are disabled until reviewed.",
                    )}
                  </p>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </>
  );
}

export async function getServerSideProps(
  context?: Pick<GetServerSidePropsContext, "query">,
) {
  const { giftCardsEnabled, manualTrackingEnabled } =
    await import("infra/runtime");
  if (!giftCardsEnabled()) return { notFound: true };
  const order = context?.query.order;
  const initialOrder =
    typeof order === "string" && /^[0-9a-f-]{36}$/i.test(order) ? order : "";
  return { props: { manualTracking: manualTrackingEnabled(), initialOrder } };
}

GiftCardOperationsPage.getLayout = (page: React.ReactElement) => (
  <BackofficeLayout>{page}</BackofficeLayout>
);
