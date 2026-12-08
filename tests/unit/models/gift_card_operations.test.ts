import { prisma } from "infra/database";
import {
  createEmailGiftCatalogProvider,
  createEmailGiftProvider,
  GiftCardApiError,
} from "infra/gift_card_api";
import { syncGiftCardCatalog } from "models/gift_card_catalog";
import emailDelivery, {
  type GiftCardFulfillmentResult,
} from "models/gift_card_email_delivery";
import giftCardOperations from "models/gift_card_operations";
import paymentWorker from "models/purchase_payment_jobs";

jest.mock("infra/database", () => ({
  prisma: {
    giftCardOrder: { count: jest.fn(), findFirst: jest.fn() },
    giftCardFulfillmentJob: { count: jest.fn() },
    purchasePaymentJob: { count: jest.fn() },
  },
}));
jest.mock("infra/gift_card_provider", () => ({
  assertGiftCardSandbox: jest.fn(),
}));
jest.mock("infra/gift_card_api", () => ({
  ...jest.requireActual("infra/gift_card_api"),
  createEmailGiftCatalogProvider: jest.fn(),
  createEmailGiftProvider: jest.fn(),
}));
jest.mock("models/gift_card_catalog", () => ({
  syncGiftCardCatalog: jest.fn(),
}));
jest.mock("models/gift_card_email_delivery", () => ({
  __esModule: true,
  default: { runOneDetailed: jest.fn() },
}));
jest.mock("models/purchase_payment_jobs", () => ({
  __esModule: true,
  default: { runOneDetailed: jest.fn() },
}));

const run = emailDelivery.runOneDetailed as jest.MockedFunction<
  typeof emailDelivery.runOneDetailed
>;
const products = jest.fn();
const track = jest.fn();
const submit = jest.fn();
const orderId = "7a330000-0000-4000-8000-000000000001";
const lookupOrder = jest.mocked(prisma.giftCardOrder.findFirst);
const noJob: GiftCardFulfillmentResult = {
  processed: false,
  error_code: null,
  provider_error: null,
};
const succeeded: GiftCardFulfillmentResult = {
  processed: true,
  error_code: null,
  provider_error: null,
};
const failed: GiftCardFulfillmentResult = {
  processed: true,
  error_code: "SUBMISSION_UNCERTAIN",
  provider_error: "VALIDATION_FAILED",
};

beforeEach(() => {
  jest.clearAllMocks();
  run.mockReset().mockResolvedValue(noJob);
  jest
    .mocked(paymentWorker.runOneDetailed)
    .mockReset()
    .mockResolvedValue(noJob);
  jest.mocked(prisma.giftCardFulfillmentJob.count).mockResolvedValue(0);
  jest.mocked(prisma.giftCardOrder.count).mockResolvedValue(0);
  jest.mocked(prisma.purchasePaymentJob.count).mockResolvedValue(0);
  lookupOrder.mockReset().mockResolvedValue(null);
  products.mockReset().mockResolvedValue([]);
  track.mockReset().mockResolvedValue({
    status: "pending",
    reference: null,
    provider_status: 1,
  });
  jest.mocked(createEmailGiftCatalogProvider).mockReturnValue({ products });
  jest
    .mocked(createEmailGiftProvider)
    .mockReturnValue({ products, track, submit });
});

test("a connection check without an order reads the catalog without synchronizing it", async () => {
  expect(await giftCardOperations.checkProviderConnection()).toEqual({
    processed: 1,
    succeeded: 1,
    failed: 0,
    remaining: 0,
    last_error: null,
  });
  expect(createEmailGiftCatalogProvider).toHaveBeenCalledTimes(1);
  expect(products).toHaveBeenCalledTimes(1);
  expect(createEmailGiftProvider).not.toHaveBeenCalled();
  expect(syncGiftCardCatalog).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

test.each([
  ["authentication", "PROVIDER_LOGIN_REJECTED"],
  ["track", "PROVIDER_TRACKING_REJECTED"],
] as const)(
  "a targeted connection check identifies HTTP 403 from %s without touching the queue",
  async (operation, lastError) => {
    lookupOrder.mockResolvedValueOnce({
      id: orderId,
    } as Awaited<ReturnType<typeof prisma.giftCardOrder.findFirst>>);
    track.mockRejectedValueOnce(
      new GiftCardApiError("AUTHENTICATION_FAILED", 0, {
        http_status: 403,
        operation,
      }),
    );

    expect(await giftCardOperations.checkProviderConnection(orderId)).toEqual({
      processed: 1,
      succeeded: 0,
      failed: 1,
      remaining: 0,
      last_error: lastError,
    });
    expect(lookupOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: orderId,
          delivery_channel: "EMAIL",
          provider_environment: "sandbox",
          submitted_at: { not: null },
        }),
      }),
    );
    expect(createEmailGiftProvider).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(orderId);
    expect(track).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  },
);

test("an ineligible order never starts a provider diagnostic", async () => {
  await expect(
    giftCardOperations.checkProviderConnection(orderId),
  ).rejects.toThrow();
  expect(createEmailGiftProvider).not.toHaveBeenCalled();
  expect(createEmailGiftCatalogProvider).not.toHaveBeenCalled();
  expect(run).not.toHaveBeenCalled();
});

test("a captured provider failure is reported as failed rather than succeeded", async () => {
  run.mockResolvedValueOnce(failed);
  jest.mocked(prisma.giftCardFulfillmentJob.count).mockResolvedValue(1);
  expect(await giftCardOperations.submitPaidOrders()).toEqual({
    processed: 1,
    succeeded: 0,
    failed: 1,
    remaining: 1,
    last_error: "VALIDATION_FAILED",
  });
  expect(run).toHaveBeenNthCalledWith(1, "submit");
});

test("a recipient sent to review is reported as a processed failure", async () => {
  run.mockResolvedValueOnce({
    processed: true,
    error_code: "RECIPIENT_REVIEW",
    provider_error: null,
  });
  expect(await giftCardOperations.submitPaidOrders()).toEqual({
    processed: 1,
    succeeded: 0,
    failed: 1,
    remaining: 0,
    last_error: "RECIPIENT_REVIEW",
  });
  expect(run).toHaveBeenNthCalledWith(1, "submit");
  expect(run).toHaveBeenCalledTimes(2);
});

test("a mixed batch counts each processed outcome and stops on an empty queue", async () => {
  run
    .mockResolvedValueOnce(succeeded)
    .mockResolvedValueOnce(failed)
    .mockResolvedValueOnce(succeeded);
  jest.mocked(prisma.giftCardFulfillmentJob.count).mockResolvedValue(2);
  expect(await giftCardOperations.submitPaidOrders()).toEqual({
    processed: 3,
    succeeded: 2,
    failed: 1,
    remaining: 2,
    last_error: "VALIDATION_FAILED",
  });
  expect(run).toHaveBeenCalledTimes(4);
});

test("no job is not counted as either success or failure", async () => {
  expect(await giftCardOperations.submitPaidOrders()).toEqual({
    processed: 0,
    succeeded: 0,
    failed: 0,
    remaining: 0,
    last_error: null,
  });
  expect(run).toHaveBeenCalledTimes(1);
});

test("a captured failure without provider metadata retains the safe worker code", async () => {
  run.mockResolvedValueOnce({
    processed: true,
    error_code: "TRACKING_UNKNOWN",
    provider_error: null,
  });
  expect(await giftCardOperations.trackDeliveries()).toMatchObject({
    processed: 1,
    succeeded: 0,
    failed: 1,
    last_error: "TRACKING_UNKNOWN",
  });
});

test("targeted tracking reports a captured failure and invokes the worker only once", async () => {
  const options = { order_id: "synthetic-order", force: true };
  run.mockResolvedValue({
    processed: true,
    error_code: "TRACKING_UNAVAILABLE",
    provider_error: "TRACKING_NOT_FOUND",
  });
  expect(await giftCardOperations.trackDeliveries(options)).toMatchObject({
    processed: 1,
    succeeded: 0,
    failed: 1,
    last_error: "TRACKING_NOT_FOUND",
  });
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith("track", options);
});

test("targeted submission processes only the requested order and counts only its submission work", async () => {
  const id = "synthetic-order";
  run.mockResolvedValue(succeeded);
  expect(await giftCardOperations.submitPaidOrders(id)).toEqual({
    processed: 1,
    succeeded: 1,
    failed: 0,
    remaining: 0,
    last_error: null,
  });
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith("submit", { order_id: id });
  expect(prisma.giftCardFulfillmentJob.count).not.toHaveBeenCalled();
  expect(prisma.giftCardOrder.count).toHaveBeenCalledWith({
    where: {
      id,
      delivery_channel: "EMAIL",
      paid_at: { not: null },
      submitted_at: null,
      fulfillment_status: { in: ["QUEUED", "SUBMITTING"] },
    },
  });
});

test("an unavailable targeted order cannot be reported as submitted or fall back to the batch", async () => {
  await expect(
    giftCardOperations.submitPaidOrders("synthetic-order"),
  ).rejects.toThrow("Sending is unavailable for this order.");
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith("submit", { order_id: "synthetic-order" });
});

test("payment reconciliation counts a successful attempt", async () => {
  jest.mocked(paymentWorker.runOneDetailed).mockResolvedValueOnce(succeeded);
  expect(await giftCardOperations.reconcilePayments()).toEqual({
    processed: 1,
    succeeded: 1,
    failed: 0,
    remaining: 0,
    last_error: null,
  });
  expect(paymentWorker.runOneDetailed).toHaveBeenCalledTimes(2);
  expect(run).not.toHaveBeenCalled();
});

test("a reconciliation failure is reported while its job remains queued", async () => {
  jest.mocked(paymentWorker.runOneDetailed).mockResolvedValueOnce({
    processed: true,
    error_code: "RECONCILIATION_UNAVAILABLE",
    provider_error: null,
  });
  jest.mocked(prisma.purchasePaymentJob.count).mockResolvedValue(1);
  expect(await giftCardOperations.reconcilePayments()).toEqual({
    processed: 1,
    succeeded: 0,
    failed: 1,
    remaining: 1,
    last_error: "RECONCILIATION_UNAVAILABLE",
  });
});

test("an uncaught worker error is reduced to a fixed operation error", async () => {
  run.mockRejectedValueOnce(
    new Error("synthetic-private-recipient@example.test"),
  );
  expect(await giftCardOperations.submitPaidOrders()).toEqual({
    processed: 0,
    succeeded: 0,
    failed: 1,
    remaining: 0,
    last_error: "OPERATION_UNAVAILABLE",
  });
});

test("a batch still stops after five processed jobs", async () => {
  run.mockResolvedValue(succeeded);
  expect(await giftCardOperations.submitPaidOrders()).toMatchObject({
    processed: 5,
    succeeded: 5,
    failed: 0,
  });
  expect(run).toHaveBeenCalledTimes(5);
});
