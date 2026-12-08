import { ServiceError } from "infra/errors";

function homologationPurchasesEnabled() {
  return (
    process.env.APP_ENV === "hml" && process.env.PURCHASES_ENABLED === "true"
  );
}

export function sandboxEnabled() {
  if ((process.env.PAYMENT_ENVIRONMENT || "sandbox") !== "sandbox")
    return false;
  if (["development", "test"].includes(process.env.NODE_ENV)) return true;
  return homologationPurchasesEnabled();
}

export function productionAppmaxPreviewEnabled() {
  return (
    process.env.PAYMENT_ENVIRONMENT === "production" &&
    process.env.PAYMENT_PROVIDER === "appmax" &&
    process.env.VERCEL_ENV === "preview" &&
    homologationPurchasesEnabled()
  );
}

export function purchasesEnabled() {
  return sandboxEnabled() || productionAppmaxPreviewEnabled();
}

export function giftCardSandboxEnabled() {
  return (
    sandboxEnabled() ||
    (productionAppmaxPreviewEnabled() &&
      process.env.GIFT_CARD_PROVIDER === "api" &&
      process.env.GIFT_CARD_PROVIDER_ENVIRONMENT === "sandbox")
  );
}

export function giftCardsEnabled() {
  return (
    giftCardSandboxEnabled() &&
    (["development", "test"].includes(process.env.NODE_ENV) ||
      process.env.GIFT_CARD_PROVIDER === "api")
  );
}

export function assertSandbox() {
  if (!sandboxEnabled())
    throw new ServiceError({ message: "Purchases are unavailable." });
}

export function manualTrackingEnabled() {
  return (
    giftCardSandboxEnabled() &&
    (["development", "test"].includes(process.env.NODE_ENV) ||
      process.env.APP_ENV === "hml")
  );
}
