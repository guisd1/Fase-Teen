import { checkCoupon } from "@/db/coupons";
import { checkFirstVisitCoupon, showFirstVisitOffer } from "@/db/first-visit";
import { FIRST_VISIT_CODE, normalizeCode } from "@/lib/coupon";
import { rateLimited } from "@/lib/redis";

export const dynamic = "force-dynamic";

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Confere o cupom digitado no carrinho. O desconto é recalculado no servidor ao gravar o pedido.
export async function POST(request: Request) {
  // Dificulta ficar testando códigos no chute.
  if (await rateLimited(request, "coupon", 20, 10 * 60)) return reply(429, { error: "Muitas tentativas. Tente de novo em alguns minutos." });
  const body = await request.json().catch(() => null);
  if (body?.firstVisitOffer === true) return reply(200, await showFirstVisitOffer(request));
  const result = normalizeCode(body?.code) === FIRST_VISIT_CODE
    ? await checkFirstVisitCoupon(request)
    : await checkCoupon(body?.code, Number(body?.subtotal) || 0);
  if ("error" in result) return reply(400, { error: result.error });
  const { code, type, value, minSubtotal } = result.coupon;
  return reply(200, { code, type, value, minSubtotal });
}
