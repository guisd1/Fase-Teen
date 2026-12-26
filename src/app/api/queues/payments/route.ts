import { handleCallback } from "@vercel/queue";
import { revalidatePath } from "next/cache";
import { adminGetOrder, deliverPaymentMail, discardOrder, isOpenPayment } from "@/db/orders";
import { reconcileAsaasOrder } from "@/lib/asaas-reconciliation";
import { sendBuyerOrderLinks } from "@/lib/order-email";
import type { PaymentJob } from "@/lib/payment-jobs";

class Pending extends Error {
  constructor(readonly delay: number) { super("Aguardando confirmação"); }
}

export const POST = handleCallback(async (job: PaymentJob) => {
  if (!Number.isSafeInteger(job?.orderId)) return;
  const order = await adminGetOrder(job.orderId);
  if (!order) return;
  if (job.kind === "receipt") {
    if (!order.customerEmail || order.paidAt || (!isOpenPayment(order) && order.paymentMethod !== "whatsapp")) return;
    if (await sendBuyerOrderLinks(order.customerEmail, [order], order.paymentMethod === "whatsapp" ? "whatsapp" : "pending") === false)
      throw new Error("Falha no envio do pedido");
    return;
  }
  if (job.kind === "check" && isOpenPayment(order) && order.paymentData?.reservedUntil) {
    const remaining = Math.ceil((Date.parse(order.paymentData.reservedUntil) - Date.now()) / 1000);
    if (!order.paymentId) {
      if (remaining > 1500) throw new Pending(60);
      await discardOrder(order.id);
    } else if (order.paymentStatus === "partial" && order.paymentData.parts?.every(p => p.status !== "open") &&
        order.paymentData.parts.some(p => p.status === "expired")) {
      return;
    } else if (await reconcileAsaasOrder(order)) {
      revalidatePath("/", "layout");
    } else {
      throw new Pending(remaining < -600 ? 900 : remaining > 0 ? Math.min(180, remaining + 1) : 60);
    }
  }
  if (!await deliverPaymentMail(order.id)) throw new Error("Falha no envio da confirmação");
}, {
  retry: (error, meta) => ({ afterSeconds: error instanceof Pending ? error.delay : Math.min(900, 30 * 2 ** Math.min(5, meta.deliveryCount)) })
});
