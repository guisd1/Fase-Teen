import { timingSafeEqual } from "node:crypto";
import type { OrderAddress } from "@/db/schema";

import { asaasCardInstallments } from "./asaas-installments";
export { ASAAS_INSTALLMENTS } from "./asaas-installments";
const CHECKOUT_MINUTES = 30;

export function asaasSandbox() {
  return process.env.ASAAS_SANDBOX === "true";
}

export function asaasConfigured() {
  if (asaasSandbox() && process.env.VERCEL_ENV === "production") return false;
  return Boolean(process.env.ASAAS_API_KEY?.trim() && (process.env.ASAAS_WEBHOOK_TOKEN?.trim().length ?? 0) >= 32);
}

export function validAsaasWebhook(received: string | null) {
  const expected = Buffer.from(process.env.ASAAS_WEBHOOK_TOKEN?.trim() ?? "");
  const actual = Buffer.from(received ?? "");
  return expected.length >= 32 && actual.length === expected.length && timingSafeEqual(actual, expected);
}

type DeliveryCustomer = { name: string; email: string; phone: string; document: string; address: OrderAddress };

async function deliveryCustomerData(customer: DeliveryCustomer) {
  const { address } = customer;
  const digits = customer.phone.replace(/\D/g, "");
  const phone = digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
  if (!/^\d{10,11}$/.test(phone) || !address.number || !address.district) return undefined;

  // O Asaas recebe o código IBGE do município. A consulta usa apenas o CEP.
  const locality = await fetch(`https://viacep.com.br/ws/${address.cep}/json/`, {
    signal: AbortSignal.timeout(2_500)
  }).then(response => response.ok ? response.json() : null).catch(() => null);
  if (locality?.uf !== address.state || !/^\d{7}$/.test(locality?.ibge ?? "")) return undefined;

  return {
    name: customer.name,
    email: customer.email,
    phone,
    cpfCnpj: customer.document,
    address: address.address,
    addressNumber: address.number,
    complement: address.complement || undefined,
    postalCode: address.cep,
    province: address.district,
    city: Number(locality.ibge)
  };
}

export async function createAsaasCheckout({ method, code, total, siteUrl, token, deliveryCustomer }: {
  method: "pix" | "card";
  code: string;
  total: number;
  siteUrl: string;
  token: string;
  deliveryCustomer?: DeliveryCustomer;
}) {
  const sandbox = asaasSandbox();
  const api = sandbox ? "https://api-sandbox.asaas.com" : "https://api.asaas.com";
  const previewHost = sandbox && process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_URL : undefined;
  const returnUrl = new URL("/pedido/" + token, previewHost ? `https://${previewHost}` : siteUrl).href;
  const customerData = deliveryCustomer ? await deliveryCustomerData(deliveryCustomer) : undefined;
  const card = method === "card";
  const installmentCount = card ? asaasCardInstallments(total) : 1;
  const installments = installmentCount > 1;
  const response = await fetch(api + "/v3/checkouts", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Fase Teen Checkout",
      access_token: process.env.ASAAS_API_KEY?.trim() ?? ""
    },
    body: JSON.stringify({
      billingTypes: [card ? "CREDIT_CARD" : "PIX"],
      chargeTypes: installments ? ["DETACHED", "INSTALLMENT"] : ["DETACHED"],
      ...(installments ? { installment: { maxInstallmentCount: installmentCount } } : {}),
      minutesToExpire: CHECKOUT_MINUTES,
      externalReference: code,
      customerData,
      callback: { successUrl: returnUrl, cancelUrl: returnUrl, expiredUrl: returnUrl },
      items: [{ name: "Pedido " + code + " - Fase Teen", description: "Total do pedido", quantity: 1, value: total }]
    })
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const code = body?.errors?.[0]?.code;
    const detail = typeof code === "string" && /^[a-zA-Z_0-9]{1,60}$/.test(code) ? `, código ${code}` : "";
    const description = body?.errors?.[0]?.description;
    const fields = typeof description === "string"
      ? description.match(/\b(?:billingTypes|chargeTypes|minutesToExpire|externalReference|callback|successUrl|cancelUrl|expiredUrl|items|quantity|value|installment|maxInstallmentCount|customerData|cpfCnpj|postalCode|addressNumber|province|city|autoRedirect|phone|email|nome|endereço|telefone|cidade|CPF|CEP|valor)\b/gi)
      : null;
    const hints = fields ? `, campos citados: ${[...new Set(fields)].join(", ")}` : "";
    throw new Error(`Asaas recusou a criação do checkout (${method}, HTTP ${response.status}${detail}${hints}).`);
  }
  const checkout = await response.json();
  if (typeof checkout.id !== "string" || !checkout.id) throw new Error("O Asaas não retornou o identificador do checkout.");

  const origin = sandbox ? "https://sandbox.asaas.com" : "https://asaas.com";
  const returnedLink = typeof checkout.link === "string" ? URL.parse(checkout.link) : null;
  if (returnedLink?.origin === origin && returnedLink.pathname.startsWith("/checkoutSession/show")) {
    return { id: checkout.id, url: returnedLink.href };
  }
  const url = new URL("/checkoutSession/show", origin);
  url.searchParams.set("id", checkout.id);
  return { id: checkout.id, url: url.href };
}
