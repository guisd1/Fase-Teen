"use server";

import { requireAdmin } from "@/lib/auth";
import { getShippingInfo } from "@/db/products";
import { getPromotions } from "@/db/settings";
import { checkCoupon } from "@/db/coupons";
import { checkFirstVisitCoupon, firstVisitKey } from "@/db/first-visit";
import { adminGetOrder, CheckoutConflict, createOrder, discardOrder, findAttempt, setOrderPayment, updateParts } from "@/db/orders";
import type { OrderItem } from "@/db/schema";
import { couponDiscount, isFirstVisitCode, normalizeCode } from "@/lib/coupon";
import { orderGift } from "@/lib/gift";
import { stockProblem } from "@/lib/stock-check";
import { isPreorder } from "@/lib/preorder";
import { isValidCpf, cleanCpf } from "@/lib/cpf";
import { getPaymentProvider } from "@/lib/payment-provider";
import { asaasSandbox, asaasCardCharges } from "@/lib/asaas";
import { asaasPhone, isAsaasFullName, ASAAS_MINIMUM_PAYMENT } from "@/lib/asaas-validation";
import { issuePart, type PartQuote } from "@/lib/split-payments";
import { schedulePaymentCheck } from "@/lib/payment-jobs";
import { revalidatePath } from "next/cache";

export type LinkInput = {
  key: string; name: string; phone: string; cpf: string; email: string; coupon: string; notes: string;
  lines: { id: number; size: string; color: string; qty: number; group: number; method: "pix" | "card" }[];
};
export type Review = { parts: PartQuote[]; discount: number; total: number; gift?: string };

export async function prepareLinks(input: LinkInput, accepted?: Review): Promise<{error?:string; review?:Review; id?:number}> {
  await requireAdmin();
  if (getPaymentProvider() !== "asaas") return {error:"Asaas indisponível."};
  const {name,phone,email,lines,key} = input;
  if (!/^[a-f0-9-]{36}$/i.test(key) || !isAsaasFullName(name) || !asaasPhone(phone) ||
      (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return {error:"Confira nome completo, WhatsApp com DDD e e-mail."};
  if (!Array.isArray(lines) || !lines.length || lines.length > 50 || lines.some(l =>
    !Number.isSafeInteger(l.id) || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 50 ||
    !Number.isInteger(l.group) || l.group < 1 || l.group > 10 || !["pix","card"].includes(l.method)))
    return {error:"Confira peças e quantidades."};
  const attempt = "links-" + key;
  const existing = await findAttempt(attempt);
  if (existing) return {id:existing.id};
  const promos = await getPromotions();
  const catalog = await getShippingInfo([...new Set([...lines.map(l=>l.id),...promos.gifts.map(g=>g.productId)])]);
  const items: OrderItem[] = [];
  const groups = new Map<number,PartQuote>();
  let subtotal = 0, standard = 0, pix = 0;
  for (const l of lines) {
    const p = catalog.find(p=>p.id===l.id);
    if (!p || (!p.sizes.length && l.size) || isPreorder(p,l.size)) return {error:"Confira a disponibilidade das peças."};
    const price = l.method === "pix" ? p.pixPrice : p.cardPrice;
    const cents = Math.round(price*100)*l.qty;
    subtotal += cents;
    standard += Math.round(p.cardPrice*100)*l.qty;
    pix += Math.round(p.pixPrice*100)*l.qty;
    const group = groups.get(l.group) ?? {method:l.method,cents:0,label:""};
    if (group.method !== l.method) return {error:"Cada link deve usar apenas uma forma de pagamento."};
    group.cents += cents;
    group.label += (group.label ? ", " : "") + [l.qty+"× "+p.name,l.size,l.color].filter(Boolean).join(" • ");
    groups.set(l.group,group);
    items.push({productId:p.id,name:p.name,reference:p.reference,size:l.size,color:l.color,qty:l.qty,price});
  }
  const problem = stockProblem(items,catalog);
  if (problem) return {error:problem};
  const gift = orderGift(promos.gifts,pix/100,catalog,items);
  if (gift) {
    const {product,...line} = gift;
    items.push({...line,name:product.name,reference:product.reference,price:0,giftOriginalPrice:product.pixPrice});
  }
  const code = normalizeCode(input.coupon);
  const cpf = cleanCpf(input.cpf);
  const first = !!code && isFirstVisitCode(code,promos.firstVisitCouponCode);
  if ((first || input.cpf) && !isValidCpf(cpf)) return {error:"Informe um CPF válido para a compra."};
  let discount=0, couponId:number|undefined;
  if (code) {
    const result = first ? checkFirstVisitCoupon(code,promos) : await checkCoupon(code,standard/100);
    if ("error" in result) return {error:result.error};
    if ("id" in result.coupon && typeof result.coupon.id==="number") couponId=result.coupon.id;
    discount = Math.round(couponDiscount({...result.coupon,minSubtotal:null},subtotal/100)*100);
  }
  const parts = [...groups].sort(([a],[b])=>a-b).map(([,g])=>g);
  // Rateio pelo acumulado para que os centavos fechem exatamente.
  let base=0, allocated=0;
  for (const part of parts) {
    base += part.cents;
    const accumulated = Math.round(discount*base/subtotal);
    part.cents -= accumulated-allocated;
    allocated = accumulated;
    if (!Number.isSafeInteger(part.cents) || part.cents < ASAAS_MINIMUM_PAYMENT*100)
      return {error:"Cada link precisa totalizar pelo menos R$ 5,00 após o desconto."};
  }
  const total = (subtotal-discount)/100;
  const review = {parts,discount:discount/100,total,gift:gift?.product.name};
  if (!accepted) return {review};
  if (accepted.total !== total || accepted.discount !== review.discount || accepted.gift !== review.gift ||
      JSON.stringify(accepted.parts) !== JSON.stringify(parts)) return {error:"Os valores ou o brinde mudaram. Revise novamente."};
  let order;
  try {
    order = await createOrder({
      customerName:name.slice(0,120),customerPhone:asaasPhone(phone)!,customerDocument:cpf||null,customerEmail:email||null,
      deliveryMode:"pickup",adminNotes:input.notes.slice(0,1000),source:"presencial",items,subtotal:subtotal/100,
      total,discount:review.discount,couponCode:code||null,paymentMethod:"split",
      paymentData:{provider:"asaas",sandbox:asaasSandbox(),attempt,couponId,
        firstVisitKey:first ? firstVisitKey(cpf) ?? undefined : undefined,reservedUntil:new Date(Date.now()+1800000).toISOString()}
    });
    await schedulePaymentCheck(order.id);
    const links = await Promise.all(parts.map((part,i)=>issuePart(order!,part,i)));
    if (new Set(links.map(p=>p.id)).size!==links.length) throw Error("Links repetidos");
    await setOrderPayment(order.id,{paymentId:attempt,paymentStatus:"aguardando",
      paymentData:{parts:links,reservedUntil:new Date(Math.max(...links.map(p=>p.expires))).toISOString()}});
    revalidatePath("/", "layout");
    return {id:order.id};
  } catch (e) {
    if (order) await discardOrder(order.id).catch(()=>false);
    return {error:e instanceof CheckoutConflict ? e.message : "Não foi possível gerar os links. Confira os pedidos antes de tentar novamente."};
  }
}

export async function renewLink(orderId:number, id:string) {
  await requireAdmin();
  const row = await adminGetOrder(orderId);
  const data=row?.paymentData;
  const index=data?.parts?.findIndex(p=>p.id===id) ?? -1;
  const part=data?.parts?.[index];
  if (!row || row.paymentStatus!=="partial" || part?.status!=="expired" || data?.sandbox!==asaasSandbox() ||
      getPaymentProvider()!=="asaas") return false;
  try {
    if ((await asaasCardCharges(id)).length) return false;
    const next=await issuePart(row,part,index);
    await schedulePaymentCheck(row.id,"check","-"+next.id);
    const saved=await updateParts(row.id,new Map([[id,next]]));
    revalidatePath("/", "layout");
    return !!saved?.paymentData?.parts?.some(p=>p.id===next.id);
  } catch { return false; }
}
