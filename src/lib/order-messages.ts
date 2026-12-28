import type { OrderRow, OrderStatus } from "@/db/schema";
import type { StoreConfig } from "@/stores/types";

type Shipment = Pick<OrderRow, "trackingCode" | "deliveryMode" | "label" | "shipping">;

export function orderTracking(order: Shipment) {
  if (order.deliveryMode === "pickup") return null;
  const label = order.label;
  const inactive = label && ["canceled", "expired"].includes(label.status);
  const manual = order.trackingCode?.trim();
  if (inactive && manual === label.tracking?.trim()) return null;
  const code = manual || (!inactive && label?.tracking?.trim());
  if (!code) return null;
  const company = (!inactive && label?.company) || order.shipping?.company || "";
  const encoded = encodeURIComponent(code);
  if (/j\s*&?\s*t\b/i.test(company) || (!company && order.shipping?.serviceId === "33")) {
    return { code, carrier: "J&T Express", url: "https://www.jtexpress.com.br/trajectoryQuery?waybillNo=" + encoded };
  }
  if (/correios/i.test(company) || /^[A-Z]{2}\d{9}BR$/i.test(code)) {
    return { code, carrier: "Correios", url: "https://rastreamento.correios.com.br/app/index.php?objetos=" + encoded };
  }
  return { code, carrier: "Melhor Rastreio", url: "https://melhorrastreio.com.br/rastreio/" + encoded };
}

/** Número do cliente no formato do wa.me (com DDI 55). Null se não parecer um celular/telefone brasileiro. */
export function customerWhatsapp(phone: string) {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

/** Mensagem para avisar o cliente sobre o status atual do pedido. */
export function statusMessage(store: StoreConfig, order: Shipment & Pick<OrderRow, "code" | "customerName" | "status" | "publicToken">) {
  const name = order.customerName.split(" ")[0];
  const n = `seu pedido nº ${order.code} na *${store.name}*`;
  const page = store.siteUrl + "/pedido/" + order.publicToken;
  if (order.status === "enviado" && order.deliveryMode !== "pickup") {
    const tracking = orderTracking(order);
    const intro = "Olá, " + name + "! 💜 " + capitalize(n) + " foi enviado!";
    if (!tracking) return intro + "\n\nVocê pode acompanhar seu pedido no site. O código de rastreio aparecerá lá assim que estiver disponível.\n" + page;
    return [
      intro,
      "No nosso site, você pode acompanhar seu pedido e consultar o código de rastreio.\n" + page,
      "📦 Código de rastreio: *" + tracking.code + "*",
      "Rastreie sua entrega " + (tracking.carrier === "J&T Express" ? "na " : tracking.carrier === "Correios" ? "nos " : "no ") + tracking.carrier + ":\n" + tracking.url
    ].join("\n\n");
  }
  const texts: Record<OrderStatus, string> = {
    pendente: `Olá, ${name}! Recebemos ${n}. Já vamos conferir o estoque e te passar os dados para pagamento.`,
    preparacao: `Olá, ${name}! O pagamento de ${n} foi confirmado e ele já está em preparação.`,
    enviado: `Olá, ${name}! ${capitalize(n)} está pronto para retirada na loja.`,
    entregue: `Olá, ${name}! ${capitalize(n)} foi entregue. Esperamos que você ame! Se puder, conta pra gente o que achou avaliando o produto no site.`,
    cancelado: `Olá, ${name}. ${capitalize(n)} foi cancelado. Se tiver qualquer dúvida, é só chamar por aqui.`
  };
  // Link da página do pedido (status, pagamento e rastreio), menos em pedido cancelado.
  const link = order.status === "cancelado" ? "" : `

Acompanhe seu pedido: ${page}`;
  return texts[order.status] + link;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
