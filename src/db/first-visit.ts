import { createHmac, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { type CouponRule } from "@/lib/coupon";
import type { Promotions } from "@/lib/promotions";
import { getStore } from "@/stores";
import { getDb, hasDatabase } from "./client";
import { settings } from "./schema";
import { getPromotions } from "./settings";

export function checkFirstVisitCoupon(code: string, promotions: Promotions): { coupon: CouponRule } | { error: string } {
  if (!hasDatabase() || !process.env.ADMIN_SESSION_SECRET) return { error: "Não foi possível confirmar a elegibilidade para o cupom de primeira visita." };
  const promo = promotions.firstVisitCoupon;
  if (!promo?.active || code !== promotions.firstVisitCouponCode) return { error: "O cupom de primeira visita está indisponível." };
  return { coupon: { code, type: promo.type, value: promo.value, minSubtotal: null, firstVisit: true } };
}

export async function showFirstVisitOffer() {
  const promos = await getPromotions();
  const result = checkFirstVisitCoupon(promos.firstVisitCouponCode, promos);
  return "coupon" in result ? result.coupon : null;
}

export function firstVisitKey(cpf: string | null) {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (!secret || !cpf) return null;
  // Preserva os registros anteriores de uso por CPF.
  const hash = createHmac("sha256", secret).update("cpf:" + cpf).digest("hex");
  return `first-visit:${getStore().id}:cpf:${hash}`;
}

export async function reserveFirstVisitCoupon(cpf: string | null) {
  const key = firstVisitKey(cpf);
  if (!key) return null;
  const value = randomUUID();
  const [reservation] = await getDb().insert(settings).values({ key, value })
    .onConflictDoNothing().returning({ key: settings.key });
  if (!reservation) return null;
  return async () => {
    await getDb().delete(settings).where(and(eq(settings.key, key), eq(settings.value, value)));
  };
}
