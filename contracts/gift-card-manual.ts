import { z } from "zod";

export const manualGiftOrderRequest = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.enum(["take-over", "details"]),
    order_id: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("record-submission"),
    order_id: z.uuid(),
    reference: z.string().trim().min(1).max(120),
    confirmed: z.literal(true),
  }),
  z.strictObject({
    action: z.enum(["confirm-delivery", "release"]),
    order_id: z.uuid(),
    confirmed: z.literal(true),
  }),
]);

export type ManualGiftOrderRequest = z.infer<typeof manualGiftOrderRequest>;

export type ManualGiftOrderDetails = {
  order_id: string;
  sku: string;
  name: string;
  email: string;
  document?: string;
  check_existing_submission: boolean;
};
