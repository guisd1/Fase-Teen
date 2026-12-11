/*
  Preço com a taxa do Mercado Pago embutida.
  O administrador cadastra quanto quer RECEBER por produto; o site mostra o
  preço já com a taxa, de modo que, depois que o Mercado Pago desconta a
  tarifa, sobra pelo menos o valor cadastrado:
    preço = valor a receber ÷ (1 − taxa), arredondado para cima até ,90
  Ex.: R$ 100 com 4,98% no cartão → R$ 105,25 → R$ 105,90; com 0,99% no Pix → R$ 101,00 → R$ 101,90.
*/

export interface PaymentFees {
  /** Tarifa do Pix no Mercado Pago (%). */
  pixPercent: number;
  /** Tarifa do cartão de crédito à vista no Mercado Pago (%), conforme o prazo de recebimento. */
  cardPercent: number;
}

/** Valores de referência do Mercado Pago (ajustáveis no painel). */
export const DEFAULT_FEES: PaymentFees = { pixPercent: 0.99, cardPercent: 4.98 };

/** Sem Mercado Pago não há tarifa a repassar. */
export const NO_FEES: PaymentFees = { pixPercent: 0, cardPercent: 0 };

/** Valor a receber + taxa, arredondado para cima no centavo (nunca recebe menos). */
export function withFee(net: number, percent: number) {
  if (!percent) return Math.round(net * 100) / 100;
  return Math.ceil(net / (1 - percent / 100) * 100 - 1e-6) / 100;
}

/** Sobe para o próximo valor terminado em ,90 (R$ 242,42 → R$ 242,90). */
export function endIn90(value: number) {
  const cents = Math.round(value * 100);
  return (Math.ceil((cents - 90) / 100) * 100 + 90) / 100;
}

/**
 * Preço no cartão (e o preço mostrado no site): valor a receber + taxa do cartão, até ,90.
 * Sem taxa (loja sem Mercado Pago), o preço fica exatamente como foi cadastrado.
 */
export const cardPrice = (net: number, fees: PaymentFees) =>
  fees.cardPercent ? endIn90(withFee(net, fees.cardPercent)) : withFee(net, 0);

/**
 * Preço no Pix: valor a receber + taxa do Pix, arredondado para cima até ,90.
 * Nunca passa do preço no cartão.
 */
export const pixPrice = (net: number, fees: PaymentFees) =>
  Math.min(endIn90(withFee(net, fees.pixPercent)), cardPrice(net, fees));

/** Valida uma taxa digitada no painel ("4,98" ou "4.98"). */
export function parseFee(value: string, label: string) {
  const n = Number(value.trim().replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n >= 30) throw new Error(`${label}: informe uma porcentagem entre 0 e 30.`);
  return Math.round(n * 100) / 100;
}

export type MarkupType = "percent" | "fixed";

/**
 * Valor a receber a partir do custo da peça e do mark-up:
 *   percent: custo × (1 + mark-up / 100)   ex.: 80 com 100% → 160
 *   fixed:   custo + mark-up               ex.: 80 + 70     → 150
 */
export function priceFromMarkup(cost: number, type: MarkupType, markup: number) {
  const value = type === "percent" ? cost * (1 + markup / 100) : cost + markup;
  return Math.round(value * 100) / 100;
}
