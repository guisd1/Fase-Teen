import { boolean, date, index, integer, jsonb, numeric, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { OrderStatus } from "@/lib/order-status";

export interface ProductImage {
  /** URL pública da foto (Vercel Blob). */
  src: string;
  /** Cor (variação) que a foto mostra. Vazio = vale para todas as cores. */
  color?: string | null;
}

export interface ProductSize {
  size: string;
  /** Quantidade em estoque deste tamanho. */
  stock: number;
  /** Quantidades individuais, quando o estoque deste tamanho foi distribuído por cor. */
  stockByColor?: Record<string, number>;
  /** Quantidade vendável em pré-venda, por tamanho. */
  preorder?: boolean;
}

/**
 * Tabela de medidas da peça: uma coluna por medida (Busto, Cintura...) e uma
 * linha por tamanho, com os valores na ordem das colunas.
 */
export interface SizeChartPiece {
  title?: string;
  columns: string[];
  rows: { size: string; values: string[] }[];
  /** Observação abaixo da tabela (ex.: "Medidas da peça em cm, deitada"). */
  note?: string;
}

export interface SizeChart extends SizeChartPiece {
  secondPiece?: SizeChartPiece;
}

/*
  Cada loja tem o próprio banco (DATABASE_URL diferente em cada projeto
  da Vercel), então não existe coluna de "loja" aqui.
  Só o nome é obrigatório: produto sem preço fica como rascunho e não
  aparece no site.
*/
export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category"),
  /** Quanto a loja quer receber (o site soma as taxas do Mercado Pago). */
  price: numeric("price", { precision: 10, scale: 2, mode: "number" }),
  /** Custo da peça e mark-up (só no painel). Preenchidos, calculam o price. */
  costPrice: numeric("cost_price", { precision: 10, scale: 2, mode: "number" }),
  markupType: text("markup_type").$type<"percent" | "fixed">().notNull().default("percent"),
  markupValue: numeric("markup_value", { precision: 10, scale: 2, mode: "number" }),
  oldPrice: numeric("old_price", { precision: 10, scale: 2, mode: "number" }),
  sizes: jsonb("sizes").$type<ProductSize[]>().notNull().default([]),
  colors: text("colors").array().notNull().default([]),
  sizeChart: jsonb("size_chart").$type<SizeChart>(),
  /** Promoção com data: desconto em % que liga e desliga sozinho. */
  promoPercent: numeric("promo_percent", { precision: 5, scale: 2, mode: "number" }),
  promoStartsAt: timestamp("promo_starts_at", { withTimezone: true }),
  promoEndsAt: timestamp("promo_ends_at", { withTimezone: true }),
  /** Fotos do carrossel, na ordem de exibição. */
  images: jsonb("media").$type<ProductImage[]>().notNull().default([]),
  /** Vídeo do YouTube, sempre exibido por último no carrossel. */
  youtubeUrl: text("youtube_url"),
  /** Código/SKU. */
  reference: text("reference"),
  featured: boolean("featured").notNull().default(false),
  badge: text("badge"),
  description: text("description").notNull().default(""),
  composition: text("composition"),
  /** Peso (kg) e dimensões (cm) da embalagem, usados no cálculo de frete. */
  weightKg: numeric("weight_kg", { precision: 8, scale: 3, mode: "number" }),
  heightCm: numeric("height_cm", { precision: 8, scale: 2, mode: "number" }),
  widthCm: numeric("width_cm", { precision: 8, scale: 2, mode: "number" }),
  lengthCm: numeric("length_cm", { precision: 8, scale: 2, mode: "number" }),
  /** Produtos inativos não aparecem no site. */
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date())
});

export type ProductRow = typeof products.$inferSelect;
export type NewProductRow = typeof products.$inferInsert;

// ---- Pedidos ----

export type { OrderStatus };

export interface OrderItem {
  productId: number;
  name: string;
  reference: string | null;
  size: string;
  color: string;
  qty: number;
  /** Preço unitário no momento do pedido. */
  price: number;
  /** Preço de referência exibido para um brinde incluído por R$ 0. */
  giftOriginalPrice?: number;
  /** Condição do tamanho no momento da compra. */
  preorder?: boolean;
}

export interface OrderAddress {
  cep: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export type PaymentMethod = "split" | "store" | "whatsapp" | "pix" | "card";

export interface PaymentPart {
  method: "card" | "pix";
  cents: number;
  label: string;
  id: string;
  url: string;
  expires: number;
  status: "open" | "paid" | "expired";
}

export interface OrderPaymentData {
  parts?: PaymentPart[];
  storeMethod?: "Pix" | "Dinheiro" | "Crédito" | "Débito" | "Outro";
  sandbox?: boolean;
  attempt?: string;
  reservedUntil?: string;
  couponId?: number;
  firstVisitKey?: string;
  stockConflict?: boolean;
  pendingMail?: ("store" | "buyer")[];
  /** Pix: código "copia e cola". */
  pixCode?: string;
  /** Pix: imagem do QR Code em base64 (PNG). */
  pixQrBase64?: string;
  /** Pix: quando o código deixa de valer (ISO). */
  pixExpiresAt?: string;
  /** Cartão: link do checkout do Mercado Pago. */
  checkoutUrl?: string;
  provider?: "asaas";
  asaasPix?: boolean;
}

export interface OrderShipping {
  company: string;
  service: string;
  deliveryTime: number | null;
  /** Valor cotado do frete (a loja paga quando o pedido tem frete grátis). */
  price?: number;
  /** Quanto a transportadora cobra (sem a taxa do Mercado Pago embutida no frete). */
  cost?: number;
  /** Id do serviço no Melhor Envio (PAC, SEDEX...), para comprar a etiqueta. */
  serviceId?: string;
}

/** Etiqueta comprada no Melhor Envio pelo painel. */
export interface OrderLabel {
  provider?: "correios";
  /** Id da etiqueta no Melhor Envio. */
  id: string;
  protocol: string | null;
  company: string;
  service: string;
  price: number;
  /** cart (no carrinho, não paga) | paid | generated | posted | delivered | canceled */
  status: string;
  tracking: string | null;
  createdAt: string;
}

/*
  O pedido é gravado quando o cliente clica em "Enviar pedido pelo WhatsApp".
  Começa como "pendente" (aguardando a conversa no WhatsApp) e o estoque só
  é baixado quando o administrador confirma (passa para "preparacao").
*/
export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  /** Número que o cliente vê (6 dígitos aleatórios), para não revelar quantos pedidos a loja já teve. */
  code: text("code").notNull().unique(),
  status: text("status").$type<OrderStatus>().notNull().default("pendente"),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull(),
  customerEmail: text("customer_email"),
  /** CPF da cliente (só números), exigido pelo Melhor Envio para a etiqueta. */
  customerDocument: text("customer_document"),
  deliveryMode: text("delivery_mode").$type<"delivery" | "pickup">().notNull(),
  address: jsonb("address").$type<OrderAddress>(),
  shipping: jsonb("shipping").$type<OrderShipping>(),
  items: jsonb("items").$type<OrderItem[]>().notNull(),
  subtotal: numeric("subtotal", { precision: 10, scale: 2, mode: "number" }).notNull(),
  freight: numeric("freight", { precision: 10, scale: 2, mode: "number" }).notNull().default(0),
  discount: numeric("discount", { precision: 10, scale: 2, mode: "number" }).notNull().default(0),
  couponCode: text("coupon_code"),
  total: numeric("total", { precision: 10, scale: 2, mode: "number" }).notNull(),
  /** Observações do cliente. */
  notes: text("notes"),
  /** Anotações internas do administrador (não aparecem para o cliente). */
  adminNotes: text("admin_notes"),
  label: jsonb("label").$type<OrderLabel>(),
  /** De onde veio a cliente (anuncio, instagram, google, whatsapp, direto...) e a campanha do anúncio. */
  source: text("source"),
  campaign: text("campaign"),
  trackingCode: text("tracking_code"),
  /** Como o cliente escolheu pagar. */
  paymentMethod: text("payment_method").$type<PaymentMethod>().notNull().default("whatsapp"),
  /** Desconto do Pix (além do cupom), já abatido do total. */
  paymentDiscount: numeric("payment_discount", { precision: 10, scale: 2, mode: "number" }).notNull().default(0),
  /** Status no Mercado Pago: pending, approved, rejected, cancelled, refunded... */
  paymentStatus: text("payment_status"),
  /** Id do pagamento no Mercado Pago. */
  paymentId: text("payment_id"),
  /** Dados para mostrar de novo o Pix (QR Code) ou reabrir o checkout do cartão. */
  paymentData: jsonb("payment_data").$type<OrderPaymentData>(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  /**
   * Chave secreta do link de acompanhamento do pedido (/pedido/<token>).
   * O número do pedido é curto e dá para chutar; o token não.
   */
  publicToken: text("public_token").notNull().unique().default(sql`md5(random()::text || clock_timestamp()::text)`),
  /** Verdadeiro enquanto o estoque deste pedido estiver descontado dos produtos. */
  stockApplied: boolean("stock_applied").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date())
});

export type OrderRow = typeof orders.$inferSelect;
export type NewOrderRow = typeof orders.$inferInsert;

// ---- Avaliações ----

/*
  Qualquer visitante pode avaliar, então toda avaliação entra como não
  aprovada e só aparece no site depois que o administrador aprova no painel.
*/
export const reviews = pgTable("reviews", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Nota de 1 a 5. */
  rating: integer("rating").notNull(),
  comment: text("comment").notNull().default(""),
  /** Fotos enviadas pelo cliente (Vercel Blob). */
  images: text("images").array().notNull().default([]),
  approved: boolean("approved").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, t => [index("reviews_product_idx").on(t.productId, t.approved)]);

export type ReviewRow = typeof reviews.$inferSelect;

// ---- Cupons ----

export const coupons = pgTable("coupons", {
  id: serial("id").primaryKey(),
  /** Sempre em maiúsculas. */
  code: text("code").notNull().unique(),
  /** "percent": value é a porcentagem; "fixed": value é em reais. */
  type: text("type").$type<"percent" | "fixed">().notNull(),
  value: numeric("value", { precision: 10, scale: 2, mode: "number" }).notNull(),
  /** Valor mínimo em produtos para o cupom valer. */
  minSubtotal: numeric("min_subtotal", { precision: 10, scale: 2, mode: "number" }),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  /** Limite de pedidos com o cupom. Vazio = sem limite. */
  maxUses: integer("max_uses"),
  uses: integer("uses").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export type CouponRow = typeof coupons.$inferSelect;
export type NewCouponRow = typeof coupons.$inferInsert;

// ---- Configurações da loja editáveis no painel ----

/** Uma linha por configuração (ex.: "payment-fees"). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date())
});

/*
  Números de cada produto por dia (horário de Brasília), para o relatório do
  painel. Só contadores: nada de IP ou dado de quem visitou.
*/
export const productStats = pgTable("product_stats", {
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  /** Aberturas da página do produto. */
  views: integer("views").notNull().default(0),
  /** Cliques no produto na vitrine (página inicial). */
  clicks: integer("clicks").notNull().default(0),
  /** Cliques em "Adicionar ao carrinho". */
  carts: integer("carts").notNull().default(0),
  /** Cliques em "Compartilhar produto". */
  shares: integer("shares").notNull().default(0),
  /** Visitas que chegaram direto na página do produto vindas de fora do site (link no WhatsApp, Instagram, Google...). */
  linkOpens: integer("link_opens").notNull().default(0),
  /** Das visitas acima, as que vieram de anúncio (tráfego pago). */
  adOpens: integer("ad_opens").notNull().default(0)
}, t => [primaryKey({ columns: [t.productId, t.day] })]);

/*
  Visitas por origem e por dia: anúncio (com o nome da campanha), Instagram,
  Google, WhatsApp, direto... Conta uma vez por visita, sem dado de quem visitou.
*/
export const trafficStats = pgTable("traffic_stats", {
  day: date("day", { mode: "string" }).notNull(),
  source: text("source").notNull(),
  /** Campanha (utm_campaign) quando existir; vazio nas outras origens. */
  campaign: text("campaign").notNull().default(""),
  visits: integer("visits").notNull().default(0)
}, t => [primaryKey({ columns: [t.day, t.source, t.campaign] })]);

/** Item guardado de um carrinho que não virou pedido. */
export interface CartSnapshotItem { productId: number; name: string; reference?: string | null; size: string; color: string; qty: number; price: number }

/*
  Carrinho abandonado: quem preencheu nome e WhatsApp no checkout e não
  finalizou. Um registro por telefone (o mais recente vale). Some da lista
  quando a pessoa faz o pedido.
*/
export const abandonedCarts = pgTable("abandoned_carts", {
  id: serial("id").primaryKey(),
  /** Últimos 11 dígitos do telefone (um carrinho por pessoa). */
  phoneKey: text("phone_key").notNull(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  items: jsonb("items").$type<CartSnapshotItem[]>().notNull(),
  subtotal: numeric("subtotal", { precision: 10, scale: 2, mode: "number" }).notNull(),
  /** Pedido feito depois (carrinho recuperado). */
  orderCode: text("order_code"),
  contactedAt: timestamp("contacted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date())
}, t => [uniqueIndex("abandoned_carts_phone_key_idx").on(t.phoneKey)]);

/** "Avise-me quando chegar": quem quer saber da volta de um tamanho esgotado. */
export const waitlist = pgTable("waitlist", {
  id: serial("id").primaryKey(),
  productId: integer("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  size: text("size").notNull().default(""),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  notifiedAt: timestamp("notified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, t => [index("waitlist_product_idx").on(t.productId)]);

/** Aparelhos que recebem notificação de pedido novo (Web Push), ativados no painel. */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  endpoint: text("endpoint").notNull().unique(),
  keys: jsonb("keys").$type<{ p256dh: string; auth: string }>().notNull(),
  /** Nome do aparelho/navegador, só para reconhecer na lista. */
  device: text("device"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
