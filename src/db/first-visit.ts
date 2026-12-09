import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { and, eq, inArray } from "drizzle-orm";
import { type CouponRule } from "@/lib/coupon";
import type { Promotions } from "@/lib/promotions";
import { getStore } from "@/stores";
import { getDb, hasDatabase } from "./client";
import { settings } from "./schema";
import { getPromotions } from "./settings";

function visitorKey(request: Request) {
  const forwarded = request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0].trim().toLowerCase() ?? "";
  const version = isIP(ip);
  if (version === 4) return key("ip", ip);
  if (version === 6) return key("ip", new URL(`http://[${ip}]/`).hostname);
  return null;
}

function key(kind: string, value: string) {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret) return null;
  const hash = createHmac("sha256", secret).update(kind + ":" + value).digest("hex");
  return `first-visit:${getStore().id}:${kind}:${hash}`;
}

export async function checkFirstVisitCoupon(request: Request, code: string, promotions: Promotions): Promise<{ coupon: CouponRule } | { error: string }> {
  const ipKey = visitorKey(request);
  if (!hasDatabase() || !ipKey) return { error: "Não foi possível confirmar a elegibilidade para o cupom de primeira visita." };
  const promo = promotions.firstVisitCoupon;
  if (!promo?.active || code !== promotions.firstVisitCouponCode) return { error: "O cupom de primeira visita está indisponível." };
  const [used] = await getDb().select({ key: settings.key }).from(settings).where(eq(settings.key, ipKey));
  if (used) return { error: "O cupom de primeira visita já foi usado nesta conexão." };
  return { coupon: { code, type: promo.type, value: promo.value, minSubtotal: null, firstVisit: true } };
}

export async function showFirstVisitOffer(request: Request) {
  const promos = await getPromotions();
  const result = await checkFirstVisitCoupon(request, promos.firstVisitCouponCode, promos);
  if ("error" in result) return null;
  const ipKey = visitorKey(request);
  const [seen] = await getDb().insert(settings).values({ key: `${ipKey}:seen`, value: true })
    .onConflictDoNothing().returning({ key: settings.key });
  return seen ? result.coupon : null;
}

export async function reserveFirstVisitCoupon(request: Request, phone: string, email: string | null, cpf: string | null) {
  const digits = phone.replace(/\D/g, "");
  const localPhone = digits.length > 11 && digits.startsWith("55") ? digits.slice(2) : digits;
  const ipKey = visitorKey(request);
  if (!ipKey || localPhone.length < 10 || localPhone.length > 11) return null;
  const keys = [
    ipKey,
    key("phone", localPhone),
    email && key("email", email.toLowerCase()),
    cpf && key("cpf", cpf)
  ].filter((value): value is string => Boolean(value)).sort();
  const value = randomUUID();
  try {
    // Um único INSERT: qualquer chave repetida cancela a reserva inteira.
    await getDb().insert(settings).values(keys.map(key => ({ key, value })));
  } catch (error) {
    const dbError = error as { code?: string; cause?: { code?: string } };
    if (dbError.code === "23505" || dbError.cause?.code === "23505") return null;
    throw error;
  }
  return async () => {
    await getDb().delete(settings).where(and(inArray(settings.key, keys), eq(settings.value, value)));
  };
}
