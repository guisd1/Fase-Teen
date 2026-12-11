import { FIRST_VISIT_CODE } from "./coupon";

/** Promoções da loja, editadas no painel (aba Promoções). Seguro para o navegador. */
export interface Promotions {
  /** Desconto no frete para compras a partir do mínimo em produtos. */
  shippingDiscount: { minSubtotal: number; percent: number } | null;
  gift: GiftPromotion | null;
  /** Código do cupom mostrado a quem assina a newsletter (null = sem cupom). */
  welcomeCoupon: string | null;
  firstVisitCouponCode: string;
  firstVisitCoupon: { active: boolean; type: "percent" | "fixed"; value: number } | null;
  /** Próximo lançamento: contagem regressiva na página inicial. */
  launch: { title: string; date: string } | null;
  /** "Últimas X no tamanho M" na página do produto quando o estoque do tamanho é até este número (null = desligado). */
  lowStockLimit: number | null;
  /** Promoção relâmpago: barra com cronômetro no topo e desconto nos produtos participantes. */
  flash: FlashSale | null;
}

export interface GiftPromotion {
  productId: number;
  minSubtotal: number;
}

export interface FlashSale {
  /** Desligada no painel: a configuração fica guardada, mas nada aparece e o desconto não vale. */
  active: boolean;
  /** Texto da barra, ex.: "Só hoje: 20% OFF em moletons". */
  text: string;
  /** Para onde a barra leva ao tocar (null = não é clicável). */
  link: string | null;
  percent: number;
  startsAt: string;
  endsAt: string;
  productIds: number[];
}

export const DEFAULT_PROMOTIONS: Promotions = { shippingDiscount: null, gift: null, welcomeCoupon: "BEMVINDA10", firstVisitCouponCode: FIRST_VISIT_CODE, firstVisitCoupon: null, launch: null, lowStockLimit: 5, flash: null };

/** A promoção relâmpago está valendo neste instante? */
export const flashLive = (flash: FlashSale | null, now: number) =>
  Boolean(flash?.active && now >= Date.parse(flash.startsAt) && now < Date.parse(flash.endsAt));

export function discountedFreight(price: number, percent: number) {
  const cents = Math.round(price * 100);
  return (cents - Math.min(Math.max(0, cents - 1), Math.round(cents * percent / 100))) / 100;
}
