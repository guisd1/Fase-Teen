"use server";

import { requireAdmin } from "@/lib/auth";
import { getShippingInfo } from "@/db/products";
import { CheckoutConflict, createOrder } from "@/db/orders";
import type { OrderItem, OrderPaymentData } from "@/db/schema";
import { isPreorder } from "@/lib/preorder";
import { revalidatePath } from "next/cache";

export type Line = { id: number; size: string; color: string; qty: number; cents: number };
export type Method = NonNullable<OrderPaymentData["storeMethod"]>;

export async function recordSale(input: {
  key: string; name: string; phone: string; notes: string; method: Method; lines: Line[];
}) {
  await requireAdmin();
  const { key, name, phone, notes, method, lines } = input;
  if (!/^[a-f0-9-]{36}$/i.test(key) || !["Pix","Dinheiro","Crédito","Débito","Outro"].includes(method) ||
      ![name, phone, notes].every(v => typeof v === "string") ||
      !Array.isArray(lines) || !lines.length || lines.length > 100 ||
      lines.some(i => !Number.isSafeInteger(i?.id) || typeof i.color !== "string" || typeof i.size !== "string" ||
        !Number.isSafeInteger(i.qty) || i.qty < 1 || i.qty > 999 || !Number.isSafeInteger(i.cents) || i.cents < 0))
    return { error: "Confira as peças, os valores e a forma de pagamento." };
  const digits = phone.replace(/\D/g, "");
  if (phone.trim() && !/^(55)?\d{10,11}$/.test(digits)) return { error: "Confira o telefone com DDD." };
  const cents = lines.reduce((sum, i) => sum + i.cents * i.qty, 0);
  if (cents < 1 || cents > 9999999999) return { error: "Confira o valor total da venda." };
  const catalog = await getShippingInfo([...new Set(lines.map(i => i.id))]);
  const items: OrderItem[] = [];
  for (const line of lines) {
    const p = catalog.find(p => p.id === line.id);
    if (!p || (!p.sizes.length && line.size !== "") || isPreorder(p, line.size))
      return { error: "Peça indisponível para venda presencial. Confira o tamanho." };
    items.push({ productId: p.id, name: p.name, reference: p.reference, qty: line.qty,
      price: line.cents / 100, size: line.size, color: line.color });
  }
  try {
    const order = await createOrder({
      customerName: name.trim().slice(0,120) || "Cliente de balcão", customerPhone: digits,
      adminNotes: notes.trim().slice(0,1000) || null, deliveryMode: "pickup", source: "presencial",
      status: "entregue", paymentMethod: "store", paymentStatus: "approved", paidAt: new Date(),
      paymentData: { attempt: "store-" + key, storeMethod: method },
      subtotal: cents / 100, total: cents / 100, items
    });
    revalidatePath("/", "layout");
    return { id: order.id };
  } catch (error) {
    if (error instanceof CheckoutConflict) return { error: error.message };
    console.error("Falha ao registrar venda presencial", error instanceof Error ? error.name : "erro");
    return { error: "Não foi possível confirmar o registro. Confira os pedidos antes de tentar novamente." };
  }
}
