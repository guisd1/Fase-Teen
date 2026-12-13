import { ASAAS_MINIMUM_PAYMENT } from "./asaas-validation";

export const ASAAS_INSTALLMENTS = 6;
const MINIMUM_INSTALLMENT_CENTS = ASAAS_MINIMUM_PAYMENT * 100;

export function asaasCardInstallments(total: number) {
  const cents = Math.round(total * 100);
  return Math.max(1, Math.min(ASAAS_INSTALLMENTS, Math.floor(cents / MINIMUM_INSTALLMENT_CENTS)));
}
