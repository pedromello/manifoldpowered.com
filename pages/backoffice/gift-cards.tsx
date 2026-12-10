import Head from "next/head";
import type { GetServerSidePropsContext } from "next";
import { Fragment, useState, type ReactNode } from "react";
import useSWR from "swr";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleCheck,
  Clock3,
  Loader2,
  RefreshCw,
  Search,
  TriangleAlert,
} from "lucide-react";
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

type OrderTone = "complete" | "attention" | "pending";

const statusTones = {
  complete: {
    icon: CircleCheck,
    text: "text-emerald-300",
    line: "bg-emerald-500/60",
    marker: Check,
    markerClass: "bg-emerald-300 text-emerald-950",
  },
  attention: {
    icon: CircleAlert,
    text: "text-amber-200",
    line: "bg-amber-300/55",
    marker: TriangleAlert,
    markerClass: "bg-amber-200 text-amber-950",
  },
  pending: {
    icon: Clock3,
    text: "text-slate-300",
    line: "bg-slate-500/55",
    marker: Circle,
    markerClass: "bg-[#232530] text-slate-300",
  },
} as const;

function paymentTone(status: string): OrderTone {
  if (status === "PAID") return "complete";
  return ["FAILED", "CANCELLED", "REFUNDED", "DISPUTED"].includes(status)
    ? "attention"
    : "pending";
}

function deliveryTone(order: GiftCardAdminOrder): OrderTone {
  if (order.fulfillment_status === "DELIVERED") return "complete";
  if (
    order.last_error ||
    ["REVIEW", "CANCELLED"].includes(order.fulfillment_status)
  )
    return "attention";
  return "pending";
}

function OrderStatus({
  tone,
  children,
}: {
  tone: OrderTone;
  children: ReactNode;
}) {
  const { icon: Icon, text } = statusTones[tone];
  return (
    <span className={`inline-flex items-start gap-2 font-medium ${text}`}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </span>
  );
}

function GiftCardOrderProgress({
  order,
  children,
}: {
  order: GiftCardAdminOrder;
  children: ReactNode;
}) {
  const { t, locale } = useI18n();
  const delivered = order.fulfillment_status === "DELIVERED";
  const delivery = deliveryTone(order);
  const stages: {
    label: string;
    date?: string | null;
    detail?: string;
    dateLabel?: string;
    tone: OrderTone;
  }[] = [
    { label: "Order opened", date: order.created_at, tone: "complete" },
    {
      label: order.payment_status === "PAID" ? "Payment confirmed" : "Payment",
      detail:
        order.payment_status === "PAID"
          ? undefined
          : (paymentLabels[order.payment_status] ?? "Payment under review"),
      date: order.paid_at,
      tone: paymentTone(order.payment_status),
    },
    {
      label: "Gift card provider submission",
      detail: order.provider_confirmed
        ? "Provider confirmed receipt"
        : deliveryStatus(order),
      date: order.issuance_started_at ?? order.submitted_at,
      dateLabel: "First submission attempt",
      tone: order.provider_confirmed
        ? "complete"
        : delivery === "attention"
          ? "attention"
          : "pending",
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
      tone: delivered
        ? "complete"
        : ["REVIEW", "CANCELLED"].includes(order.fulfillment_status)
          ? "attention"
          : "pending",
    },
  ];
  const facts: [string, string | null][] = [
    [
      "Payment provider",
      order.payment_provider === "appmax"
        ? "Appmax"
        : order.payment_provider === "stripe"
          ? "Stripe"
          : order.payment_provider,
    ],
    [
      "Payment environment",
      order.payment_environment &&
        t(
          order.payment_environment === "production" ? "Production" : "Sandbox",
        ),
    ],
    ["Payment reference", order.payment_reference],
    ["Gift card provider reference", order.provider_reference],
    [
      "Last delivery check",
      order.last_tracking_at &&
        new Date(order.last_tracking_at).toLocaleString(locale),
    ],
  ];
  const visibleFacts = facts.filter(([, value]) => value);
  return (
    <div className="space-y-5 bg-[#232530] px-4 py-5 text-slate-100 sm:px-6 lg:py-6">
      <ol
        className="grid gap-4 @min-[42rem]:grid-cols-4 @min-[42rem]:gap-0"
        aria-label={t("Order progress")}
      >
        {stages.map(({ label, detail, date, dateLabel, tone }, index) => {
          const { marker: Marker, markerClass, text } = statusTones[tone];
          const next = stages[index + 1];
          const line = next ? statusTones[next.tone].line : "";
          return (
            <li
              key={label}
              className="relative grid grid-cols-[2rem_1fr] items-start gap-3 @min-[42rem]:flex @min-[42rem]:flex-col @min-[42rem]:items-center @min-[42rem]:gap-2 @min-[42rem]:px-3 @min-[42rem]:text-center"
            >
              {next && (
                <span
                  aria-hidden="true"
                  className={`absolute left-[15px] top-[15px] h-[calc(100%+1rem)] w-0.5 @min-[42rem]:left-1/2 @min-[42rem]:h-0.5 @min-[42rem]:w-full ${line}`}
                />
              )}
              <span className="relative z-10 grid size-8 place-items-center">
                <span
                  className={`grid size-7 place-items-center rounded-full ${markerClass}`}
                >
                  <Marker
                    aria-hidden="true"
                    className={tone === "pending" ? "size-7" : "size-[18px]"}
                  />
                </span>
              </span>
              <div>
                <p className="font-semibold leading-5">{t(label)}</p>
                {detail && (
                  <p
                    className={`mt-1 text-sm leading-5 ${tone === "attention" ? text : "text-slate-300"}`}
                  >
                    {t(detail)}
                  </p>
                )}
                {date && (
                  <time
                    className="mt-1 block text-xs leading-5 text-slate-300 tabular-nums"
                    dateTime={date}
                  >
                    {dateLabel && <span className="block">{t(dateLabel)}</span>}
                    {new Date(date).toLocaleString(locale)}
                  </time>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {(visibleFacts.length > 0 || order.last_error || children) && (
        <div className="grid gap-4 border-t border-slate-500/40 pt-4 @min-[42rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @min-[42rem]:gap-6">
          {visibleFacts.length > 0 && (
            <dl className="space-y-2 text-sm">
              {visibleFacts.map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-2"
                >
                  <dt className="text-slate-300">{t(label)}</dt>
                  <dd className="font-medium break-words text-slate-100">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {(order.last_error || children) && (
            <div
              className={`space-y-3 ${visibleFacts.length ? "@min-[42rem]:border-l @min-[42rem]:border-slate-500/40 @min-[42rem]:pl-6" : "@min-[42rem]:col-span-2"}`}
            >
              {order.last_error && (
                <div className="flex items-start gap-2.5 text-sm">
                  <CircleAlert
                    aria-hidden="true"
                    className="mt-0.5 size-5 shrink-0 text-amber-200"
                  />
                  <div>
                    <p className="font-semibold text-amber-100">
                      <span className="sr-only">{t("Last error")} </span>
                      {t(order.last_error)}
                    </p>
                    {(order.provider_error || order.provider_http_status) && (
                      <p className="mt-0.5 text-slate-300">
                        {order.provider_error && t(order.provider_error)}
                        {order.provider_http_status && (
                          <>
                            {order.provider_error ? " " : ""}(HTTP{" "}
                            {order.provider_http_status})
                          </>
                        )}
                      </p>
                    )}
                  </div>
                </div>
              )}
              {children}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
const actions = [
  {
    action: "check-provider",
    label: "Test provider connection",
    description:
      "Verify API login and catalog access without changing orders or the catalog.",
  },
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
        {report?.last_error && <p className="mt-2">{t(report.last_error)}</p>}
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
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <form
              className="flex min-w-0 flex-1 items-end gap-2 sm:max-w-xl"
              onSubmit={(event) => {
                event.preventDefault();
                const value = searchInput.trim();
                setSearch(value);
                if (value) setStatus("all");
                setPage(1);
              }}
            >
              <label className="min-w-0 flex-1 text-sm font-medium">
                <span className="mb-1 block">
                  {t("Search gift card orders")}
                </span>
                <span className="relative block">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-slate-300"
                  />
                  <input
                    type="search"
                    maxLength={100}
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder={t("Order ID, product or amount")}
                    className="w-full rounded-lg border border-slate-500/60 bg-[#20212b] py-2 pr-3 pl-9 placeholder:text-slate-300 focus-visible:outline-2 focus-visible:outline-violet-300"
                  />
                </span>
              </label>
              <button
                type="submit"
                className="rounded-lg border border-slate-500/60 bg-[#20212b] px-4 py-2 text-sm font-semibold hover:bg-[#292a36] focus-visible:outline-2 focus-visible:outline-violet-300"
              >
                {t("Search")}
              </button>
            </form>
            <label className="flex items-center justify-between gap-2 text-sm font-medium sm:block">
              <span className="sm:mb-1 sm:block">{t("Show orders")}</span>
              <select
                className="rounded-lg border border-slate-500/60 bg-[#20212b] px-3 py-2 focus-visible:outline-2 focus-visible:outline-violet-300"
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
                <div className="@container overflow-hidden rounded-xl border border-slate-500/35 bg-[#191a23]">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#20212b] text-slate-100">
                      <tr>
                        <th scope="col" className="px-2 sm:pl-3">
                          <span className="sr-only">{t("Order progress")}</span>
                        </th>
                        <th scope="col" className="px-2 py-3 sm:px-3">
                          {t("Order")}
                        </th>
                        <th
                          scope="col"
                          className="hidden px-3 py-3 text-right @min-[42rem]:table-cell"
                        >
                          {t("Order amount")}
                        </th>
                        <th
                          scope="col"
                          className="hidden px-3 py-3 @min-[42rem]:table-cell"
                        >
                          {t("Payment")}
                        </th>
                        <th scope="col" className="px-2 py-3 sm:px-3">
                          {t("Gift card delivery")}
                        </th>
                        <th
                          scope="col"
                          className="hidden px-3 py-3 @min-[42rem]:table-cell"
                        >
                          {t("Next delivery check")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_orders.map((order) => {
                        const expanded = expandedOrder === order.id;
                        const toggle = () =>
                          setExpandedOrder(expanded ? "" : order.id);
                        const controls = `gift-card-progress-${order.id}`;
                        const amount = formatMoney(
                          (order.amount_minor / 100).toFixed(2),
                          order.currency,
                        );
                        const payment = (
                          <OrderStatus tone={paymentTone(order.payment_status)}>
                            {t(
                              paymentLabels[order.payment_status] ??
                                "Payment under review",
                            )}
                          </OrderStatus>
                        );
                        const nextCheck = order.next_tracking_at ? (
                          <time dateTime={order.next_tracking_at}>
                            {new Date(order.next_tracking_at).toLocaleString(
                              locale,
                            )}
                          </time>
                        ) : (
                          "—"
                        );
                        const Chevron = expanded ? ChevronDown : ChevronRight;
                        const operations = [
                          {
                            id: "payment",
                            enabled: order.can_check_payment,
                            action: "reconcile-payments",
                            label: "Check payment",
                          },
                          {
                            id: "submit",
                            enabled: order.can_submit,
                            action: "submit-paid-orders",
                            label: order.issuance_started_at
                              ? "Check submission"
                              : "Send order",
                          },
                          {
                            id: "track",
                            enabled: order.can_track,
                            action: "track-deliveries",
                            label: "Check delivery",
                            force: manualTracking,
                          },
                          {
                            id: "check-provider",
                            enabled: order.can_track,
                            action: "check-provider",
                            label: "Diagnose delivery lookup",
                          },
                        ];
                        const available = operations.filter(
                          ({ enabled }) => enabled,
                        );
                        const feedbackKey = operations
                          .map(({ id }) => `${id}-${order.id}`)
                          .find((key) => key === feedback?.key);
                        const buttons = available.map(
                          ({ id, action, label, force }, index) => (
                            <button
                              key={id}
                              type="button"
                              disabled={Boolean(busy)}
                              className={`rounded-lg border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300 disabled:opacity-40 ${index === 0 ? "border-violet-400/70 bg-[#7854b5] text-white hover:bg-[#865fc6]" : "border-slate-400/60 text-slate-100 hover:bg-white/10"}`}
                              aria-label={`${t(label)} ${order.id}`}
                              onClick={() =>
                                void run(
                                  action,
                                  {
                                    order_id: order.id,
                                    ...(force && { force: true }),
                                  },
                                  label,
                                  `${id}-${order.id}`,
                                )
                              }
                            >
                              {t(label)}
                            </button>
                          ),
                        );
                        const hasManualDelivery =
                          order.can_take_over || order.manual_delivery;
                        const hasActions =
                          hasManualDelivery ||
                          buttons.length > 0 ||
                          feedbackKey;
                        return (
                          <Fragment key={order.id}>
                            <tr
                              className={`cursor-pointer border-t align-top transition-colors ${expanded ? "border-violet-400/40 bg-[#323041]" : "border-slate-500/30 hover:bg-[#282834] focus-within:bg-[#282834]"}`}
                              onClick={(event) => {
                                const selection =
                                  event.currentTarget.ownerDocument.getSelection();
                                if (
                                  selection?.type === "Range" &&
                                  event.currentTarget.contains(
                                    selection.anchorNode,
                                  )
                                )
                                  return;
                                toggle();
                              }}
                            >
                              <td className="py-3 pl-1 sm:pl-3">
                                <button
                                  type="button"
                                  aria-expanded={expanded}
                                  aria-controls={
                                    expanded ? controls : undefined
                                  }
                                  aria-label={`${t(expanded ? "Hide progress" : "View progress")} · ${order.product_name} · ${order.id}`}
                                  className="grid size-8 place-items-center rounded-md text-violet-200 hover:bg-violet-400/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    toggle();
                                  }}
                                >
                                  <Chevron
                                    aria-hidden="true"
                                    className="size-5"
                                  />
                                </button>
                              </td>
                              <th
                                scope="row"
                                className="min-w-0 px-2 py-3 font-normal sm:px-3"
                              >
                                <p className="font-semibold break-words text-slate-50">
                                  {order.product_name}
                                </p>
                                <p className="mt-1 font-mono text-xs break-all text-slate-300">
                                  {order.id}
                                </p>
                                <div className="mt-2 space-y-1 @min-[42rem]:hidden">
                                  <p className="font-semibold tabular-nums">
                                    {amount}
                                  </p>
                                  {payment}
                                </div>
                              </th>
                              <td className="hidden px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums @min-[42rem]:table-cell">
                                {amount}
                              </td>
                              <td className="hidden px-3 py-3 @min-[42rem]:table-cell">
                                {payment}
                              </td>
                              <td className="px-2 py-3 sm:px-3">
                                <OrderStatus tone={deliveryTone(order)}>
                                  {t(deliveryStatus(order))}
                                </OrderStatus>
                                {order.last_error && (
                                  <p className="mt-1 pl-6 text-xs text-amber-200">
                                    {t(order.last_error)}
                                  </p>
                                )}
                                <div className="mt-2 text-xs text-slate-300 @min-[42rem]:hidden">
                                  <p>{t("Next delivery check")}</p>
                                  <p className="tabular-nums">{nextCheck}</p>
                                </div>
                              </td>
                              <td className="hidden px-3 py-3 text-slate-200 tabular-nums @min-[42rem]:table-cell">
                                {nextCheck}
                              </td>
                            </tr>
                            {expanded && (
                              <tr
                                id={controls}
                                className="border-t border-violet-400/30"
                              >
                                <td colSpan={6}>
                                  <GiftCardOrderProgress order={order}>
                                    {hasActions ? (
                                      <>
                                        {hasManualDelivery ? (
                                          <ManualGiftOrderPanel
                                            order={order}
                                            onUpdate={() => mutate()}
                                          >
                                            {buttons}
                                          </ManualGiftOrderPanel>
                                        ) : (
                                          buttons.length > 0 && (
                                            <div className="flex flex-wrap items-start gap-2">
                                              {buttons}
                                            </div>
                                          )
                                        )}
                                        {feedbackKey &&
                                          feedbackFor(feedbackKey)}
                                      </>
                                    ) : null}
                                  </GiftCardOrderProgress>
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
