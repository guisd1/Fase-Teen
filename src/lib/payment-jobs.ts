import { send } from "@vercel/queue";

export type PaymentJob = { orderId: number; kind: "check" | "mail" | "receipt" };

export async function schedulePaymentCheck(orderId: number, kind: PaymentJob["kind"] = "check", suffix = "") {
  if (!process.env.VERCEL) return;
  // A chave permite repetir o envio se a resposta da fila se perder.
  const enqueue = () => send("order-payments", { orderId, kind }, {
    delaySeconds: 60, retentionSeconds: 86400,
    idempotencyKey: `${kind}-${orderId}${suffix}`
  });
  try {
    await enqueue();
  } catch {
    await enqueue();
  }
}
