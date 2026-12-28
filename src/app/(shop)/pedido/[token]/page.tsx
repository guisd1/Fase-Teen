import { orderTracking } from "@/lib/order-messages";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getOrderByToken } from "@/db/orders";
import OrderTracker from "@/components/OrderTracker";

export const dynamic = "force-dynamic";

// Página pessoal do cliente: fica fora do Google.
export const metadata: Metadata = { title: "Seu pedido", robots: { index: false, follow: false } };

/** Acompanhamento do pedido (volta do checkout do cartão e link do Pix). Só com o token secreto. */
export default async function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const order = await getOrderByToken(token);
  if (!order) notFound();
  return (
    <OrderTracker
      token={token}
      order={{
        parts: !order.paidAt && order.paymentMethod === "split" ? order.paymentData?.parts : undefined,
        code: order.code,
        firstName: order.customerName.split(" ")[0],
        status: order.status,
        paymentMethod: order.paymentMethod,
        paid: Boolean(order.paidAt),
        paymentStatus: order.archived ? "expired" : order.paymentStatus,
        asaas: order.paymentData?.provider === "asaas" && !order.paymentData.asaasPix,
        items: order.items.map(i => ({ name: i.name, reference: i.reference ?? null, size: i.size, color: i.color, qty: i.qty, price: i.price, giftOriginalPrice: i.giftOriginalPrice, preorder: i.preorder })),
        subtotal: order.subtotal,
        discount: order.discount,
        paymentDiscount: order.paymentDiscount,
        freight: order.freight,
        total: order.total,
        pickup: order.deliveryMode === "pickup",
        tracking: orderTracking(order),
        pix: !order.archived && order.paymentMethod === "pix" && order.paymentData?.pixCode ? { pixCode: order.paymentData.pixCode, pixQrBase64: order.paymentData.pixQrBase64, pixExpiresAt: order.paymentData.pixExpiresAt } : null,
        checkoutUrl: !order.archived && (order.paymentMethod === "card" || order.paymentData?.provider === "asaas") ? order.paymentData?.checkoutUrl ?? null : null
      }}
    />
  );
}
