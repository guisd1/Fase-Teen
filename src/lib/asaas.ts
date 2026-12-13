import { timingSafeEqual } from "node:crypto";

export const ASAAS_INSTALLMENTS = 5;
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

export async function createAsaasCheckout({ method, code, total, siteUrl, token }: {
  method: "pix" | "card";
  code: string;
  total: number;
  siteUrl: string;
  token: string;
}) {
  const sandbox = asaasSandbox();
  const api = sandbox ? "https://api-sandbox.asaas.com" : "https://api.asaas.com";
  const returnUrl = new URL("/pedido/" + token, siteUrl).href;
  const card = method === "card";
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
      chargeTypes: card ? ["DETACHED", "INSTALLMENT"] : ["DETACHED"],
      ...(card ? { installment: { maxInstallmentCount: ASAAS_INSTALLMENTS } } : {}),
      minutesToExpire: CHECKOUT_MINUTES,
      externalReference: code,
      callback: { successUrl: returnUrl, cancelUrl: returnUrl, expiredUrl: returnUrl },
      items: [{ name: "Pedido " + code + " - Fase Teen", description: "Total do pedido", quantity: 1, value: total }]
    })
  });
  if (!response.ok) throw new Error("Asaas recusou a criação do checkout (HTTP " + response.status + ").");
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
