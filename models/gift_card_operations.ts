import { prisma } from "infra/database";
import {
  createEmailGiftCatalogProvider,
  createEmailGiftProvider,
  GiftCardApiError,
} from "infra/gift_card_api";
import { assertGiftCardSandbox } from "infra/gift_card_provider";
import { ConflictError, NotFoundError } from "infra/errors";
import { requirePaymentEnvironment } from "infra/payments/config";
import type { Prisma } from "generated/prisma/client";
import { syncGiftCardCatalog } from "models/gift_card_catalog";
import { enqueuePurchase } from "models/purchase_order";
import paymentWorker from "models/purchase_payment_jobs";
import emailDelivery, {
  manualGiftDeliveryPrefix,
  type GiftCardFulfillmentResult,
} from "models/gift_card_email_delivery";

export type OperationReport = {
  processed: number;
  succeeded: number;
  failed: number;
  remaining: number;
  last_error: string | null;
};
// Each invocation has bounded work and awaits all effects before responding.
async function batch(
  run: () => Promise<GiftCardFulfillmentResult>,
  remaining: () => Promise<number>,
  limit = 5,
): Promise<OperationReport> {
  const started = Date.now(),
    report: OperationReport = {
      processed: 0,
      succeeded: 0,
      failed: 0,
      remaining: 0,
      last_error: null,
    };
  while (report.processed < limit && Date.now() - started < 20000) {
    try {
      const result = await run();
      if (!result.processed) break;
      report.processed++;
      if (result.error_code) {
        report.failed++;
        report.last_error = result.provider_error ?? result.error_code;
      } else report.succeeded++;
    } catch {
      report.failed++;
      report.last_error = "OPERATION_UNAVAILABLE";
      break;
    }
  }
  report.remaining = await remaining();
  return report;
}
const submissionStatuses = ["QUEUED", "SUBMITTING"];
const awaitingSubmission = {
  delivery_channel: "EMAIL",
  paid_at: { not: null },
  submitted_at: null,
  fulfillment_status: { in: submissionStatuses },
};

const orderPageSize = 25;

export type GiftCardOrderQuery = {
  status?: "open" | "all";
  search?: string;
  page?: number;
};

function orderFilter({
  status,
  search,
}: GiftCardOrderQuery): Prisma.GiftCardOrderWhereInput {
  const where: Prisma.GiftCardOrderWhereInput = { delivery_channel: "EMAIL" };
  if (status === "open") {
    where.status = { notIn: ["FULFILLED", "CANCELLED"] };
    where.fulfillment_status = { notIn: ["DELIVERED", "CANCELLED"] };
  }
  if (!search) return where;
  const amount = search.match(/^(?:R\$\s*)?(\d{1,8})(?:[,.](\d{1,2}))?$/i);
  const amountMinor = amount
    ? Number(amount[1]) * 100 + Number((amount[2] ?? "").padEnd(2, "0"))
    : null;
  if (amountMinor !== null && amountMinor <= 2147483647) {
    where.amount_minor = amountMinor;
    return where;
  }
  where.OR = [
    { id: { contains: search, mode: "insensitive" } },
    { product_name: { contains: search, mode: "insensitive" } },
  ];
  return where;
}

async function summary(query: GiftCardOrderQuery = {}) {
  assertGiftCardSandbox();
  const [
    products,
    sync,
    payment_jobs,
    submission_jobs,
    tracking_jobs,
    review_orders,
    recent_orders,
  ] = await Promise.all([
    prisma.giftCardProduct.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        amount_minor: true,
        currency: true,
        enabled: true,
        available: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.giftCardCatalogSync.findUnique({ where: { id: "catalog" } }),
    prisma.purchasePaymentJob.count(),
    prisma.giftCardOrder.count({
      where: awaitingSubmission,
    }),
    prisma.giftCardFulfillmentJob.count(),
    prisma.giftCardOrder.count({
      where: {
        delivery_channel: "EMAIL",
        fulfillment_status: { in: ["REVIEW", "CANCELLED"] },
      },
    }),
    prisma.giftCardOrder.findMany({
      where: orderFilter(query),
      select: {
        id: true,
        product_name: true,
        amount_minor: true,
        currency: true,
        created_at: true,
        status: true,
        fulfillment_status: true,
        last_error: true,
        last_tracking_at: true,
        next_tracking_at: true,
        paid_at: true,
        issuance_started_at: true,
        submitted_at: true,
        fulfilled_at: true,
        provider_reference: true,
        provider_status: true,
        delivery_claim_token: true,
        recipient_confirmed_at: true,
      },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      skip: ((query.page ?? 1) - 1) * orderPageSize,
      take: orderPageSize + 1,
    }),
  ]);
  const orders = recent_orders.slice(0, orderPageSize);
  const ids = orders.map(({ id }) => id);
  const [purchases, fulfillmentJobs] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { gift_card_order_id: { in: ids } },
      select: {
        id: true,
        gift_card_order_id: true,
        payment_provider: true,
        payment_status: true,
        payment_environment: true,
        delivery_status: true,
        paid_at: true,
      },
    }),
    prisma.giftCardFulfillmentJob.findMany({
      where: { order_id: { in: ids } },
      select: { order_id: true, last_error: true },
    }),
  ]);
  const purchaseByOrder = new Map(
    purchases.map((purchase) => [purchase.gift_card_order_id, purchase]),
  );
  const jobByOrder = new Map(fulfillmentJobs.map((job) => [job.order_id, job]));
  const attempts = await prisma.purchasePaymentAttempt.findMany({
    where: {
      order_id: { in: purchases.map(({ id }) => id) },
      status: "PAID",
    },
    distinct: ["order_id"],
    orderBy: [{ updated_at: "desc" }, { id: "desc" }],
    select: { order_id: true, remote_order_id: true, remote_payment_id: true },
  });
  const paymentReferenceByOrder = new Map(
    attempts.map((attempt) => [
      attempt.order_id,
      attempt.remote_payment_id ?? attempt.remote_order_id,
    ]),
  );
  const environment = requirePaymentEnvironment();
  return {
    products,
    last_sync_at: sync?.last_success_at?.toISOString() ?? null,
    last_error: sync?.last_error ?? null,
    payment_jobs,
    submission_jobs,
    tracking_jobs,
    review_orders,
    has_more_orders: recent_orders.length > orderPageSize,
    recent_orders: orders.map((order) => {
      const purchase = purchaseByOrder.get(order.id);
      const job = jobByOrder.get(order.id);
      const providerConfirmed = Boolean(
        order.provider_reference || order.provider_status !== null,
      );
      const manual = order.delivery_claim_token?.startsWith(
        manualGiftDeliveryPrefix,
      );
      const eligible =
        purchase?.payment_status === "PAID" &&
        purchase.delivery_status === "PENDING" &&
        order.status === "PAID" &&
        !["REVIEW", "DELIVERED", "CANCELLED"].includes(
          order.fulfillment_status,
        );
      const providerError = job?.last_error?.match(
        /^([A-Z_]{1,30}):(\d{3}|unknown)$/,
      );
      const paymentStatus =
        purchase?.payment_status ??
        {
          CHECKOUT_PENDING: "UNPAID",
          AWAITING_PAYMENT: "PENDING",
          PAID: "PAID",
          ISSUANCE_FAILED: "PAID",
          FULFILLED: "PAID",
          CANCELLED: "CANCELLED",
          PAYMENT_FAILED: "FAILED",
        }[order.status];
      return {
        id: order.id,
        product_name: order.product_name,
        amount_minor: order.amount_minor,
        currency: order.currency,
        created_at: order.created_at.toISOString(),
        payment_status: paymentStatus,
        payment_provider: purchase?.payment_provider ?? null,
        payment_reference: purchase
          ? (paymentReferenceByOrder.get(purchase.id) ?? null)
          : null,
        payment_environment: purchase?.payment_environment ?? null,
        paid_at: (purchase?.paid_at ?? order.paid_at)?.toISOString() ?? null,
        fulfillment_status: order.fulfillment_status,
        last_error: order.last_error,
        provider_error: providerError?.[1] ?? null,
        provider_http_status:
          providerError && providerError[2] !== "unknown"
            ? Number(providerError[2])
            : null,
        issuance_started_at: order.issuance_started_at?.toISOString() ?? null,
        submitted_at: order.submitted_at?.toISOString() ?? null,
        provider_confirmed: providerConfirmed,
        provider_reference: order.provider_reference,
        manual_delivery:
          manual && eligible
            ? providerConfirmed
              ? ("submitted" as const)
              : ("reserved" as const)
            : null,
        can_take_over: Boolean(
          eligible &&
          !order.delivery_claim_token &&
          !providerConfirmed &&
          order.recipient_confirmed_at &&
          purchase?.payment_environment === environment,
        ),
        fulfilled_at: order.fulfilled_at?.toISOString() ?? null,
        last_tracking_at: order.last_tracking_at?.toISOString() ?? null,
        next_tracking_at: !manual
          ? (order.next_tracking_at?.toISOString() ?? null)
          : null,
        can_check_payment:
          purchase?.payment_environment === environment &&
          (paymentStatus === "PENDING" || paymentStatus === "PROCESSING"),
        can_submit: Boolean(
          !manual &&
          eligible &&
          order.paid_at &&
          !order.submitted_at &&
          submissionStatuses.includes(order.fulfillment_status),
        ),
        can_track: Boolean(
          !manual &&
          job &&
          order.submitted_at &&
          order.fulfillment_status === "PROCESSING",
        ),
      };
    }),
  };
}
export type GiftCardOperationsSummary = Awaited<ReturnType<typeof summary>>;
export type GiftCardAdminOrder =
  GiftCardOperationsSummary["recent_orders"][number];
async function syncCatalog(): Promise<OperationReport> {
  const count = await syncGiftCardCatalog();
  return {
    processed: count,
    succeeded: count,
    failed: 0,
    remaining: 0,
    last_error: null,
  };
}
async function checkProviderConnection(
  orderId?: string,
): Promise<OperationReport> {
  assertGiftCardSandbox();
  if (orderId) {
    const order = await prisma.giftCardOrder.findFirst({
      where: {
        id: orderId,
        delivery_channel: "EMAIL",
        provider_environment: "sandbox",
        submitted_at: { not: null },
      },
      select: { id: true },
    });
    if (!order)
      throw new NotFoundError({
        message: "Tracking is unavailable for this order.",
      });
  }

  // Use a fresh client so the check tests login even when the worker already
  // has a cached bearer. Only read operations run after authentication.
  let errorCode: string | null = null;
  try {
    if (orderId) {
      const result = await createEmailGiftProvider().track(orderId);
      if (result.status === "unknown") errorCode = "TRACKING_UNKNOWN";
    } else {
      await createEmailGiftCatalogProvider().products();
    }
  } catch (error) {
    if (!(error instanceof GiftCardApiError)) throw error;
    if (error.category === "AUTHENTICATION_FAILED") {
      errorCode =
        error.operation === "authentication"
          ? "PROVIDER_LOGIN_REJECTED"
          : orderId
            ? "PROVIDER_TRACKING_REJECTED"
            : "PROVIDER_CATALOG_REJECTED";
    } else if (error.category === "TRACKING_NOT_FOUND") {
      errorCode = "TRACKING_NOT_FOUND";
    } else if (error.category === "INVALID_CONTRACT") {
      errorCode = "INVALID_CONTRACT";
    } else if (error.category === "RATE_LIMITED") {
      errorCode = "RATE_LIMITED";
    } else {
      errorCode = "PROVIDER_UNAVAILABLE";
    }
  }
  return {
    processed: 1,
    succeeded: errorCode ? 0 : 1,
    failed: errorCode ? 1 : 0,
    remaining: 0,
    last_error: errorCode,
  };
}
async function reconcilePayments(orderId?: string) {
  assertGiftCardSandbox();
  if (orderId) {
    const order = await prisma.purchaseOrder.findFirst({
      where: {
        gift_card_order_id: orderId,
        payment_environment: requirePaymentEnvironment(),
        payment_status: { in: ["PENDING", "PROCESSING"] },
      },
      select: { id: true },
    });
    if (!order)
      throw new ConflictError({
        message: "Payment checking is unavailable for this order.",
      });
    await enqueuePurchase(order.id);
    return batch(
      () => paymentWorker.runOneDetailed(order.id),
      () => prisma.purchasePaymentJob.count({ where: { order_id: order.id } }),
      1,
    );
  }
  return batch(
    () => paymentWorker.runOneDetailed(),
    () => prisma.purchasePaymentJob.count(),
  );
}
async function submitPaidOrders(orderId?: string) {
  assertGiftCardSandbox();
  if (orderId) {
    const report = await batch(
      () => emailDelivery.runOneDetailed("submit", { order_id: orderId }),
      () =>
        prisma.giftCardOrder.count({
          where: { ...awaitingSubmission, id: orderId },
        }),
      1,
    );
    if (!report.processed && !report.failed)
      throw new ConflictError({
        message: "Sending is unavailable for this order.",
      });
    return report;
  }
  return batch(
    () => emailDelivery.runOneDetailed("submit"),
    () => prisma.giftCardFulfillmentJob.count(),
  );
}
async function trackDeliveries(
  options: { order_id?: string; force?: boolean } = {},
) {
  assertGiftCardSandbox();
  let used = false;
  return batch(
    () => {
      if (options.order_id && used)
        return Promise.resolve({
          processed: false,
          error_code: null,
          provider_error: null,
        });
      used = true;
      return emailDelivery.runOneDetailed("track", options);
    },
    () => prisma.giftCardFulfillmentJob.count(),
  );
}
async function setProductEnabled(code: string, enabled: boolean) {
  assertGiftCardSandbox();
  const result = await prisma.giftCardProduct.updateMany({
    where: { code, ...(enabled ? { available: true } : {}) },
    data: { enabled },
  });
  if (!result.count)
    throw new NotFoundError({ message: "Gift card product is unavailable." });
}
const giftCardOperations = {
  summary,
  syncCatalog,
  checkProviderConnection,
  reconcilePayments,
  submitPaidOrders,
  trackDeliveries,
  setProductEnabled,
};
export default giftCardOperations;
