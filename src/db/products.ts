import { cache } from "react";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { getDb, hasDatabase } from "./client";
import { orders, products, productStats, type NewProductRow, type ProductImage, type ProductRow, type ProductSize, type SizeChart } from "./schema";
import { getPaymentFees } from "./settings";
import { cardPrice, pixPrice, type PaymentFees } from "@/lib/pricing";
import { youtubeId } from "@/lib/youtube-id";
import { youtubeAspects } from "@/lib/youtube-aspect";

/** Dados do produto que vão para o navegador (sem peso/dimensões). */
export interface Product {
  id: number;
  slug: string;
  name: string;
  category: string;
  /** Preço no site (cartão), já com a taxa do Mercado Pago. */
  price: number;
  /** Preço no Pix (menor, com a taxa do Pix). Igual a price sem Mercado Pago. */
  pixPrice: number;
  oldPrice: number | null;
  /** Promoção com data ativa agora: % de desconto e quando termina. */
  promo: { percent: number; endsAt: string | null } | null;
  /** Promoção com data que ainda não acabou (valendo ou por começar), com os preços de dentro e de fora dela. */
  schedule: PromoSchedule | null;
  sizes: ProductSize[];
  /** Tabela de medidas (null = sem tabela). */
  sizeChart: SizeChart | null;
  colors: string[];
  images: ProductImage[];
  youtubeUrl: string | null;
  /** Formato do vídeo (largura ÷ altura), para o player preencher o quadro. */
  videoAspect: number | null;
  reference: string | null;
  featured: boolean;
  badge: string | null;
  description: string;
  composition: string | null;
}

interface PromoPrices {
  price: number;
  pixPrice: number;
  oldPrice: number | null;
}

export interface PromoSchedule {
  percent: number;
  startsAt: string | null;
  endsAt: string | null;
  sale: PromoPrices;
  regular: PromoPrices;
}

export interface ProductShipping {
  id: number;
  name: string;
  reference: string | null;
  /** Valor que a loja quer receber (cadastrado no painel). */
  price: number;
  /** Preço cobrado no cartão / WhatsApp e no Pix, com as taxas. */
  cardPrice: number;
  pixPrice: number;
  weightKg: number | null;
  heightCm: number | null;
  widthCm: number | null;
  lengthCm: number | null;
  /** Estoque por tamanho e, quando distribuído, por cor. */
  sizes: ProductSize[];
  colors: string[];
}

export function slugify(text: string) {
  return text
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** URL da página do produto: /produto/12-vestido-floral */
export const productSlug = (p: { id: number; name: string }) => `${p.id}-${slugify(p.name)}`;

/*
  Sem DATABASE_URL (ex.: rodando localmente sem banco), o site abre com o
  catálogo vazio. Em produção na Vercel o banco é obrigatório.
*/
function noDatabase() {
  if (hasDatabase()) return false;
  if (process.env.VERCEL_ENV === "production") {
    throw new Error("DATABASE_URL não configurado. Conecte um banco Neon ao projeto na Vercel.");
  }
  return true;
}

/** Promoção com data valendo agora? */
function activePromo(row: Pick<ProductRow, "promoPercent" | "promoStartsAt" | "promoEndsAt">, now = new Date()) {
  const p = row.promoPercent;
  if (!p || p <= 0 || p >= 100) return null;
  if (row.promoStartsAt && now < row.promoStartsAt) return null;
  if (row.promoEndsAt && now > row.promoEndsAt) return null;
  return { percent: p, endsAt: row.promoEndsAt?.toISOString() ?? null };
}

/** Valor a receber já com a promoção com data, se estiver valendo. */
export function effectiveNet(row: Pick<ProductRow, "price" | "promoPercent" | "promoStartsAt" | "promoEndsAt">) {
  const net = row.price ?? 0;
  const promo = activePromo(row);
  return promo ? Math.round(net * (1 - promo.percent / 100) * 100) / 100 : net;
}

/** Preços com e sem a promoção com data, enquanto ela não acabou. */
function promoSchedule(row: ProductRow, fees: PaymentFees, now = new Date()): PromoSchedule | null {
  const percent = row.promoPercent;
  if (!percent || percent <= 0 || percent >= 100 || row.price === null) return null;
  if (row.promoEndsAt && now > row.promoEndsAt) return null;
  const sale = Math.round(row.price * (1 - percent / 100) * 100) / 100;
  // Na promoção, o preço "de" é o preço normal (ou o preço antigo cadastrado, se for maior).
  const regular = Math.max(row.price, row.oldPrice ?? 0);
  return {
    percent,
    startsAt: row.promoStartsAt?.toISOString() ?? null,
    endsAt: row.promoEndsAt?.toISOString() ?? null,
    sale: { price: cardPrice(sale, fees), pixPrice: pixPrice(sale, fees), oldPrice: cardPrice(regular, fees) },
    regular: {
      price: cardPrice(row.price, fees), pixPrice: pixPrice(row.price, fees),
      oldPrice: row.oldPrice === null ? null : cardPrice(row.oldPrice, fees)
    }
  };
}

function toPublic(row: ProductRow, fees: PaymentFees): Product {
  const promo = activePromo(row);
  const schedule = promoSchedule(row, fees);
  const net = effectiveNet(row);
  return {
    id: row.id,
    slug: productSlug(row),
    name: row.name,
    category: row.category ?? "",
    price: cardPrice(net, fees),
    pixPrice: pixPrice(net, fees),
    oldPrice: schedule ? (promo ? schedule.sale : schedule.regular).oldPrice : row.oldPrice === null ? null : cardPrice(row.oldPrice, fees),
    promo,
    schedule,
    sizes: row.sizes,
    sizeChart: row.sizeChart,
    colors: row.colors,
    images: row.images,
    youtubeUrl: row.youtubeUrl,
    videoAspect: null,
    reference: row.reference,
    featured: row.featured,
    badge: row.badge,
    description: row.description,
    composition: row.composition
  };
}

/** Produtos visíveis no site: ativos e com preço. */
const visible = and(eq(products.active, true), isNotNull(products.price));

// cache(): layout e página da mesma requisição compartilham uma única consulta.
export const getProducts = cache(async (): Promise<Product[]> => {
  if (noDatabase()) return [];
  const [rows, fees] = await Promise.all([
    getDb().select().from(products).where(visible).orderBy(asc(products.sortOrder), desc(products.id)),
    getPaymentFees()
  ]);
  const list = rows.map(r => toPublic(r, fees));
  const aspects = await youtubeAspects(list.map(p => youtubeId(p.youtubeUrl)).filter((id): id is string => Boolean(id)));
  for (const p of list) {
    const id = youtubeId(p.youtubeUrl);
    if (id) p.videoAspect = aspects.get(id) ?? null;
  }
  return list;
});

export async function getProduct(id: number): Promise<Product | null> {
  if (!Number.isInteger(id)) return null;
  return (await getProducts()).find(p => p.id === id) ?? null;
}

export async function getShippingInfo(ids: number[]): Promise<ProductShipping[]> {
  if (!ids.length || noDatabase()) return [];
  const [rows, fees] = await Promise.all([
    getDb().select().from(products).where(and(inArray(products.id, ids), visible)),
    getPaymentFees()
  ]);
  return rows.map(r => ({
    id: r.id, name: r.name, reference: r.reference, price: effectiveNet(r),
    cardPrice: cardPrice(effectiveNet(r), fees), pixPrice: pixPrice(effectiveNet(r), fees),
    weightKg: r.weightKg, heightCm: r.heightCm, widthCm: r.widthCm, lengthCm: r.lengthCm, sizes: r.sizes, colors: r.colors
  }));
}

// ---- Painel de administrador ----

export async function adminListProducts(): Promise<ProductRow[]> {
  if (noDatabase()) return [];
  return getDb().select().from(products).orderBy(asc(products.sortOrder), desc(products.id));
}

export async function adminGetProduct(id: number): Promise<ProductRow | null> {
  if (noDatabase()) return null;
  const [row] = await getDb().select().from(products).where(eq(products.id, id));
  return row ?? null;
}

export async function adminCategories(): Promise<string[]> {
  if (noDatabase()) return [];
  const rows = await getDb().selectDistinct({ category: products.category }).from(products)
    .where(isNotNull(products.category)).orderBy(asc(products.category));
  return rows.map(r => r.category!).filter(Boolean);
}

export async function adminCreateProduct(data: NewProductRow) {
  const [row] = await getDb().insert(products).values(data).returning({ id: products.id });
  return row.id;
}

export async function adminUpdateProduct(id: number, data: Partial<NewProductRow>) {
  await getDb().update(products).set(data).where(eq(products.id, id));
}

export async function adminDeleteProduct(id: number) {
  const [row] = await getDb().delete(products).where(eq(products.id, id)).returning();
  return row ?? null;
}

/** URLs de todas as fotos em uso nos produtos (para não apagar do Blob foto usada por uma cópia). */
export async function allProductImageUrls(): Promise<Set<string>> {
  if (noDatabase()) return new Set();
  const rows = await getDb().select({ images: products.images }).from(products);
  return new Set(rows.flatMap(r => r.images.map(i => i.src)));
}

/** Cria uma cópia do produto (inativa, com as mesmas fotos) e devolve o id novo. */
export async function adminDuplicateProduct(id: number): Promise<number | null> {
  const original = await adminGetProduct(id);
  if (!original) return null;
  const { id: _id, createdAt: _c, updatedAt: _u, ...data } = original;
  return adminCreateProduct({ ...data, name: `${original.name} (cópia)`, active: false, featured: false });
}

/** Grava a ordem da vitrine: o primeiro id aparece primeiro no site. */
export async function adminSetProductOrder(ids: number[]) {
  const db = getDb();
  await Promise.all(ids.map((id, index) => db.update(products).set({ sortOrder: index }).where(eq(products.id, id))));
}

/** Atualiza só o estoque dos tamanhos de vários produtos. */
export async function adminSetStock(changes: { id: number; sizes: ProductSize[] }[]) {
  const db = getDb();
  await Promise.all(changes.map(c => db.update(products).set({ sizes: c.sizes }).where(eq(products.id, c.id))));
}

/**
  Promoção relâmpago (painel → Promoções): grava o desconto e as datas nos produtos participantes,
  usando a mesma promoção com data do cadastro do produto (o checkout já cobra o preço certo).
  Antes, tira a promoção anterior dos produtos que ainda estão com ela (os que ganharam outra
  promoção pelo cadastro depois disso ficam como estão).
*/
export async function adminApplyFlashSale(
  previous: { productIds: number[]; endsAt: string } | null,
  next: { productIds: number[]; percent: number; startsAt: string; endsAt: string } | null
) {
  const db = getDb();
  if (previous?.productIds.length) {
    await db.update(products)
      .set({ promoPercent: null, promoStartsAt: null, promoEndsAt: null })
      .where(and(inArray(products.id, previous.productIds), eq(products.promoEndsAt, new Date(previous.endsAt))));
  }
  if (next?.productIds.length) {
    await db.update(products)
      .set({ promoPercent: next.percent, promoStartsAt: new Date(next.startsAt), promoEndsAt: new Date(next.endsAt) })
      .where(inArray(products.id, next.productIds));
  }
}

/**
  Planilha de títulos (Item 10 do plano): produtos ativos em ordem de mais vendidos
  (peças em pedidos pagos), depois mais colocados no carrinho, com o que o cadastro diz sobre a peça.
*/
export async function adminTitleSheet() {
  if (noDatabase()) return [];
  const db = getDb();
  const [rows, soldRows, statRows] = await Promise.all([
    db.select({
      id: products.id, name: products.name, reference: products.reference, category: products.category,
      composition: products.composition, description: products.description
    }).from(products).where(eq(products.active, true)),
    db.select({ items: orders.items }).from(orders).where(and(eq(orders.stockApplied, true), sql`${orders.status} <> 'pendente'`)),
    db.select({ productId: productStats.productId, carts: sql<number>`sum(${productStats.carts})::int` })
      .from(productStats).groupBy(productStats.productId)
  ]);
  const sold = new Map<number, number>();
  for (const o of soldRows) for (const i of o.items) sold.set(i.productId, (sold.get(i.productId) ?? 0) + i.qty);
  const carts = new Map(statRows.map(s => [s.productId, Number(s.carts) || 0]));
  return rows
    .map(r => ({ ...r, sold: sold.get(r.id) ?? 0, carts: carts.get(r.id) ?? 0 }))
    .sort((a, b) => b.sold - a.sold || b.carts - a.carts || a.name.localeCompare(b.name, "pt-BR"));
}
