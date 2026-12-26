import { applyPayment, closeAsaasCheckout, updateParts } from "@/db/orders";
import { asaasCardCharges, asaasSandbox, createAsaasCheckout } from "./asaas";
import { getStore } from "@/stores";
import type { OrderRow, PaymentPart } from "@/db/schema";

export type PartQuote = Pick<PaymentPart, "label" | "method" | "cents">;

export async function issuePart(order: Pick<OrderRow,"code" | "publicToken">, part: PartQuote, index: number): Promise<PaymentPart> {
  const checkout = await createAsaasCheckout({
    method: part.method, code: order.code + "-" + (index+1), total: part.cents / 100,
    siteUrl: getStore().siteUrl, token: order.publicToken, description: part.label.slice(0,180)
  });
  return { ...part, ...checkout, status: "open", expires: Date.now() + 1800000 };
}

export async function syncParts(order: OrderRow, event?: { id: string; status: "paid" | "expired" }) {
  const data = order.paymentData;
  if (!data?.parts?.length || data.sandbox !== asaasSandbox() || order.paidAt) return false;
  const changes = new Map<string,PaymentPart>();
  if (event) {
    const part = data.parts.find(p => p.id === event.id);
    if (part) changes.set(part.id, { ...part, status: event.status });
  } else {
    // Uma consulta por link aberto. Nunca somar parcelas de links diferentes.
    const results = await Promise.allSettled(data.parts.map(async part => {
      if (part.status !== "open") return;
      const charges = await asaasCardCharges(part.id);
      if (!charges.length) {
        if (Date.now() > part.expires + 180000) changes.set(part.id,{...part,status:"expired"});
        return;
      }
      if (charges.some(c => (c.checkoutSession && c.checkoutSession !== part.id) ||
        c.billingType !== (part.method === "pix" ? "PIX" : "CREDIT_CARD") ||
        !["CONFIRMED","RECEIVED"].includes(c.status) || !(c.value > 0))) return;
      if (charges.reduce((sum,c) => sum + Math.round(c.value * 100),0) === part.cents)
        changes.set(part.id,{...part,status:"paid"});
    }));
    if (results.some(r => r.status === "rejected")) console.error("Erro ao consultar links do pedido", order.code);
  }
  const current = changes.size ? await updateParts(order.id, changes) : order;
  const parts = current?.paymentData?.parts;
  if (!current?.paymentId || !parts?.length) return false;
  if (parts.every(p => p.status === "paid"))
    return applyPayment(current,{id:current.paymentId,amount:current.total,status:"approved"});
  if (parts.every(p => p.status === "expired")) return closeAsaasCheckout(current.id,"expired");
  return false;
}
