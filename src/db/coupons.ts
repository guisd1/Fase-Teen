import { and, desc, eq, isNull, lt, or, sql } from "drizzle-orm";
import { getDb, hasDatabase } from "./client";
import { coupons, type CouponRow, type NewCouponRow } from "./schema";
import { normalizeCode, type CouponRule } from "@/lib/coupon";
import { money } from "@/lib/format";

export async function couponCodeExists(code: string) {
  const [row] = await getDb().select({ id: coupons.id }).from(coupons).where(eq(coupons.code, code));
  return Boolean(row);
}

/** Confere se o cupom pode ser usado agora. Devolve a regra ou o motivo de não valer. */
export async function checkCoupon(rawCode: unknown, subtotal: number): Promise<{ coupon: CouponRow & CouponRule } | { error: string }> {
  const code = normalizeCode(rawCode);
  if (!code || !hasDatabase()) return { error: "Cupom inválido." };
  const [c] = await getDb().select().from(coupons).where(eq(coupons.code, code));
  const now = new Date();
  if (!c || !c.active) return { error: "Cupom inválido." };
  if (c.startsAt && c.startsAt > now) return { error: "Este cupom ainda não começou a valer." };
  if (c.endsAt && c.endsAt < now) return { error: "Este cupom expirou." };
  if (c.maxUses !== null && c.uses >= c.maxUses) return { error: "Este cupom já atingiu o limite de usos." };
  if (c.minSubtotal && subtotal < c.minSubtotal) return { error: `Este cupom vale para compras a partir de ${money(c.minSubtotal)} em produtos.` };
  return { coupon: c };
}

/** Conta um uso, sem passar do limite mesmo com dois pedidos ao mesmo tempo. Falso se esgotou. */
export async function redeemCoupon(id: number) {
  const [row] = await getDb().update(coupons)
    .set({ uses: sql`${coupons.uses} + 1` })
    .where(and(eq(coupons.id, id), or(isNull(coupons.maxUses), lt(coupons.uses, coupons.maxUses))))
    .returning({ id: coupons.id });
  return Boolean(row);
}

// ---- Painel ----

export async function adminListCoupons(): Promise<CouponRow[]> {
  if (!hasDatabase()) return [];
  return getDb().select().from(coupons).orderBy(desc(coupons.id));
}

export async function adminCreateCoupon(data: NewCouponRow) {
  await getDb().insert(coupons).values(data);
}

export async function adminSetCouponActive(id: number, active: boolean) {
  await getDb().update(coupons).set({ active }).where(eq(coupons.id, id));
}

export async function adminDeleteCoupon(id: number) {
  await getDb().delete(coupons).where(eq(coupons.id, id));
}

/** Devolve um uso (pedido desfeito antes de ser concluído). */
export async function releaseCoupon(code: string) {
  await getDb().update(coupons)
    .set({ uses: sql`greatest(${coupons.uses} - 1, 0)` })
    .where(eq(coupons.code, code));
}

/** Cupom ativo e dentro da validade (ex.: o de boas-vindas da newsletter), ou null. */
export async function getActiveCoupon(code: string | null): Promise<CouponRow | null> {
  if (!code || !hasDatabase()) return null;
  const [row] = await getDb().select().from(coupons).where(eq(coupons.code, normalizeCode(code)));
  const now = new Date();
  if (!row || !row.active || (row.startsAt && row.startsAt > now) || (row.endsAt && row.endsAt < now)) return null;
  if (row.maxUses !== null && row.uses >= row.maxUses) return null;
  return row;
}
