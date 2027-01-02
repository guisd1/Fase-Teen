import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { orders, type OrderRow } from "./schema";

const stages: OrderRow["status"][] = ["preparacao", "enviado", "entregue"];

export function paidSaleFilter() {
  return and(inArray(orders.status, stages), isNotNull(orders.paidAt), eq(orders.paymentStatus, "approved"));
}

export function isPaidSale(o: OrderRow) {
  return stages.includes(o.status) && !!o.paidAt && o.paymentStatus === "approved";
}

export function salesTotal(paid: OrderRow[]) {
  return paid.reduce((sum, o) => sum + Math.round(o.total * 100), 0) / 100;
}

// Rateio por valores acumulados para preservar os centavos após descontos.
export function soldItems(o: OrderRow) {
  const items = o.items.filter(i => i.giftOriginalPrice == null && i.price > 0 && i.qty > 0);
  const weight = items.reduce((sum, i) => sum + Math.round(i.price * 100) * i.qty, 0);
  const net = Math.max(0, Math.round(o.total * 100) - Math.round(o.freight * 100));
  let accumulated = 0, allocated = 0;
  return items.map(item => {
    accumulated += Math.round(item.price * 100) * item.qty;
    const target = weight ? Math.round(net * accumulated / weight) : 0;
    const revenue = (target - allocated) / 100;
    allocated = target;
    return { item, revenue };
  });
}
