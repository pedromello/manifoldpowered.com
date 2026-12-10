import { ServiceError } from "infra/errors";
import type { PaymentProviderName } from "./types";
import {
  productionAppmaxPreviewEnabled,
  purchasesEnabled,
  sandboxEnabled,
} from "infra/runtime";

export function assertPaymentSandbox() {
  if (!sandboxEnabled())
    throw new ServiceError({ message: "Purchases are unavailable." });
}

export function paymentEnvironment(): "sandbox" | "production" {
  return productionAppmaxPreviewEnabled() ? "production" : "sandbox";
}

export function requirePaymentEnvironment() {
  if (!purchasesEnabled())
    throw new ServiceError({ message: "Purchases are unavailable." });
  return paymentEnvironment();
}

export function selectedPaymentProvider(): PaymentProviderName {
  const provider = process.env.PAYMENT_PROVIDER || "appmax";
  if (provider !== "appmax" && provider !== "stripe")
    throw new ServiceError({ message: "Purchases are unavailable." });
  return provider;
}
export function appmaxMerchantCredentials() {
  const merchantId = process.env.APPMAX_MERCHANT_CLIENT_ID;
  const merchantSecret = process.env.APPMAX_MERCHANT_CLIENT_SECRET;
  const hasMerchantPair =
    paymentEnvironment() === "production" ||
    merchantId !== undefined ||
    merchantSecret !== undefined;
  const client_id = hasMerchantPair ? merchantId : process.env.APPMAX_CLIENT_ID;
  const client_secret = hasMerchantPair
    ? merchantSecret
    : process.env.APPMAX_CLIENT_SECRET;
  if (client_id && client_secret) return { client_id, client_secret };
}
export function appmaxEndpoints() {
  const environment = requirePaymentEnvironment();
  const domain =
    environment === "production" ? "appmax.com.br" : "sandboxappmax.com.br";
  const auth = `https://auth.${domain}/oauth2/token`;
  const api = `https://api.${domain}`;
  if (
    (process.env.APPMAX_AUTH_URL || auth).replace(/\/$/, "") !== auth ||
    (process.env.APPMAX_API_URL || api).replace(/\/$/, "") !== api
  ) {
    throw new ServiceError({ message: "Purchases are unavailable." });
  }
  return { auth, api, environment };
}
export function paymentOrigin() {
  const url = new URL(
    process.env.PAYMENT_ORIGIN ||
      process.env.STRIPE_CHECKOUT_ORIGIN ||
      "http://127.0.0.1:3000",
  );
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      ))
  )
    throw new ServiceError({ message: "Purchases are unavailable." });
  return url.origin;
}
