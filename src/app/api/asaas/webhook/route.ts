import { revalidatePath } from "next/cache";
import { applyPayment, closeAsaasCheckout, getOrderByAsaasCheckout } from "@/db/orders";
import { approvedAsaasPix, validAsaasWebhook } from "@/lib/asaas";
import { getStore } from "@/stores";

export async function POST(request: Request) {
  if (getStore().id !== "fase-teen" || !validAsaasWebhook(request.headers.get("asaas-access-token"))) {
    return new Response(null, { status: 401 });
  }

  const payload = await request.json().catch(() => null);
  const event = payload?.event;
  if (event === "PAYMENT_CONFIRMED" || event === "PAYMENT_RECEIVED") {
    const payment = payload?.payment;
    if (typeof payment?.id !== "string" || !payment.id) return new Response(null, { status: 400 });
    const order = await getOrderByAsaasCheckout(payment.id);
    if (order?.paymentData?.asaasPix && !order.paidAt && approvedAsaasPix(payment, order.total)) {
      if (await applyPayment(order, { id: payment.id, status: "approved", amount: payment.value })) revalidatePath("/", "layout");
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
  if (event === "PAYMENT_CONFIRMED" || event === "PAYMENT_RECEIVED") {
    const payment = payload?.payment;
    if (typeof payment?.id !== "string" || !payment.id) return new Response(null, { status: 400 });
    const order = await getOrderByAsaasCheckout(payment.id);
    if (order?.paymentData?.asaasPix && !order.paidAt && approvedAsaasPix(payment, order.total)) {
      if (await applyPayment(order, { id: payment.id, status: "approved", amount: payment.value })) revalidatePath("/", "layout");
    }
    return new Response(null, { status: 200 });
  }
  if (event !== "CHECKOUT_PAID") {
    await closeAsaasCheckout(order.id, event === "CHECKOUT_EXPIRED" ? "expired" : "cancelled");
    return new Response(null, { status: 200 });
  }

  const items = checkout.items;
  const line = Array.isArray(items) && items.length === 1 ? items[0] : null;
  const amount = line?.value;
  if (line?.quantity !== 1 || typeof amount !== "number" || !Number.isFinite(amount) ||
      Math.round(amount * 100) !== Math.round(order.total * 100)) {
    console.error("Valor divergente no checkout Asaas do pedido", order.code);
    return new Response(null, { status: 422 });
  }

  if (await applyPayment(order, { id: checkout.id, status: "approved", amount })) revalidatePath("/", "layout");
  return new Response(null, { status: 200 });
}
