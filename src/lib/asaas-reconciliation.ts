import { syncParts } from "./split-payments";
import { applyPayment, closeAsaasCheckout, isOpenPayment } from "@/db/orders";
import type { OrderRow } from "@/db/schema";
import { approvedAsaasPix, asaasCardCharges, asaasSandbox, deleteAsaasPix, getAsaasPix } from "./asaas";

export async function reconcileAsaasOrder(order: OrderRow) {
  if (!isOpenPayment(order) || !order.paymentId || order.paymentData?.provider !== "asaas") return false;
  const data = order.paymentData;
  if (data.sandbox !== undefined && data.sandbox !== asaasSandbox()) return false;
  if (order.paymentMethod === "split") return syncParts(order);
  const until = Date.parse(data.reservedUntil ?? "");
  if (order.paymentMethod === "card") {
    const charges = await asaasCardCharges(order.paymentId);
    // Após o prazo do checkout e uma margem, só liberar se não houver cobrança em processamento.
    if (!charges.length && Date.now() > until + 3 * 60_000) return closeAsaasCheckout(order.id, "expired");
    if (!charges.length || charges.some(p => p.billingType !== "CREDIT_CARD" ||
        (p.checkoutSession && p.checkoutSession !== order.paymentId) ||
        !["CONFIRMED", "RECEIVED"].includes(p.status) || !(p.value > 0))) return false;
    const cents = charges.reduce((sum, p) => sum + Math.round(p.value * 100), 0);
    return cents === Math.round(order.total * 100)
      ? applyPayment(order, { id: order.paymentId, status: "approved", amount: cents / 100 }) : false;
  }
  if (!data.asaasPix) return false;
  const payment = await getAsaasPix(order.paymentId);
  if (payment?.id !== order.paymentId || payment.billingType !== "PIX") return false;
  if (approvedAsaasPix(payment, order.total)) {
    return applyPayment(order, { id: order.paymentId, status: "approved", amount: payment.value });
  }
  if (payment.deleted === true) return closeAsaasCheckout(order.id, "cancelled");
  if (Date.now() >= until && payment.externalReference === order.code && ["PENDING", "OVERDUE"].includes(payment.status)) {
    const deleted = await deleteAsaasPix(order.paymentId);
    if (deleted?.deleted === true && deleted.id === order.paymentId) return closeAsaasCheckout(order.id, "expired");
  }
  return false;
}
