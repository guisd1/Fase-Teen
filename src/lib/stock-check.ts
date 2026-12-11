import type { ProductSize } from "@/db/schema";

type StockProduct = { sizes: ProductSize[]; colors: string[] };

export function variantStock(product: StockProduct, size: string, color: string): number {
  if (product.colors.length ? !product.colors.includes(color) : color !== "") return 0;
  if (!product.sizes.length) return Infinity;
  const entry = product.sizes.find(s => s.size === size);
  if (!entry) return 0;
  return Math.max(0, entry.stockByColor ? (Object.hasOwn(entry.stockByColor, color) ? entry.stockByColor[color] : 0) : entry.stock);
}

export function availableSizeStock(size: ProductSize): number {
  return size.stockByColor
    ? Object.values(size.stockByColor).reduce((total, stock) => total + Math.max(0, stock), 0)
    : Math.max(0, size.stock);
}

type RequestedItem = { productId: number; size: string; color: string; qty: number };

export function stockProblem(items: RequestedItem[], catalog: (StockProduct & { id: number; name: string })[]): string | null {
  const wanted = new Map<string, { label: string; stock: number; qty: number }>();
  for (const { productId, size, color, qty } of items) {
    const product = catalog.find(p => p.id === productId);
    if (!product) continue;
    const entry = product.sizes.find(s => s.size === size);
    const validColor = product.colors.length ? product.colors.includes(color) : color === "";
    const variant = entry?.stockByColor || !validColor ? color : null;
    const key = JSON.stringify([productId, size, variant]);
    const existing = wanted.get(key);
    if (existing) existing.qty += qty;
    else {
      const options = [size && `tamanho ${size}`, variant].filter(Boolean).join(", ");
      wanted.set(key, {
        label: options ? `${product.name} (${options})` : product.name,
        stock: variantStock(product, size, color),
        qty
      });
    }
  }
  for (const { label, qty, stock } of wanted.values()) {
    if (qty <= stock) continue;
    return stock === 0
      ? `${label} está indisponível. Remova do carrinho para continuar.`
      : `${label}: estoque disponível de ${stock}. Diminua a quantidade no carrinho para continuar.`;
  }
  return null;
}
