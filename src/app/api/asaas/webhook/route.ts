import { revalidatePath } from "next/cache";
import { syncParts } from "@/lib/split-payments";
import { findPaymentPart, applyPayment, flagPaymentIssue, closeAsaasCheckout, getOrderByAsaasCheckout } from "@/db/orders";
import { approvedAsaasPix, asaasCardCharges, validAsaasWebhook } from "@/lib/asaas";
import { reconcileAsaasOrder } from "@/lib/asaas-reconciliation";
import { getStore } from "@/stores";

export async function POST(request: Request) {
  if (getStore().id !== "fase-teen" || !validAsaasWebhook(request.headers.get("asaas-access-token"))) {
    return new Response(null, { status: 401 });
  }

  const payload = await request.json().catch(() => null);
  const event = payload?.event;
  const session = payload?.checkout?.id ?? payload?.payment?.checkoutSession;
  if (typeof session === "string" && session) {
    const split = await findPaymentPart(session);
    if (split) {
      const part = split.paymentData?.parts?.find(p => p.id === session);
      const lines = payload?.checkout?.items;
      if (event === "CHECKOUT_PAID" && part && Array.isArray(lines) && lines.length === 1 &&
          lines[0]?.quantity === 1 && Math.round(lines[0].value * 100) === part.cents) {
        await syncParts(split, { id: session, status: "paid" });
      } else if (event === "CHECKOUT_EXPIRED" || event === "CHECKOUT_CANCELED") {
        await syncParts(split, { id: session, status: "expired" });
      } else if (["CHECKOUT_PAID", "PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(event)) {
        await syncParts(split);
      } else if (["PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED",
        "PAYMENT_CHARGEBACK_DISPUTE", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL"].includes(event)) {
        await flagPaymentIssue(split, event.includes("REFUND") ? "partial_refund" : "charged_back");
      }
      revalidatePath("/", "layout");
      return new Response(null, {status:200});
    }
  }
  if (["PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED",
      "PAYMENT_CHARGEBACK_DISPUTE", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "PAYMENT_DELETED"].includes(event)) {
    const p = payload.payment;
    const pix = p?.billingType === "PIX";
    const key = pix ? p.id : p?.checkoutSession;
    const order = typeof key === "string" && key ? await getOrderByAsaasCheckout(key) : null;
    if (!order || Boolean(order.paymentData?.asaasPix) !== pix) return new Response(null, { status: 200 });
    if (event === "PAYMENT_DELETED") {
      if (pix) await closeAsaasCheckout(order.id, "cancelled");
    } else if (event === "PAYMENT_REFUNDED") {
      const charges = pix ? [p] : await asaasCardCharges(key);
      const full = charges.every(c => c.status === "REFUNDED") &&
        charges.reduce((sum, c) => sum + Math.round(c.value * 100), 0) === Math.round(order.total * 100);
      await flagPaymentIssue(order, full ? "refunded" : "partial_refund");
    } else {
      await flagPaymentIssue(order, event === "PAYMENT_PARTIALLY_REFUNDED" ? "partial_refund" : "charged_back");
    }
    revalidatePath("/", "layout");
    return new Response(null, { status: 200 });
  }
  if (event === "PAYMENT_CONFIRMED" || event === "PAYMENT_RECEIVED") {
    const payment = payload?.payment;
    if (typeof payment?.id !== "string" || !payment.id) return new Response(null, { status: 400 });
    if (payment.billingType === "PIX") {
      const order = await getOrderByAsaasCheckout(payment.id);
      if (order?.paymentData?.asaasPix && !order.paidAt && approvedAsaasPix(payment, order.total)) {
        if (await applyPayment(order, { id: payment.id, status: "approved", amount: payment.value })) revalidatePath("/", "layout");
      }
    }
    if (payment.billingType === "CREDIT_CARD" && typeof payment.checkoutSession === "string") {
      const order = await getOrderByAsaasCheckout(payment.checkoutSession);
      if (order?.paymentMethod === "card" && await reconcileAsaasOrder(order)) revalidatePath("/", "layout");
    }
    return new Response(null, { status: 200 });
  }
  if (event !== "CHECKOUT_PAID" && event !== "CHECKOUT_EXPIRED" && event !== "CHECKOUT_CANCELED") {
    return new Response(null, { status: 200 });
  }
  const checkout = payload?.checkout;
  if (typeof checkout?.id !== "string" || !checkout.id) return new Response(null, { status: 400 });

  const order = await getOrderByAsaasCheckout(checkout.id);
  if (!order || order.paidAt || order.paymentData?.asaasPix) return new Response(null, { status: 200 });
  if (event !== "CHECKOUT_PAID") {
    revalidatePath("/", "layout");
    await closeAsaasCheckout(order.id, event === "CHECKOUT_EXPIRED" ? "expired" : "cancelled");
    return new Response(null, { status: 200 });
  }

  const items = checkout.items;
  const line = Array.isArray(items) && items.length === 1 ? items[0] : null;
  const amount = line?.value;
  const matches = line?.quantity === 1 && typeof amount === "number" && Number.isFinite(amount) &&
    Math.round(amount * 100) === Math.round(order.total * 100);
  const confirmed = matches
    ? await applyPayment(order, { id: checkout.id, status: "approved", amount })
    : await reconcileAsaasOrder(order);
  if (confirmed) revalidatePath("/", "layout");
  else if (!matches) {
    console.error("Não foi possível conciliar o total do checkout Asaas do pedido", order.code);
    return new Response(null, { status: 422 });
  }
  return new Response(null, { status: 200 });
}
