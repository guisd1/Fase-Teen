export const ASAAS_INSTALLMENTS = 6;
const MINIMUM_INSTALLMENT_CENTS = 500;

export function asaasCardInstallments(total: number) {
  const cents = Math.round(total * 100);
  return Math.max(1, Math.min(ASAAS_INSTALLMENTS, Math.floor(cents / MINIMUM_INSTALLMENT_CENTS)));
}
