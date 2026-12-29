import type { Product } from "@/db/products";
import type { Benefit } from "@/stores/types";
import type { Promotions } from "./promotions";
import { couponLabel } from "./coupon";
import { availableGift } from "./gift";
import { money } from "./format";

export function giftOffers(gifts: Promotions["gifts"], products: Product[], paid: Parameters<typeof availableGift>[2] = []) {
  return [...gifts].sort((a, b) => a.minSubtotal - b.minSubtotal).flatMap((tier, i, tiers) => {
    const gift = availableGift(tier, products, paid);
    if (!gift) return [];
    const next = tiers[i + 1];
    const range = next
      ? `de ${money(tier.minSubtotal)} a ${money(next.minSubtotal - 0.01)}`
      : `a partir de ${money(tier.minSubtotal)}`;
    return [{ ...tier, name: gift.product.name, range }];
  });
}

export function storeBenefits(promotions: Promotions, products: Product[]) {
  const { firstVisitCoupon: coupon, firstVisitCouponCode, shippingDiscount: shipping } = promotions;
  const cards: Benefit[] = [];
  if (coupon?.active) cards.push({
    icon: "percent", title: `${couponLabel(coupon)} na primeira compra`,
    text: `Use o cupom ${firstVisitCouponCode} uma vez por CPF.`
  });
  if (shipping) cards.push({
    icon: "truck", title: `${String(shipping.percent).replace(".", ",")}% de desconto no frete`,
    text: `A partir de ${money(shipping.minSubtotal)} em peças, pelo preço de cartão após cupons.`
  });
  const offers = giftOffers(promotions.gifts, products);
  offers.forEach(({ name, range }, i) => cards.push({
    icon: i === 0 && offers.length > 1 ? "bag" : "gift",
    title: `${name} de brinde`, text: `Em compras ${range}.`
  }));
  return { cards, hasGifts: offers.length > 0 };
}
