import { Prisma } from "generated/prisma/client";
import type {
  ManualGiftOrderDetails,
  ManualGiftOrderRequest,
} from "contracts/gift-card-manual";
import { prisma } from "infra/database";
import { ConflictError, NotFoundError } from "infra/errors";
import { recipientDocumentRequired } from "infra/gift_card_api";
import { assertGiftCardSandbox } from "infra/gift_card_provider";
import { decryptGiftRecipient } from "infra/gift_card_recipient";
import { requirePaymentEnvironment } from "infra/payments/config";
import auditLog from "models/audit_log";
import {
  completeEmailGiftPurchase,
  enqueueGiftFulfillment,
  manualGiftDeliveryPrefix,
} from "models/gift_card_email_delivery";

export async function manageManualGiftOrder(
  input: ManualGiftOrderRequest,
  adminId: string,
) {
  assertGiftCardSandbox();
  const environment = requirePaymentEnvironment();
  const owner = `${manualGiftDeliveryPrefix}${adminId}`;
  const orderId = input.order_id;
  try {
    return await prisma.$transaction(async (tx) => {
      // Match the fulfillment worker's purchase → gift → job lock order.
      const [purchase] = await tx.$queryRaw<
        {
          id: string;
          payment_status: string;
          delivery_status: string;
          payment_environment: string;
        }[]
      >`
        SELECT id, payment_status, delivery_status, payment_environment FROM purchase_orders
        WHERE gift_card_order_id = ${orderId} AND item_type = 'GIFT_CARD' FOR UPDATE
      `;
      if (!purchase || purchase.payment_environment !== environment)
        throw new NotFoundError({ message: "Order not found." });
      await tx.$queryRaw`SELECT id FROM gift_card_orders WHERE id = ${orderId} FOR UPDATE`;
      const gift = await tx.giftCardOrder.findUniqueOrThrow({
        where: { id: orderId },
      });
      if (
        purchase.payment_status !== "PAID" ||
        purchase.delivery_status !== "PENDING" ||
        gift.delivery_channel !== "EMAIL" ||
        gift.provider_environment !== "sandbox" ||
        gift.status !== "PAID" ||
        !gift.paid_at ||
        ["DELIVERED", "CANCELLED", "REVIEW"].includes(gift.fulfillment_status)
      )
        throw new ConflictError({
          message: "Manual delivery is unavailable for this order.",
        });

      if (input.action === "take-over" && !gift.delivery_claim_token) {
        const [job] = await tx.$queryRaw<{ active: boolean }[]>`
          SELECT claim_until > clock_timestamp() AS active FROM gift_card_fulfillment_jobs
          WHERE order_id = ${orderId} FOR UPDATE
        `;
        if (
          job?.active ||
          gift.provider_reference ||
          gift.provider_status !== null
        )
          throw new ConflictError({
            message:
              "Check the existing provider submission before taking over.",
          });
      } else if (gift.delivery_claim_token !== owner) {
        throw new ConflictError({
          message:
            "Manual delivery belongs to another administrator or was not started.",
        });
      }

      let details: ManualGiftOrderDetails | undefined;
      if (input.action === "take-over" || input.action === "details") {
        if (
          !gift.recipient_data ||
          !gift.recipient_confirmed_at ||
          !gift.recipient_email ||
          !gift.provider_sku
        )
          throw new ConflictError({
            message: "Gift card delivery details require review.",
          });
        const recipient = decryptGiftRecipient(gift.recipient_data, gift.id);
        if (recipientDocumentRequired() && !recipient.document)
          throw new ConflictError({
            message: "Gift card delivery details require review.",
          });
        details = {
          order_id: orderId,
          sku: gift.provider_sku,
          name: recipient.name,
          email: gift.recipient_email,
          document: recipient.document,
          check_existing_submission: Boolean(gift.issuance_started_at),
        };
        if (input.action === "take-over" && !gift.delivery_claim_token) {
          await tx.giftCardOrder.update({
            where: { id: orderId },
            data: {
              delivery_claim_token: owner,
              delivery_claim_expires_at: null,
            },
          });
          await tx.giftCardFulfillmentJob.deleteMany({
            where: { order_id: orderId },
          });
        }
      } else if (input.action === "record-submission") {
        if (
          gift.provider_reference &&
          gift.provider_reference !== input.reference
        )
          throw new ConflictError({
            message: "This order already has a provider reference.",
          });
        if (!gift.provider_reference) {
          const now = new Date();
          await tx.giftCardOrder.update({
            where: { id: orderId },
            data: {
              provider_reference: input.reference,
              issuance_started_at: gift.issuance_started_at ?? now,
              submitted_at: now,
              fulfillment_status: "PROCESSING",
              last_error: null,
              next_tracking_at: null,
            },
          });
        }
      } else if (input.action === "confirm-delivery") {
        if (!gift.provider_reference || !gift.submitted_at)
          throw new ConflictError({
            message: "Record the provider order before confirming delivery.",
          });
        const now = new Date();
        await tx.giftCardOrder.update({
          where: { id: orderId },
          data: {
            status: "FULFILLED",
            fulfillment_status: "DELIVERED",
            fulfilled_at: now,
            provider_status: 3,
            gift_card_code: null,
            last_error: null,
            next_tracking_at: null,
            delivery_claim_token: null,
          },
        });
        await tx.giftCardFulfillmentJob.deleteMany({
          where: { order_id: orderId },
        });
        await completeEmailGiftPurchase(tx, purchase.id, gift, now);
      } else {
        if (gift.provider_reference)
          throw new ConflictError({
            message:
              "An order recorded with the provider must be handled manually.",
          });
        await tx.giftCardOrder.update({
          where: { id: orderId },
          data: { delivery_claim_token: null },
        });
        await enqueueGiftFulfillment(orderId, tx);
      }

      await auditLog.record(
        {
          admin_user_id: adminId,
          action: `gift_card:manual:${input.action}`,
          target_type: "gift_card_order",
          target_id: orderId,
        },
        tx,
      );
      return details ?? { order_id: orderId };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ConflictError({
        message: "This provider reference is already used by another order.",
      });
    throw error;
  }
}
