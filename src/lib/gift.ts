import type { GiftPromotion } from "./promotions";
import { stockProblem } from "./stock-check";

type StockLine = Parameters<typeof stockProblem>[0][number];
type GiftProduct = Parameters<typeof stockProblem>[1][number];

export function orderGift<T extends GiftProduct>(promotion: GiftPromotion | null, subtotal: number, products: T[], paid: StockLine[]) {
  if (!promotion || !paid.length || Math.round(subtotal * 100) < Math.round(promotion.minSubtotal * 100)) return null;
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
