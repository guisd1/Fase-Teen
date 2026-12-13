import { getStore } from "@/stores";
import { asaasConfigured } from "./asaas";
import { mercadoPagoConfigured } from "./mercado-pago";

export function asaasSelected() {
  return getStore().id === "fase-teen" && process.env.PAYMENT_PROVIDER?.trim() === "asaas";
}

export function getPaymentProvider() {
  if (asaasSelected()) return asaasConfigured() ? "asaas" : null;
  return mercadoPagoConfigured() ? "mercado-pago" : null;
}
