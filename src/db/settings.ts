import { cache } from "react";
import { eq } from "drizzle-orm";
import { getDb, hasDatabase } from "./client";
import { settings } from "./schema";
import { DEFAULT_FEES, NO_FEES, type PaymentFees } from "@/lib/pricing";
import { mercadoPagoConfigured } from "@/lib/mercado-pago";
import { EMPTY_HOME_IMAGES, type HomeImages } from "@/lib/home-images";
import { FIRST_VISIT_CODE, normalizeCode } from "@/lib/coupon";
import { DEFAULT_PROMOTIONS, type Promotions } from "@/lib/promotions";

export type { HomeImages };

const FEES_KEY = "payment-fees";

/** Taxas salvas no painel (ou as de referência do Mercado Pago, se nunca foram salvas). */
export const getSavedFees = cache(async (): Promise<PaymentFees> => {
  if (!hasDatabase()) return DEFAULT_FEES;
  const [row] = await getDb().select().from(settings).where(eq(settings.key, FEES_KEY));
  const v = (row?.value ?? {}) as Partial<PaymentFees>;
  return {
    pixPercent: typeof v.pixPercent === "number" ? v.pixPercent : DEFAULT_FEES.pixPercent,
    cardPercent: typeof v.cardPercent === "number" ? v.cardPercent : DEFAULT_FEES.cardPercent
  };
});

/** Taxas que valem para os preços do site: só com o Mercado Pago ativo. */
export async function getPaymentFees(): Promise<PaymentFees> {
  return mercadoPagoConfigured() ? getSavedFees() : NO_FEES;
}

export async function savePaymentFees(fees: PaymentFees) {
  await getDb().insert(settings).values({ key: FEES_KEY, value: fees })
    .onConflictDoUpdate({ target: settings.key, set: { value: fees } });
}

// ---- Imagens da página inicial (trocadas no painel, em Página inicial) ----

const HOME_KEY = "home-images";


export const getHomeImages = cache(async (): Promise<HomeImages> => {
  if (!hasDatabase()) return EMPTY_HOME_IMAGES;
  const [row] = await getDb().select().from(settings).where(eq(settings.key, HOME_KEY));
  const v = (row?.value ?? {}) as Partial<HomeImages>;
  const url = (u: unknown) => (typeof u === "string" && u.startsWith("https://") ? u : null);
  return {
    hero: Array.isArray(v.hero) ? v.hero.map(url).filter((u): u is string => !!u) : [],
    heroIntervalSeconds: Number.isFinite(Number(v.heroIntervalSeconds))
      ? Math.min(60, Math.max(2, Math.round(Number(v.heroIntervalSeconds)))) : EMPTY_HOME_IMAGES.heroIntervalSeconds,
    banner: url(v.banner),
    about: url(v.about)
  };
});

export async function saveHomeImages(images: HomeImages) {
  await getDb().insert(settings).values({ key: HOME_KEY, value: images })
    .onConflictDoUpdate({ target: settings.key, set: { value: images } });
}

// ---- Promoções (desconto no frete, cupom da newsletter, lançamento) ----

const PROMO_KEY = "promotions";

export const getPromotions = cache(async (): Promise<Promotions> => {
  if (!hasDatabase()) return DEFAULT_PROMOTIONS;
  const [row] = await getDb().select().from(settings).where(eq(settings.key, PROMO_KEY));
  if (!row) return DEFAULT_PROMOTIONS;
  const v = row.value as Partial<Promotions> & { gift?: Promotions["gifts"][number] | null };
  const gifts = Array.isArray(v.gifts) ? v.gifts : v.gift ? [v.gift] : [];
  const shipping = v.shippingDiscount;
  const minSubtotal = Number(shipping?.minSubtotal);
  const percent = Number(shipping?.percent);
  const firstVisit = v.firstVisitCoupon;
  const firstVisitCoupon = firstVisit && (firstVisit.type === "percent" || firstVisit.type === "fixed")
    && Number.isFinite(firstVisit.value) && firstVisit.value > 0 && (firstVisit.type === "fixed" || firstVisit.value < 100)
    ? { ...firstVisit, active: firstVisit.active === true } : null;
  const launch = v.launch && typeof v.launch.title === "string" && !Number.isNaN(Date.parse(v.launch.date)) ? v.launch : null;
  const f = v.flash;
  const flash = f && typeof f.text === "string" && !Number.isNaN(Date.parse(f.startsAt)) && !Number.isNaN(Date.parse(f.endsAt))
    ? {
      active: f.active === true, text: f.text, link: typeof f.link === "string" && f.link ? f.link : null,
      percent: Number(f.percent) || 0, startsAt: f.startsAt, endsAt: f.endsAt,
      productIds: Array.isArray(f.productIds) ? f.productIds.filter(Number.isInteger) : []
    }
    : null;
  return {
    shippingDiscount: Number.isFinite(minSubtotal) && minSubtotal > 0 && percent > 0 && percent < 100
      ? { minSubtotal, percent } : null,
    gifts: gifts.filter(gift => gift && Number.isInteger(gift.productId) && gift.productId > 0 && Number.isFinite(gift.minSubtotal) && gift.minSubtotal > 0),
    welcomeCoupon: typeof v.welcomeCoupon === "string" && v.welcomeCoupon ? v.welcomeCoupon : null,
    firstVisitCouponCode: normalizeCode(v.firstVisitCouponCode) || FIRST_VISIT_CODE,
    firstVisitCoupon,
    launch,
    // Nunca salvo ainda: liga com o padrão (5).
    lowStockLimit: v.lowStockLimit === undefined ? DEFAULT_PROMOTIONS.lowStockLimit
      : Number.isInteger(v.lowStockLimit) && Number(v.lowStockLimit) > 0 ? Number(v.lowStockLimit) : null,
    flash
  };
});

export async function savePromotions(promo: Promotions) {
  await getDb().insert(settings).values({ key: PROMO_KEY, value: promo })
    .onConflictDoUpdate({ target: settings.key, set: { value: promo } });
}

// ---- Remetente das etiquetas do Melhor Envio (Integrações) ----

const SENDER_KEY = "label-sender";

export interface LabelSender {
  name: string;
  /** CPF (pessoa física/MEI) ou CNPJ, só números. */
  document: string;
  phone: string;
  email: string;
  postalCode: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  /** UF, duas letras. */
  state: string;
}

export async function getLabelSender(): Promise<LabelSender | null> {
  if (!hasDatabase()) return null;
  const [row] = await getDb().select().from(settings).where(eq(settings.key, SENDER_KEY));
  return (row?.value as LabelSender | undefined) ?? null;
}

export async function saveLabelSender(sender: LabelSender) {
  await getDb().insert(settings).values({ key: SENDER_KEY, value: sender })
    .onConflictDoUpdate({ target: settings.key, set: { value: sender } });
}

// ---- Aviso de venda por e-mail (Integrações) ----

const ORDER_EMAIL_KEY = "order-email";

export interface OrderEmailSettings {
  /** Para quem vai o aviso (vazio = desligado). */
  to: string;
  /** Remetente verificado na Brevo (vazio = o mesmo do destino). */
  from: string;
  lastError?: string | null;
  lastErrorAt?: string | null;
}

export async function getOrderEmailSettings(): Promise<OrderEmailSettings | null> {
  if (!hasDatabase()) return null;
  const [row] = await getDb().select().from(settings).where(eq(settings.key, ORDER_EMAIL_KEY));
  return (row?.value as OrderEmailSettings | undefined) ?? null;
}

export async function saveOrderEmailSettings(value: OrderEmailSettings) {
  await getDb().insert(settings).values({ key: ORDER_EMAIL_KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

/** Guarda o último erro de envio para o painel mostrar. */
export async function saveOrderEmailError(message: string) {
  const current = await getOrderEmailSettings();
  if (!current) return;
  await saveOrderEmailSettings({ ...current, lastError: message.slice(0, 300), lastErrorAt: new Date().toISOString() });
}
