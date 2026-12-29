import type { GiftPromotion } from "./promotions";
import { stockProblem } from "./stock-check";

type StockLine = Parameters<typeof stockProblem>[0][number];
type GiftProduct = Parameters<typeof stockProblem>[1][number];

export function giftTier(gifts: GiftPromotion[], subtotal: number) {
  const cents = Math.round(subtotal * 100);
  return gifts.reduce<GiftPromotion | null>((tier, gift) =>
    Math.round(gift.minSubtotal * 100) <= cents && (!tier || gift.minSubtotal > tier.minSubtotal) ? gift : tier, null);
}

export function orderGift<T extends GiftProduct>(gifts: GiftPromotion[], subtotal: number, products: T[], paid: StockLine[]) {
  const promotion = giftTier(gifts, subtotal);
  if (!promotion || !paid.length) return null;
  return availableGift(promotion, products, paid);
}

export function availableGift<T extends GiftProduct>(promotion: GiftPromotion, products: T[], paid: StockLine[] = []) {
  const product = products.find(p => p.id === promotion.productId);
  if (!product) return null;
  const colors = product.colors.length ? product.colors : [""];
  for (const size of product.sizes.length ? product.sizes.filter(s => !s.preorder).map(s => s.size) : [""]) {
    for (const color of colors) {
      const line = { productId: product.id, size, color, qty: 1 };
      if (!stockProblem([...paid, line], [product])) return { ...line, product };
    }
  }
  return null;
}
