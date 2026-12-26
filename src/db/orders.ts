import { randomBytes, randomInt } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { notifySale, sendBuyerOrderLinks } from "@/lib/order-email";
import { notifyOrderPush } from "@/lib/push";
import { getDb, hasDatabase } from "./client";
import { coupons, settings, orders, products, type NewOrderRow, type OrderRow } from "./schema";
import { stockProblem } from "@/lib/stock-check";
import { markCartRecovered } from "./recovery";
import { schedulePaymentCheck } from "@/lib/payment-jobs";
import { isPaymentIssue } from "@/lib/payment-labels";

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

export class CheckoutConflict extends Error {
  constructor(message: string, readonly field: "stockChanged" | "couponChanged" | "inProgress") {
    super(message);
  }
}

export function isOpenPayment(order: OrderRow) {
  return order.paymentMethod !== "whatsapp" && !order.paidAt && !isPaymentIssue(order.paymentStatus) &&
    !["expired", "cancelled", "rejected"].includes(order.paymentStatus ?? "");
}

export async function findAttempt(attempt: string) {
  const [order] = await getDb().select().from(orders)
    .where(sql`${orders.paymentData}->>'attempt' = ${attempt}`).orderBy(desc(orders.id)).limit(1);
  return order;
}

async function reserveCheckout(tx: OrderTransaction, row: OrderRow) {
  const data = row.paymentData!;
  if (data.firstVisitKey) {
    const [claim] = await tx.insert(settings).values({ key: data.firstVisitKey, value: row.id })
      .onConflictDoNothing().returning({ key: settings.key });
    if (!claim) throw new CheckoutConflict("Este CPF já usou o cupom ou tem um pedido em aberto com ele.", "couponChanged");
  }
  if (data.couponId) {
    const [claim] = await tx.update(coupons).set({ uses: sql`${coupons.uses} + 1` })
      .where(and(eq(coupons.id, data.couponId), eq(coupons.active, true),
        sql`(${coupons.maxUses} is null or ${coupons.uses} < ${coupons.maxUses})`))
      .returning({ id: coupons.id });
    if (!claim) throw new CheckoutConflict("O cupom não está mais disponível.", "couponChanged");
  }
  await moveStock(tx, row, -1);
}

const isUniqueViolation = (error: unknown) => {
  const e = error as { code?: string; cause?: { code?: string } };
  return (e?.cause?.code ?? e?.code) === "23505";
};

/** Grava o pedido com um código aleatório de 6 dígitos (tenta outro se já existir). */
export async function createOrder(data: Omit<NewOrderRow, "code" | "publicToken">) {
  for (let attempt = 0; ; attempt++) {
    try {
      const values = { ...data, code: randomCode(), publicToken: randomBytes(16).toString("hex") };
      const attemptKey = data.paymentData?.attempt;
      if (attemptKey) {
        return await withOrderTransaction(async tx => {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${attemptKey}, 0))`);
          const [existing] = await tx.select().from(orders)
            .where(sql`${orders.paymentData}->>'attempt' = ${attemptKey}`).limit(1);
          if (existing && existing.paymentMethod === "store" && data.paymentMethod === "store") {
            return { id: existing.id, code: existing.code, publicToken: existing.publicToken };
          }
          if (existing) throw new CheckoutConflict("Já recebemos este pedido. Consulte Meu pedido antes de tentar novamente.", "inProgress");
          const [row] = await tx.insert(orders).values({ ...values, stockApplied: true }).returning();
          await reserveCheckout(tx, row);
          return { id: row.id, code: row.code, publicToken: row.publicToken };
        });
      }
      const [row] = await getDb().insert(orders).values(values)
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
    sql`coalesce(${orders.paymentStatus}, '') not in ('expired','cancelled','refunded','charged_back')`,
    sql`${orders.paymentData}->>'provider' = 'asaas'`,
    sql`(${orders.paymentMethod} in ('card','split') or ${orders.paymentData}->>'asaasPix' = 'true')`,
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

export async function adminGetOrder(id: number) {
  if (!hasDatabase()) return null;
  const [row] = await getDb().select({ ...getTableColumns(orders), archived: expiredUnpaidOrder() }).from(orders).where(eq(orders.id, id));
  return row ?? null;
}

// Pedidos antigos sem reserva podem não ter recebido o vencimento do provedor.
// Arquivar pela janela da loja não cancela a cobrança nem impede confirmação posterior.
const expiredUnpaidOrder = () => sql<boolean>`
  ${orders.status} = 'pendente' and ${orders.paidAt} is null
  and ${orders.paymentMethod} in ('pix','card','split')
  and (
    coalesce(${orders.paymentStatus} in ('expired', 'cancelled'), false)
    or (
      ${orders.paymentMethod} in ('pix','card')
      and ${orders.paymentData}->>'reservedUntil' is null
      and not ${orders.stockApplied}
      and coalesce(${orders.paymentStatus}, '') in ('','pending','aguardando')
      and (
        ${orders.createdAt} <= now() - interval '30 minutes'
        or coalesce(${orders.paymentData}->>'pixExpiresAt' <= ${new Date().toISOString()}, false)
      )
    )
  )`;

export async function adminOrderCounts() {
  if (!hasDatabase()) return { preparing: 0, archived: 0 };
  const [counts] = await getDb().select({
    preparing: sql<number>`count(*) filter (where ${orders.status} = 'preparacao'
      and ${orders.paidAt} is not null and ${orders.paymentStatus} = 'approved')::int`,
    archived: sql<number>`count(*) filter (where ${expiredUnpaidOrder()})::int`
  }).from(orders);
  return counts;
}

export async function adminListOrdersForPanel() {
  if (!hasDatabase()) return [];
  return getDb().select({ ...getTableColumns(orders), archived: expiredUnpaidOrder() })
    .from(orders).orderBy(desc(orders.id));
}

export async function adminCountOrders(status: OrderStatus) {
  if (!hasDatabase()) return 0;
  return getDb().$count(orders, and(eq(orders.status, status), sql`not (${expiredUnpaidOrder()})`));
}

// Bloqueia sempre na mesma ordem e valida o carrinho inteiro antes da primeira baixa.
async function moveStock(tx: OrderTransaction, order: Pick<OrderRow, "items">, sign: 1 | -1) {
  const ids = [...new Set(order.items.map(i => i.productId))];
  if (!ids.length) return;
  const rows = await tx.select({ id: products.id, name: products.name, active: products.active, sizes: products.sizes, colors: products.colors })
    .from(products).where(inArray(products.id, ids)).orderBy(asc(products.id)).for("update");
  if (sign === -1) {
    if (rows.length !== ids.length || rows.some(row => !row.active)) {
      throw new CheckoutConflict("Uma peça não está mais disponível. Confira o carrinho.", "stockChanged");
    }
    const problem = stockProblem(order.items, rows);
    if (problem) throw new CheckoutConflict(problem, "stockChanged");
  }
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
    if (isOpenPayment(order)) throw new Error("Aguarde a confirmação ou o encerramento do pagamento antes de mudar o status.");
    if (isPaymentIssue(order.paymentStatus) && status !== "cancelado") throw new Error("Confira o estorno ou a contestação antes de enviar.");
    const apply = holdsStock(status);
    if (apply !== order.stockApplied) await moveStock(tx, order, apply ? -1 : 1);
    await tx.update(orders).set({ status, stockApplied: apply,
      ...(apply && order.paymentData?.stockConflict && { paymentData: { ...order.paymentData, stockConflict: false } })
    }).where(eq(orders.id, id));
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
    if (rows.some(row => isOpenPayment(row) || (row.paymentMethod === "split" && isPaymentIssue(row.paymentStatus)))) return false;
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

export async function getOrderByToken(token: string) {
  if (!hasDatabase() || !/^[0-9a-f]{32,64}$/.test(token)) return null;
  const [row] = await getDb().select({ ...getTableColumns(orders), archived: expiredUnpaidOrder() }).from(orders).where(eq(orders.publicToken, token));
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

async function releaseReservation(tx: OrderTransaction, row: OrderRow) {
  const data = row.paymentData;
  if (!data?.reservedUntil) return;
  if (data.firstVisitKey) {
    await tx.delete(settings).where(and(eq(settings.key, data.firstVisitKey), eq(settings.value, row.id)));
  }
  if (data.couponId) {
    await tx.update(coupons).set({ uses: sql`greatest(0, ${coupons.uses} - 1)` }).where(eq(coupons.id, data.couponId));
  }
  if (row.stockApplied) await moveStock(tx, row, 1);
}

export async function findPaymentPart(checkoutId: string) {
  const [row] = await getDb().select().from(orders).where(and(eq(orders.paymentMethod, "split"),
    sql`${orders.paymentData}->'parts' @> ${JSON.stringify([{ id: checkoutId }])}::jsonb`)).limit(1);
  return row;
}

export async function updateParts(id: number, changes: Map<string, import("./schema").PaymentPart>) {
  return withOrderTransaction(async tx => {
    const row = await lockOrder(tx, id);
    const data = row?.paymentData;
    if (!row || !data?.parts || row.paymentMethod !== "split" || row.paidAt || isPaymentIssue(row.paymentStatus)) return null;
    if (!isOpenPayment(row)) {
      if (!data.parts.some(part => changes.get(part.id)?.status === "paid")) return null;
      // Pagamento tardio após liberação do estoque exige conferência.
      await tx.update(orders).set({ paymentStatus:"late_payment", paymentData:{ ...data,
        parts:data.parts.map(part=>changes.get(part.id) ?? part), stockConflict:true } }).where(eq(orders.id,id));
      return null;
    }
    const parts = data.parts.map(part => {
      const next = changes.get(part.id);
      if (!next || part.status === "paid") return part;
      if (next.id !== part.id && (part.status !== "expired" || !data.parts!.some(p => p.status === "paid"))) return part;
      return next;
    });
    if (parts.every((p,i) => p === data.parts![i])) return row;
    const [saved] = await tx.update(orders).set({
      paymentStatus: parts.some(p => p.status === "paid") ? "partial" : "aguardando",
      paymentData: { ...data, parts, reservedUntil: new Date(Math.max(...parts.map(p => p.expires))).toISOString() }
    }).where(eq(orders.id,id)).returning();
    return saved;
  });
}

export async function closeAsaasCheckout(id: number, paymentStatus: "expired" | "cancelled") {
  return withOrderTransaction(async tx => {
    const row = await lockOrder(tx, id);
    if (!row || !isOpenPayment(row) || row.paymentData?.provider !== "asaas") return false;
    if (row.paymentData.parts?.some(p => p.status !== "expired")) return false;
    await releaseReservation(tx, row);
    const data = row.paymentData;
    await tx.update(orders).set({
      paymentStatus,
      ...(data.reservedUntil && { stockApplied: false }),
      paymentData: { ...data, attempt: undefined, reservedUntil: undefined, pixCode: undefined, pixQrBase64: undefined, checkoutUrl: undefined }
    }).where(eq(orders.id, id));
    return true;
  });
}

export async function setOrderPayment(id: number, data: Pick<NewOrderRow, "paymentId" | "paymentStatus" | "paymentData">) {
  const [saved] = await getDb().update(orders).set({
    ...data,
    paymentData: sql`coalesce(${orders.paymentData}, '{}'::jsonb) || ${JSON.stringify(data.paymentData)}::jsonb`
  }).where(and(eq(orders.id, id), isNull(orders.paidAt), isNull(orders.paymentStatus))).returning({ id: orders.id });
  if (!saved) throw new Error("O pedido mudou durante a criação do pagamento.");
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
    if (!current || current.paidAt || isPaymentIssue(current.paymentStatus)) return null;
    if (current.paymentMethod === "split" && (current.paymentId !== payment.id ||
        !current.paymentData?.parts?.length || current.paymentData.parts.some(p => p.status !== "paid") ||
        current.paymentData.parts.reduce((n,p) => n + p.cents, 0) !== Math.round(current.total * 100))) return null;
    const approved = payment.status === "approved" && Math.round(payment.amount * 100) === Math.round(current.total * 100);
    let prepare = approved && current.status === "pendente";
    let stockConflict = approved && current.status === "cancelado";
    if (prepare && !current.stockApplied) {
      try {
        await moveStock(tx, current, -1);
      } catch (error) {
        if (!(error instanceof CheckoutConflict)) throw error;
        stockConflict = true;
        prepare = false;
      }
    }
    const [row] = await tx.update(orders).set({
      paymentId: payment.id,
      paymentStatus: payment.status === "approved" && !approved ? "in_process" : payment.status,
      ...(approved ? {
        paidAt: new Date(),
        paymentData: {
          ...current.paymentData, reservedUntil: undefined, stockConflict,
          pendingMail: current.customerEmail ? ["store", "buyer"] as ("store" | "buyer")[] : ["store"] as "store"[]
        }
      } : {}),
      ...(prepare ? { status: "preparacao", stockApplied: true } : {})
    }).where(eq(orders.id, current.id)).returning();
    if (payment.status === "approved" && !approved) console.error(`Pagamento ${payment.id} aprovado com valor menor que o pedido ${current.code}.`);
    return approved ? row : null;
  });
  if (!updated) return false;
  await Promise.allSettled([
    markCartRecovered(updated.customerPhone, updated.code),
    notifyOrderPush(updated, "paid"),
    deliverPaymentMail(updated.id).then(async done => {
      if (!done) await schedulePaymentCheck(updated.id, "mail");
    })
  ]);
  return true;
}

// Os destinatários pendentes são gravados junto com a aprovação.
export async function deliverPaymentMail(id: number) {
  return withOrderTransaction(async tx => {
    const order = await lockOrder(tx, id);
    if (!order?.paidAt || order.paymentStatus !== "approved") return true;
    const pending = order.paymentData?.pendingMail;
    if (!pending?.length) return true;
    const results = await Promise.all(pending.map(recipient => recipient === "store"
      ? notifySale(order, "paid")
      : sendBuyerOrderLinks(order.customerEmail!, [order], "paid")));
    const remaining = pending.filter((_, i) => results[i] === false);
    await tx.update(orders).set({ paymentData: { ...order.paymentData, pendingMail: remaining } })
      .where(eq(orders.id, id));
    return !remaining.length;
  });
}

export async function flagPaymentIssue(order: OrderRow, status: "refunded" | "charged_back" | "partial_refund") {
  await withOrderTransaction(async tx => {
    const row = await lockOrder(tx, order.id);
    if (!row || row.paymentStatus === "refunded" || row.paymentStatus === status) return;
    const cancel = status === "refunded" && (row.status === "pendente" || row.status === "preparacao");
    if (cancel && row.stockApplied) await moveStock(tx, row, 1);
    await tx.update(orders).set({
      paymentStatus: status,
      paymentData: { ...row.paymentData, reservedUntil: undefined, checkoutUrl: undefined, pixCode: undefined, pixQrBase64: undefined },
      ...(cancel && { status: "cancelado", stockApplied: false })
    }).where(eq(orders.id, row.id));
  });
}

/** Apaga um pedido que nem chegou a existir para o cliente (ex.: falhou ao criar o pagamento). */
export async function discardOrder(id: number) {
  return withOrderTransaction(async tx => {
    const row = await lockOrder(tx, id);
    if (!row || row.paidAt || row.paymentId || row.paymentStatus || row.status !== "pendente") return false;
    await releaseReservation(tx, row);
    await tx.delete(orders).where(eq(orders.id, id));
    return true;
  });
}
