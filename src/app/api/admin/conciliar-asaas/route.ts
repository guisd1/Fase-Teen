import { revalidatePath } from "next/cache";
import { adminOrderCounts, listPendingAsaasOrders } from "@/db/orders";
import { reconcileAsaasOrder } from "@/lib/asaas-reconciliation";
import { isAdmin } from "@/lib/auth";
import { getStore } from "@/stores";

export async function POST(request: Request) {
  if (!(await isAdmin())) return new Response(null, { status: 401 });
  if (getStore().id !== "fase-teen" || !process.env.ASAAS_API_KEY?.trim()) {
    return Response.json({ changed: 0, next: null });
  }

  const body = await request.json().catch(() => null);
  const cursor = Number.isSafeInteger(body?.cursor) && body.cursor > 0 ? Number(body.cursor) : null;
  const orders = await listPendingAsaasOrders(cursor);
  const batch = orders.slice(0, 8);
  const results = await Promise.allSettled(batch.map(reconcileAsaasOrder));
  for (const result of results) {
    if (result.status === "rejected") console.error("Falha na conciliação do Asaas pelo painel:", result.reason);
  }
  const changed = results.filter(result => result.status === "fulfilled" && result.value).length;
  if (changed) revalidatePath("/", "layout");
  return Response.json({
    counts: await adminOrderCounts(),
    changed,
    next: orders.length > batch.length ? batch.at(-1)?.id ?? null : null
  });
}
