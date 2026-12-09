import { checkCoupon } from "@/db/coupons";
import { checkFirstVisitCoupon, showFirstVisitOffer } from "@/db/first-visit";
import { getPromotions } from "@/db/settings";
import { isFirstVisitCode, normalizeCode } from "@/lib/coupon";
import { rateLimited } from "@/lib/redis";

export const dynamic = "force-dynamic";

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Confere o cupom digitado no carrinho. O desconto é recalculado no servidor ao gravar o pedido.
export async function POST(request: Request) {
  // Dificulta ficar testando códigos no chute.
  if (await rateLimited(request, "coupon", 20, 10 * 60)) return reply(429, { error: "Muitas tentativas. Tente de novo em alguns minutos." });
  const body = await request.json().catch(() => null);
  if (body?.firstVisitOffer === true) return reply(200, await showFirstVisitOffer(request));
  const code = normalizeCode(body?.code);
  const promos = await getPromotions();
  const result = isFirstVisitCode(code, promos.firstVisitCouponCode)
    ? await checkFirstVisitCoupon(request, code, promos)
    : await checkCoupon(body?.code, Number(body?.subtotal) || 0);
  if ("error" in result) return reply(400, { error: result.error });
  const { code: validCode, type, value, minSubtotal, firstVisit } = result.coupon;
  return reply(200, { code: validCode, type, value, minSubtotal, firstVisit });
}
