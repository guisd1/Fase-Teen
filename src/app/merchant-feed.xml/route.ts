import { createHash } from "node:crypto";
import { hasDatabase } from "@/db/client";
import { getProducts } from "@/db/products";
import { mainImage } from "@/lib/product-media";
import { variantStock } from "@/lib/stock-check";
import { getStore } from "@/stores";

export const dynamic = "force-dynamic";

const xml = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/[<>&"']/g, character => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[character]!);

const field = (name: string, value: string) => `<g:${name}>${xml(value)}</g:${name}>`;
const clothing = /^(?:vestidos?|saias?|blusas?|conjuntos?|salopetes?)$/i;

export async function GET() {
  if (!hasDatabase()) return new Response("Catálogo indisponível.", { status: 503 });
  const store = getStore();
  const items = (await getProducts()).flatMap(product => {
    if (!Number.isFinite(product.price) || product.price <= 0) return [];
    const apparel = store.id === "fase-teen" && clothing.test(product.category.trim());
    const sizes = product.sizes.length ? product.sizes.filter(size => !size.preorder).map(size => size.size) : [""];
    const colors = product.colors.length ? product.colors : [""];
    const grouped = Math.max(product.sizes.length, 1) * colors.length > 1;

    return sizes.flatMap(size => colors.flatMap(color => {
      const image = mainImage(product, color);
      if (!image || variantStock(product, size, color) <= 0) return [];
      const url = new URL(`/produto/${product.slug}`, store.siteUrl);
      if (size) url.searchParams.set("tamanho", size);
      if (color) url.searchParams.set("cor", color);
      const variant = createHash("sha256").update(JSON.stringify([size, color])).digest("hex").slice(0, 16);
      const title = [product.name, color, size ? `Tamanho ${size}` : ""].filter(Boolean).join(" – ");
      const description = [product.description.trim() || product.name, color, size ? `Tamanho ${size}` : ""].filter(Boolean).join(" | ");
      return [`<item>${[
        field("id", `${product.id}-${variant}`),
        grouped ? field("item_group_id", String(product.id)) : "",
        field("title", title.slice(0, 150)),
        field("description", description.slice(0, 5000)),
        field("link", url.href),
        field("image_link", new URL(image, store.siteUrl).href),
        field("price", `${product.price.toFixed(2)} BRL`),
        field("availability", "in_stock"),
        field("condition", "new"),
        field("brand", store.name),
        product.category ? field("product_type", product.category) : "",
        size ? field("size", size) : "",
        color ? field("color", color) : "",
        apparel ? field("gender", "female") + field("age_group", "kids") + field("google_product_category", "1604") : ""
      ].join("")}</item>`];
    }));
  });
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${xml(store.name)}</title>
    <link>${xml(store.siteUrl)}</link>
    <description>Catálogo de produtos da loja</description>
    ${items.join("\n    ")}
  </channel>
</rss>`;
  return new Response(body, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, s-maxage=60" } });
}
