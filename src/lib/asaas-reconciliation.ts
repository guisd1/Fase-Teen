import { applyPayment } from "@/db/orders";
import type { OrderRow } from "@/db/schema";
import { approvedAsaasPix, confirmedAsaasCardTotal, getAsaasPix } from "./asaas";

export async function reconcileAsaasOrder(order: OrderRow) {
  if (order.paidAt || !order.paymentId || order.paymentData?.provider !== "asaas") return false;
  if (order.paymentMethod === "card") {
    const amount = await confirmedAsaasCardTotal(order.paymentId, order.total);
    return amount !== null ? applyPayment(order, { id: order.paymentId, status: "approved", amount }) : false;
  }
  if (!order.paymentData.asaasPix) return false;
  const payment = await getAsaasPix(order.paymentId);
  return approvedAsaasPix(payment, order.total)
    ? applyPayment(order, { id: order.paymentId, status: "approved", amount: payment.value })
    : false;
}
