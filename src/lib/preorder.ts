import type { ProductSize } from "@/db/schema";

export const PREORDER_DAYS = 7;

export function isPreorder(product: { sizes: ProductSize[] }, size: string) {
  return product.sizes.some(entry => entry.size === size && entry.preorder === true);
}
