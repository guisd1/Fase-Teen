import { randomBytes, randomInt } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { notifySale, sendBuyerOrderLinks } from "@/lib/order-email";
import { notifyOrderPush } from "@/lib/push";
import { getDb, hasDatabase } from "./client";
import { orders, products, type NewOrderRow, type OrderRow } from "./schema";

const createOrderDb = (pool: Pool) => drizzle(pool);
type OrderTransaction = Parameters<Parameters<ReturnType<typeof createOrderDb>["transaction"]>[0]>[0];

async function withOrderTransaction<T>(run: (tx: OrderTransaction) => Promise<T>) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL não configurado.");
  const pool = new Pool({ connectionString });
  try {
    return await createOrderDb(pool).transaction(run);
  } finally {
    await pool.end();
  }
}

async function lockOrder(tx: OrderTransaction, id: number) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for("update");
  return order;
}
import type { OrderStatus } from "@/lib/order-status";

/** Status em que o estoque do pedido fica descontado dos produtos. */
const holdsStock = (status: OrderStatus) => status !== "pendente" && status !== "cancelado";

const randomCode = () => String(randomInt(100000, 1000000));

const isUniqueViolation = (error: unknown) => {
  const e = error as { code?: string; cause?: { code?: string } };
  return (e?.cause?.code ?? e?.code) === "23505";
};

/** Grava o pedido com um código aleatório de 6 dígitos (tenta outro se já existir). */
export async function createOrder(data: Omit<NewOrderRow, "code" | "publicToken">) {
  for (let attempt = 0; ; attempt++) {
    try {
      const [row] = await getDb().insert(orders).values({ ...data, code: randomCode(), publicToken: randomBytes(16).toString("hex") })
        .returning({ id: orders.id, code: orders.code, publicToken: orders.publicToken });
      return row;
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= 5) throw error;
    }
  }
}

export async function adminListOrders(status?: OrderStatus): Promise<OrderRow[]> {
  if (!hasDatabase()) return [];
  const query = getDb().select().from(orders);
  return (status ? query.where(eq(orders.status, status)) : query).orderBy(desc(orders.id));
}

export async function listPendingAsaasOrders(cursor: number | null) {
  if (!hasDatabase()) return [];
  return getDb().select().from(orders).where(and(
    isNull(orders.paidAt),
    isNotNull(orders.paymentId),
    sql`${orders.paymentData}->>'provider' = 'asaas'`,
    sql`(${orders.paymentMethod} = 'card' or ${orders.paymentData}->>'asaasPix' = 'true')`,
    cursor === null ? undefined : lt(orders.id, cursor)
  )).orderBy(desc(orders.id)).limit(9);
}

export async function findOrdersByCpfAndEmail(cpf: string, email: string) {
  if (!hasDatabase()) return [];
  return getDb().select({ code: orders.code, publicToken: orders.publicToken, email: orders.customerEmail })
    .from(orders)
    .where(and(eq(orders.customerDocument, cpf), sql`lower(trim(${orders.customerEmail})) = ${email}`))
    .orderBy(desc(orders.id)).limit(20);
}

export async function adminGetOrder(id: number): Promise<OrderRow | null> {
  if (!hasDatabase()) return null;
  const [row] = await getDb().select().from(orders).where(eq(orders.id, id));
  return row ?? null;
}

// Ambos os provedores persistem o vencimento do Pix em UTC, no formato ISO.
const expiredUnpaidOrder = () => sql<boolean>`
  ${orders.status} = 'pendente' and ${orders.paidAt} is null
  and ${orders.paymentMethod} <> 'whatsapp'
  and (
    coalesce(${orders.paymentStatus} in ('expired', 'cancelled'), false)
    or (
      ${orders.paymentMethod} = 'pix'
      and coalesce(${orders.paymentStatus} in ('pending', 'aguardando'), true)
      and coalesce(${orders.paymentData}->>'pixExpiresAt' <= ${new Date().toISOString()}, false)
    )
  )`;

export async function adminListOrdersForPanel() {
  if (!hasDatabase()) return [];
  return getDb().select({ ...getTableColumns(orders), archived: expiredUnpaidOrder() })
    .from(orders).orderBy(desc(orders.id));
}

export async function adminCountOrders(status: OrderStatus) {
  if (!hasDatabase()) return 0;
  return getDb().$count(orders, and(eq(orders.status, status), sql`not (${expiredUnpaidOrder()})`));
}

/**
 * Soma (sign = 1) ou desconta (sign = -1) as quantidades do pedido no estoque
 * de cada tamanho. O estoque pode ficar negativo: isso indica venda acima do
 * disponível e mantém a devolução exata se o pedido for cancelado depois.
 */
async function moveStock(tx: OrderTransaction, order: Pick<OrderRow, "items">, sign: 1 | -1) {
  const ids = [...new Set(order.items.map(i => i.productId))];
  if (!ids.length) return;
  const rows = await tx.select({ id: products.id, sizes: products.sizes, colors: products.colors })
    .from(products).where(inArray(products.id, ids)).orderBy(asc(products.id)).for("update");
  for (const row of rows) {
    let changed = false;
    const sizes = row.sizes.map(s => {
      const items = order.items.filter(i => i.productId === row.id && i.size === s.size);
      if (!items.length) return s;
      if (s.stockByColor && row.colors.length) {
        const quantities = new Map(Object.entries(s.stockByColor));
        for (const { color, qty } of items) {
          if (!row.colors.includes(color)) continue;
          quantities.set(color, (quantities.get(color) ?? 0) + sign * qty);
          changed = true;
        }
        return { ...s, stockByColor: Object.fromEntries(quantities), stock: [...quantities.values()].reduce((sum, qty) => sum + qty, 0) };
      }
      changed = true;
      return { ...s, stock: s.stock + sign * items.reduce((sum, i) => sum + i.qty, 0) };
    });
    if (changed) await tx.update(products).set({ sizes }).where(eq(products.id, row.id));
  }
}

export async function adminSetOrderStatus(id: number, status: OrderStatus) {
  await withOrderTransaction(async tx => {
    const order = await lockOrder(tx, id);
    if (!order) throw new Error("Pedido não encontrado.");
    const apply = holdsStock(status);
    if (apply !== order.stockApplied) await moveStock(tx, order, apply ? -1 : 1);
    await tx.update(orders).set({ status, stockApplied: apply }).where(eq(orders.id, id));
  });
}

export async function adminUpdateOrder(id: number, data: Partial<Pick<NewOrderRow, "trackingCode" | "adminNotes" | "label" | "customerDocument">>) {
  await getDb().update(orders).set(data).where(eq(orders.id, id));
}

export type OrderSelection = Pick<OrderRow, "id" | "code" | "status" | "paymentStatus" | "stockApplied"> & { paid: boolean };

export async function adminDeleteOrders(selection: OrderSelection[] | number) {
  const expected = typeof selection === "number" ? null : new Map(selection.map(o => [o.id, o]));
  const ids = typeof selection === "number" ? [selection] : selection.map(o => o.id);
  return withOrderTransaction(async tx => {
    const rows = await tx.select().from(orders).where(inArray(orders.id, ids)).orderBy(asc(orders.id)).for("update");
    if (expected) {
      if (rows.length !== ids.length) return false;
      for (const row of rows) {
        const before = expected.get(row.id);
        if (!before || before.code !== row.code || before.status !== row.status ||
            before.paymentStatus !== row.paymentStatus || before.paid !== Boolean(row.paidAt) ||
            before.stockApplied !== row.stockApplied) return false;
      }
    }
    const items = rows.filter(row => row.stockApplied).flatMap(row => row.items);
    if (items.length) await moveStock(tx, { items }, 1);
    await tx.delete(orders).where(inArray(orders.id, ids));
    return true;
  });
}

// ---- Pagamento online (Mercado Pago) ----

export async function getOrderByToken(token: string): Promise<OrderRow | null> {
  if (!hasDatabase() || !/^[0-9a-f]{32,64}$/.test(token)) return null;
  const [row] = await getDb().select().from(orders).where(eq(orders.publicToken, token));
  return row ?? null;
}

export async function getOrderByCode(code: string): Promise<OrderRow | null> {
  if (!hasDatabase()) return null;
  const [row] = await getDb().select().from(orders).where(eq(orders.code, code));
  return row ?? null;
}

export async function getOrderByAsaasCheckout(checkoutId: string) {
  const [order] = await getDb().select().from(orders).where(and(
    eq(orders.paymentId, checkoutId),
    sql`${orders.paymentData}->>'provider' = 'asaas'`
  )).limit(1);
  return order;
}

export async function closeAsaasCheckout(id: number, paymentStatus: "expired" | "cancelled") {
  await getDb().update(orders).set({ paymentStatus }).where(and(eq(orders.id, id), isNull(orders.paidAt)));
}

export async function setOrderPayment(id: number, data: Pick<NewOrderRow, "paymentId" | "paymentStatus" | "paymentData">) {
  await getDb().update(orders).set(data).where(eq(orders.id, id));
}

/**
 * Registra o status de um pagamento confirmado pelo provedor.
 * Aprovado (com o valor certo) marca o pedido como pago e, se ainda estava
 * aguardando, passa para "Em preparação" (o que baixa o estoque).
 * Devolve verdadeiro quando o pedido acabou de ser pago.
 */
export async function applyPayment(order: OrderRow, payment: { id: string; status: string; amount: number }) {
  if (order.paidAt) return false;
  const updated = await withOrderTransaction(async tx => {
    const current = await lockOrder(tx, order.id);
    if (!current || current.paidAt) return null;
    const approved = payment.status === "approved" && payment.amount >= current.total - 0.01;
    const prepare = approved && current.status === "pendente";
    if (prepare && !current.stockApplied) await moveStock(tx, current, -1);
    const [row] = await tx.update(orders).set({
      paymentId: payment.id,
      paymentStatus: payment.status,
      ...(approved ? { paidAt: new Date() } : {}),
      ...(prepare ? { status: "preparacao", stockApplied: true } : {})
    }).where(eq(orders.id, current.id)).returning();
    if (payment.status === "approved" && !approved) console.error(`Pagamento ${payment.id} aprovado com valor menor que o pedido ${current.code}.`);
    return approved ? row : null;
  });
  if (!updated) return false;
  await Promise.all([
    notifySale(updated, "paid"),
    notifyOrderPush(updated, "paid"),
    updated.customerEmail ? sendBuyerOrderLinks(updated.customerEmail, [updated], "paid") : undefined
  ]);
  return true;
}

/** Apaga um pedido que nem chegou a existir para o cliente (ex.: falhou ao criar o pagamento). */
export async function discardOrder(id: number) {
  await getDb().delete(orders).where(and(eq(orders.id, id), eq(orders.stockApplied, false)));
}
