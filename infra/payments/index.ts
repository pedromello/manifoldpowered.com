import { ServiceError } from "infra/errors";
import { appmaxPaymentProvider } from "./appmax";
import { stripePaymentProvider } from "./stripe";
import { requirePaymentEnvironment, selectedPaymentProvider } from "./config";
import type { PaymentProviderName } from "./types";

export function paymentProvider(name: PaymentProviderName) {
  if (name === "appmax") return appmaxPaymentProvider;
  if (name === "stripe") return stripePaymentProvider;
  throw new ServiceError({ message: "Purchases are unavailable." });
}
export function paymentsConfigured() {
  try {
    requirePaymentEnvironment();
    return paymentProvider(selectedPaymentProvider()).configured();
  } catch {
    return false;
  }
}
export {
  assertPaymentSandbox,
  paymentEnvironment,
  requirePaymentEnvironment,
  selectedPaymentProvider,
} from "./config";
