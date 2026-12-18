import type { Product } from "@/db/products";

const clothingTypes: Record<string, string> = {
  blusa: "Blusa", blusas: "Blusa",
  conjunto: "Conjunto", conjuntos: "Conjunto",
  saia: "Saia", saias: "Saia",
  salopete: "Salopete", salopetes: "Salopete",
  vestido: "Vestido", vestidos: "Vestido"
};

export function productSeoTitle(product: Pick<Product, "category" | "name" | "sizes">, storeName: string) {
  const category = product.category.trim().toLowerCase();
  const type = Object.hasOwn(clothingTypes, category) ? clothingTypes[category] : undefined;
  if (!type) return `${product.name} | ${storeName}`;

  const sizes = [...new Set(product.sizes.map(({ size }) => size.trim())
    .filter(size => /^\d{1,2}$/.test(size)).map(Number))].sort((a, b) => a - b);
  const first = sizes.at(0);
  const last = sizes.at(-1);
  const sizeText = sizes.length > 1 ? ` ${first} ao ${last}` : sizes.length === 1 ? ` Tamanho ${first}` : "";
  const model = product.name.trim().replace(new RegExp(`^${type}(?:\\s+Infantil)?(?=\\s|$)`, "i"), "").trim();
  return [`${type} Infantil${sizeText}`, model, storeName].filter(Boolean).join(" | ");
}
