export const ASAAS_MINIMUM_PAYMENT = 5;

export const ASAAS_NAME_ERROR = "Informe seu nome completo, com nome e sobrenome.";
export const ASAAS_PHONE_ERROR = "Informe um WhatsApp válido com DDD.";
export const ASAAS_MINIMUM_ERROR = "O valor mínimo para pagar por Pix ou cartão é R$ 5,00. Ajuste o carrinho ou finalize pelo WhatsApp.";

export function isAsaasFullName(value: string) {
  const words = value.trim().split(/\s+/);
  return words.length >= 2 && words.every(word => /^[\p{L}\p{M}]+(?:[.'’\x2D][\p{L}\p{M}]+)*\.?$/u.test(word));
}

export function asaasPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  const local = digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
  return /^[1-9]\d{9,10}$/.test(local) ? local : null;
}
