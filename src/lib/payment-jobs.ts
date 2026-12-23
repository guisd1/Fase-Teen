import { send } from "@vercel/queue";

export type PaymentJob = { orderId: number; kind: "check" | "mail" | "receipt" };

export async function schedulePaymentCheck(orderId: number, kind: PaymentJob["kind"] = "check") {
  if (!process.env.VERCEL) return;
  await send("order-payments", { orderId, kind }, {
    delaySeconds: 60, retentionSeconds: 86400,
    idempotencyKey: `${kind}-${orderId}`
  });
}
