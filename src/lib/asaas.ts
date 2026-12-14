import { timingSafeEqual } from "node:crypto";
import { asaasPhone } from "./asaas-validation";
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

type CheckoutCustomer = { name: string; email: string; phone: string; document: string | null; address: OrderAddress | null };

async function checkoutCustomerData(customer: CheckoutCustomer) {
  const { address } = customer;
  const identification = {
    name: customer.name,
    email: customer.email,
    phone: asaasPhone(customer.phone) ?? undefined,
    cpfCnpj: customer.document ?? undefined
  };
  if (!address) return identification;

  // O Asaas recebe o código IBGE do município. A consulta usa apenas o CEP.
  const locality = await fetch(`https://viacep.com.br/ws/${address.cep}/json/`, {
    signal: AbortSignal.timeout(2_500)
  }).then(response => response.ok ? response.json() : null).catch(() => null);
  const city = locality?.uf === address.state && /^\d{7}$/.test(locality?.ibge ?? "") ? Number(locality.ibge) : undefined;

  return {
    ...identification,
    address: address.address,
    addressNumber: address.number,
    complement: address.complement || undefined,
    postalCode: address.cep,
    province: address.district,
    city
  };
}

export async function createAsaasCheckout({ method, code, total, siteUrl, token, customer }: {
  method: "pix" | "card";
  code: string;
  total: number;
  siteUrl: string;
  token: string;
  customer: CheckoutCustomer;
}) {
  const sandbox = asaasSandbox();
  const api = sandbox ? "https://api-sandbox.asaas.com" : "https://api.asaas.com";
  const previewHost = sandbox && process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_URL : undefined;
  const returnUrl = new URL("/pedido/" + token, previewHost ? `https://${previewHost}` : siteUrl).href;
  const customerData = customer.address ? await checkoutCustomerData(customer) : undefined;
  const registeredCustomer = !customer.address && customer.document
    ? await getOrCreateAsaasCustomer({ name: customer.name, email: customer.email, document: customer.document, phone: customer.phone })
    : undefined;
  const card = method === "card";
  const installmentCount = card ? asaasCardInstallments(total) : 1;
  const installments = installmentCount > 1;
  const sendCheckout = (data?: Awaited<ReturnType<typeof checkoutCustomerData>>, customerId?: string) => fetch(api + "/v3/checkouts", {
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
      customerData: data,
      customer: customerId,
      callback: { successUrl: returnUrl, cancelUrl: returnUrl, expiredUrl: returnUrl },
      items: [{ name: "Pedido " + code + " - Fase Teen", description: "Total do pedido", quantity: 1, value: total }]
    })
  });
  let response = await sendCheckout(customerData, registeredCustomer);
  let failure = response.ok ? null : await response.json().catch(() => null);
  // O Asaas pode rejeitar um campo opcional em algumas contas. Só tentamos de novo após uma recusa explícita.
  if (customerData && response.status === 400 && failure?.errors?.[0]?.code === "invalid_object") {
    response = await sendCheckout();
    failure = response.ok ? null : await response.json().catch(() => null);
  }
  if (!response.ok) {
    const body = failure;
    const code = body?.errors?.[0]?.code;
    const detail = typeof code === "string" && /^[a-zA-Z_0-9]{1,60}$/.test(code) ? `, código ${code}` : "";
    const description = body?.errors?.[0]?.description;
    const fields = typeof description === "string"
      ? description.match(/\b(?:billingTypes|chargeTypes|minutesToExpire|externalReference|callback|successUrl|cancelUrl|expiredUrl|items|quantity|value|installment|maxInstallmentCount|customerData|cpfCnpj|postalCode|addressNumber|province|city|autoRedirect|phone|email|name|nome|endereço|telefone|cidade|CPF|CEP|valor)\b/gi)
      : null;
    const hints = fields ? `, campos citados: ${[...new Set(fields)].join(", ")}` : "";
    throw new Error(`Asaas recusou a criação do checkout (${method}, HTTP ${response.status}${detail}${hints}).`);
  }
  const checkout = await response.json();
  if (typeof checkout.id !== "string" || !checkout.id) throw new Error("O Asaas não retornou o identificador do checkout.");

  const origin = sandbox ? "https://sandbox.asaas.com" : "https://asaas.com";
  const returnedLink = typeof checkout.link === "string" ? URL.parse(checkout.link) : null;
  const hosts = sandbox ? ["sandbox.asaas.com"] : ["asaas.com", "www.asaas.com"];
  if (returnedLink?.protocol === "https:" && hosts.includes(returnedLink.host) &&
      !returnedLink.username && !returnedLink.password &&
      /^\/(?:\d+\/)?checkoutSession\/show(?:\/[^/]+)?$/.test(returnedLink.pathname) &&
      (returnedLink.searchParams.get("id") === checkout.id || returnedLink.pathname.endsWith("/" + checkout.id))) {
    return { id: checkout.id, url: returnedLink.href };
  }
  const url = new URL("/checkoutSession/show", origin);
  url.searchParams.set("id", checkout.id);
  return { id: checkout.id, url: url.href };
}

type AsaasPayer = { name: string; email: string; document: string; phone?: string };

async function asaasPaymentRequest(path: string, method = "GET", body?: object) {
  const base = asaasSandbox() ? "https://api-sandbox.asaas.com" : "https://api.asaas.com";
  const response = await fetch(base + "/v3" + path, {
    method, cache: "no-store", signal: AbortSignal.timeout(8_000),
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Fase Teen Checkout",
      access_token: process.env.ASAAS_API_KEY?.trim() ?? ""
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const code = error?.errors?.[0]?.code;
    const detail = typeof code === "string" && /^[a-zA-Z_0-9]{1,60}$/.test(code) ? `, código ${code}` : "";
    throw new Error(`Asaas recusou ${method} (HTTP ${response.status}${detail}).`);
  }
  return response.json();
}

async function getOrCreateAsaasCustomer(payer: AsaasPayer): Promise<string> {
  const customers = await asaasPaymentRequest(`/customers?cpfCnpj=${encodeURIComponent(payer.document)}&limit=1`);
  const phone = payer.phone ? asaasPhone(payer.phone) : null;
  const customer = customers.data?.[0] ?? await asaasPaymentRequest("/customers", "POST", {
    name: payer.name, email: payer.email, cpfCnpj: payer.document, notificationDisabled: true,
    ...(phone ? (phone.length === 11 ? { mobilePhone: phone } : { phone }) : {})
  });
  if (typeof customer.id !== "string" || !customer.id) throw new Error("O Asaas não retornou o cliente.");
  return customer.id;
}

export function deleteAsaasPix(paymentId: string) {
  return asaasPaymentRequest(`/payments/${encodeURIComponent(paymentId)}`, "DELETE");
}

export async function createAsaasPix({ code, total, payer }: {
  code: string;
  total: number;
  payer: AsaasPayer;
}) {
  const customerId = await getOrCreateAsaasCustomer(payer);
  const dueDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const payment = await asaasPaymentRequest("/lean/payments", "POST", {
    customer: customerId, billingType: "PIX", value: total, dueDate, externalReference: code,
    description: `Pedido ${code} - Fase Teen`
  });
  if (typeof payment.id !== "string" || !payment.id) throw new Error("Asaas Pix não retornou a cobrança.");
  try {
    const qr = await asaasPaymentRequest(`/payments/${encodeURIComponent(payment.id)}/pixQrCode`);
    if (typeof qr.encodedImage !== "string" || !qr.encodedImage || typeof qr.payload !== "string" || !qr.payload) {
      throw new Error("Asaas Pix não retornou o QR Code.");
    }
    const rawExpiration = typeof qr.expirationDate === "string" ? qr.expirationDate.replace(" ", "T") : "";
    const expires = new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(rawExpiration) ? rawExpiration + "-03:00" : rawExpiration);
    return {
      id: payment.id,
      pixCode: qr.payload as string,
      pixQrBase64: qr.encodedImage as string,
      pixExpiresAt: Number.isFinite(expires.getTime()) ? expires.toISOString() : undefined
    };
  } catch (error) {
    await deleteAsaasPix(payment.id).catch(() => {});
    throw error;
  }
}

export function approvedAsaasPix(payment: { billingType?: string; status?: string; value?: number } | undefined, total: number) {
  return payment?.billingType === "PIX" &&
    (payment.status === "RECEIVED" || payment.status === "CONFIRMED") &&
    typeof payment.value === "number" && Number.isFinite(payment.value) &&
    Math.round(payment.value * 100) === Math.round(total * 100);
}

export async function confirmedAsaasCardTotal(checkoutId: string, orderTotal: number) {
  const result = await asaasPaymentRequest(`/payments?checkoutSession=${encodeURIComponent(checkoutId)}&limit=25`);
  if (result.hasMore || !Array.isArray(result.data) || !result.data.length) return null;
  let cents = 0;
  for (const payment of result.data) {
    if (payment?.billingType !== "CREDIT_CARD" ||
        (payment.status !== "CONFIRMED" && payment.status !== "RECEIVED") ||
        typeof payment.value !== "number" || !Number.isFinite(payment.value) || payment.value <= 0) return null;
    cents += Math.round(payment.value * 100);
  }
  return cents === Math.round(orderTotal * 100) ? cents / 100 : null;
}

export function getAsaasPix(paymentId: string) {
  return asaasPaymentRequest(`/payments/${encodeURIComponent(paymentId)}`);
}
