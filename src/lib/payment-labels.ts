import type { OrderRow } from "@/db/schema";

const METHOD_LABELS = { whatsapp: "Combinado no WhatsApp", pix: "Pix (Mercado Pago)", card: "Cartão (Mercado Pago)" } as const;

export function paymentMethodLabel(order: Pick<OrderRow, "paymentMethod" | "paymentData">) {
  if (order.paymentMethod === "split") return "Links Asaas";
  if (order.paymentMethod === "store") return "Presencial • " + (order.paymentData?.storeMethod ?? "Loja");
  if (order.paymentData?.provider !== "asaas" || order.paymentMethod === "whatsapp") return METHOD_LABELS[order.paymentMethod];
  return order.paymentMethod === "pix" ? "Pix (Asaas)" : "Cartão (Asaas)";
}

const PAYMENT_STATUS: Record<string, string> = {
  late_payment: "Pagamento tardio • conferir",
  partial: "Pagamento parcial",
  approved: "Aprovado",
  pending: "Aguardando pagamento",
  in_process: "Em análise",
  authorized: "Autorizado",
  rejected: "Recusado",
  expired: "Expirado",
  cancelled: "Cancelado / expirado",
  refunded: "Devolvido",
  partial_refund: "Estorno parcial • conferir",
  charged_back: "Contestado (chargeback)",
  aguardando: "Cliente ainda não pagou"
};

/** Resumo do pagamento para o painel. `ok` = pago. */
export function paymentSummary(order: Pick<OrderRow, "paymentMethod" | "paymentStatus" | "paidAt">) {
  if (order.paymentMethod === "whatsapp") return { label: "WhatsApp", ok: false };
  if (isPaymentIssue(order.paymentStatus)) return { label: PAYMENT_STATUS[order.paymentStatus!], ok: false };
  if (order.paidAt) return { label: "Pago", ok: true };
  return { label: PAYMENT_STATUS[order.paymentStatus ?? ""] ?? "Aguardando pagamento", ok: false };
}

export function isPaymentIssue(status: string | null) {
  return status === "late_payment" || status === "refunded" || status === "charged_back" || status === "partial_refund";
}
