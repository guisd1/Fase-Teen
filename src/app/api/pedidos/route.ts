import { getShippingInfo } from "@/db/products";
import { createHash } from "node:crypto";
import { CheckoutConflict, createOrder, discardOrder, findAttempt, setOrderPayment } from "@/db/orders";
import { schedulePaymentCheck } from "@/lib/payment-jobs";
import type { OrderAddress, OrderItem, OrderShipping, PaymentMethod } from "@/db/schema";
import { hasDatabase } from "@/db/client";
import { cleanCep } from "@/lib/format";
import { rateLimited } from "@/lib/redis";
import { checkCoupon, redeemCoupon, releaseCoupon } from "@/db/coupons";
import { couponDiscount, isFirstVisitCode, normalizeCode } from "@/lib/coupon";
import { checkFirstVisitCoupon, firstVisitKey, reserveFirstVisitCoupon } from "@/db/first-visit";
import { QuoteError, quoteShipping } from "@/lib/shipping-quote";
import { createCardCheckout, createPixPayment, saveLastError } from "@/lib/mercado-pago";
import { asaasSandbox, createAsaasCheckout, createAsaasPix, deleteAsaasPix } from "@/lib/asaas";
import { asaasPhone, isAsaasFullName, ASAAS_MINIMUM_ERROR, ASAAS_MINIMUM_PAYMENT, ASAAS_NAME_ERROR, ASAAS_PHONE_ERROR } from "@/lib/asaas-validation";
import { getPaymentProvider } from "@/lib/payment-provider";
import { getStore } from "@/stores";
import { cleanSource } from "@/lib/traffic-source";
import { cleanCpf, isValidCpf } from "@/lib/cpf";
import { getPromotions } from "@/db/settings";
import { discountedFreight } from "@/lib/promotions";
import { markCartRecovered } from "@/db/recovery";
import { after } from "next/server";
import { notifySale, sendBuyerOrderLinks } from "@/lib/order-email";
import { notifyOrderPush } from "@/lib/push";
import { adminGetOrder } from "@/db/orders";
import { isPreorder } from "@/lib/preorder";
import { orderGift } from "@/lib/gift";
import { stockProblem } from "@/lib/stock-check";

export const dynamic = "force-dynamic";

/** Notificação de pedido novo no celular da loja (Pix/cartão ainda sem pagar também avisam). */
async function pushNewOrder(id: number) {
  const saved = await adminGetOrder(id).catch(() => null);
  if (saved) await notifyOrderPush(saved, "new");
}

const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const round = (n: number) => Math.round(n * 100) / 100;

/*
  Grava o pedido feito pelo checkout.
  - WhatsApp: o pedido fica registrado e o cliente combina o pagamento pela conversa.
    O frete é o que o cliente escolheu no carrinho e fica só como registro.
  - Pix / cartão (Mercado Pago): o frete é cotado de novo aqui e o pagamento é criado
    com o total calculado no servidor.
  Nome, preço e referência dos produtos vêm sempre do banco, nunca do navegador.
*/
export async function POST(request: Request) {
  if (!hasDatabase()) return reply(503, { error: "Banco de dados não configurado." });
  // Até 30 pedidos por hora por IP, para ninguém encher a lista de pedidos falsos.
  // Não dá para ser muito menos: na internet do celular vários clientes saem pelo mesmo IP da operadora.
  if (await rateLimited(request, "orders", 30, 60 * 60)) return reply(429, { error: "Muitos pedidos em pouco tempo. Tente novamente mais tarde." });

  const store = getStore();
  const body = await request.json().catch(() => null);
  const requested = body?.paymentMethod;
  const provider = getPaymentProvider();
  const paymentMethod: PaymentMethod = requested === "pix" || requested === "card" ? requested : "whatsapp";
  const online = paymentMethod !== "whatsapp";
  const usesAsaas = online && provider === "asaas";
  if (online && !provider) return reply(503, { error: "Pagamento online indisponível. Você pode finalizar pelo WhatsApp." });

  const customerName = str(body?.customer?.name, 120);
  const customerPhone = str(body?.customer?.phone, 40);
  const customerEmail = str(body?.customer?.email, 160) || null;
  if (!customerName || !customerPhone) return reply(400, { error: "Nome e WhatsApp são obrigatórios." });
  if (online && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail ?? "")) return reply(400, { error: "Informe um e-mail válido para pagar online." });

  if (usesAsaas && !isAsaasFullName(customerName)) return reply(400, { error: ASAAS_NAME_ERROR });
  if (usesAsaas && !asaasPhone(customerPhone)) return reply(400, { error: ASAAS_PHONE_ERROR });

  const rawItems: unknown[] = Array.isArray(body?.items) ? body.items : [];
  if (!rawItems.length) return reply(400, { error: "Carrinho vazio." });
  if (rawItems.length > 50 || body.items.some((item: { qty?: number }) => !Number.isInteger(item?.qty) || !item.qty || item.qty < 1 || item.qty > 50)) {
    return reply(400, { error: "Confira as quantidades. O limite é de 50 itens distintos e 50 unidades por variação." });
  }
  const clientKey = request.headers.get("Idempotency-Key");
  const attempt = createHash("sha256").update(JSON.stringify([
    clientKey ?? crypto.randomUUID(), paymentMethod, customerEmail, customerPhone, cleanCpf(body.customer.document),
    rawItems, body.deliveryMode, body.shipping?.id, body.address, customerName, body.notes,
    normalizeCode(body.couponCode), body.expectedTotal
  ])).digest("hex");
  if (usesAsaas) {
    const previous = await findAttempt(attempt);
    if (previous) {
      const data = previous.paymentData;
      if (clientKey && /^[a-f0-9-]{36}$/i.test(clientKey) && !previous.paidAt &&
          data?.reservedUntil && Date.parse(data.reservedUntil) > Date.now() && (data.checkoutUrl || data.pixCode)) {
        return reply(200, {
          code: previous.code, token: previous.publicToken, total: previous.total, checkoutUrl: data.checkoutUrl,
          pix: data.asaasPix ? { pixCode: data.pixCode, pixQrBase64: data.pixQrBase64, pixExpiresAt: data.pixExpiresAt } : undefined
        });
      }
      return reply(409, { error: "Este pedido já foi registrado. Consulte Meu pedido antes de tentar novamente." });
    }
  }

  const promos = await getPromotions();
  const ids = rawItems.map(i => Number((i as { id?: unknown })?.id)).filter(Number.isInteger);
  ids.push(...promos.gifts.map(gift => gift.productId));
  const catalog = await getShippingInfo([...new Set(ids)]);
  const items: OrderItem[] = [];
  // Preço do Pix de cada item (o pedido guarda o preço cheio, do cartão).
  const pixPrices: number[] = [];
  for (const raw of rawItems as { id?: unknown; size?: unknown; color?: unknown; qty?: unknown; preorder?: unknown }[]) {
    const product = catalog.find(p => p.id === Number(raw?.id));
    if (!product) return reply(400, { error: "Um dos produtos do carrinho não está mais disponível. Atualize a página." });
    const size = str(raw.size, 30);
    const preorder = isPreorder(product, size);
    if (typeof raw.preorder === "boolean" && raw.preorder !== preorder) {
      return reply(409, { error: "O prazo de um tamanho mudou. Atualize a página e confira o carrinho.", stockChanged: true });
    }
    items.push({
      productId: product.id,
      name: product.name,
      reference: product.reference,
      size,
      ...(preorder && { preorder: true }),
      color: str(raw.color, 60),
      qty: Math.max(1, Math.min(50, Math.floor(Number(raw.qty) || 1))),
      price: product.cardPrice
    });
    pixPrices.push(product.pixPrice);
  }

  // Estoque conferido agora (a página pode estar desatualizada): não aceita mais peças do que tem no tamanho.
  const outOfStock = stockProblem(items, catalog);
  if (outOfStock) return reply(409, { error: outOfStock, stockChanged: true });

  const pixSubtotal = round(items.reduce((sum, i, index) => sum + pixPrices[index] * i.qty, 0));
  const gift = orderGift(promos.gifts, pixSubtotal, catalog, items);
  if (body?.giftProductId !== undefined && body.giftProductId !== (gift?.productId ?? null)) {
    return reply(409, { error: "O brinde mudou ou esgotou. Atualize a página e confira o carrinho.", stockChanged: true });
  }
  if (gift) {
    const { product, ...line } = gift;
    items.push({ ...line, name: product.name, reference: product.reference, price: 0, giftOriginalPrice: product.pixPrice });
  }

  const pickup = body?.deliveryMode === "pickup";
  let address: OrderAddress | null = null;
  let shipping: OrderShipping | null = null;
  let freight = 0;
  if (!pickup) {
    const a = body?.address ?? {};
    address = {
      cep: cleanCep(a.cep), address: str(a.address), number: str(a.number, 30), complement: str(a.complement, 120),
      district: str(a.district, 120), city: str(a.city, 120), state: str(a.state, 2).toUpperCase()
    };
    if (address.cep.length !== 8 || !address.address || !address.city) return reply(400, { error: "Endereço incompleto." });
    if (usesAsaas && (!address.number || !address.district || !/^[A-Z]{2}$/.test(address.state))) {
      return reply(400, { error: "Preencha o número, o bairro e o estado do endereço de entrega." });
    }
    const s = body?.shipping ?? {};
    if (online) {
      // Cobra o frete cotado agora, não o valor que veio do navegador.
      let option;
      try {
        const quote = await quoteShipping(address.cep, items.map(i => ({ id: i.productId, quantity: i.qty })));
        option = quote.options.find(o => o.id === String(s.id));
      } catch (error) {
        const message = error instanceof QuoteError ? error.message : "Não foi possível conferir o frete agora.";
        return reply(502, { error: `${message} Tente de novo em instantes.` });
      }
      if (!option) return reply(409, { error: "A opção de frete mudou. Calcule o frete de novo no carrinho.", shippingChanged: true });
      // Frete com a taxa do meio de pagamento embutida: a loja recebe o frete inteiro.
      freight = round(paymentMethod === "pix" ? option.pixPrice : option.price);
      shipping = { company: option.company, service: option.service, deliveryTime: option.deliveryTime, price: freight, cost: option.cost, serviceId: option.id };
    } else {
      const price = Number(s.price);
      freight = Number.isFinite(price) && price >= 0 && price < 10000 ? round(price) : 0;
      const days = Number(s.deliveryTime);
      shipping = { company: str(s.company, 80), service: str(s.service, 80), deliveryTime: Number.isFinite(days) && days > 0 ? days : null, price: freight, serviceId: str(s.id, 20) || undefined };
    }
  }

  const subtotal = round(items.reduce((sum, i) => sum + i.price * i.qty, 0));
  // Pix: os produtos saem pelo preço do Pix (só com a taxa do Pix); a diferença aparece como desconto.
  const productsTotal = paymentMethod === "pix" ? pixSubtotal : subtotal;
  const paymentDiscount = round(subtotal - productsTotal);

  // Cupom: conferido de novo aqui (pode ter expirado desde que foi aplicado no carrinho).
  const asaasPix = provider === "asaas" && paymentMethod === "pix";
  const requestedCode = normalizeCode(body?.couponCode);
  const firstVisit = isFirstVisitCode(requestedCode, promos.firstVisitCouponCode);
  const customerDocument = !pickup || usesAsaas || firstVisit ? cleanCpf(body?.customer?.document) : null;
  if (firstVisit && !isValidCpf(customerDocument)) return reply(409, { couponChanged: true, error: "Informe um CPF válido para usar o cupom." });
  if (usesAsaas && !isValidCpf(customerDocument)) return reply(400, { error: "Informe um CPF válido para continuar com o pagamento." });
  if (!pickup && !isValidCpf(customerDocument)) return reply(400, { error: "Informe um CPF válido para a etiqueta de envio." });
  if (body?.firstVisitCoupon === true && !firstVisit) {
    return reply(409, { couponChanged: true, error: "O código do cupom de primeira visita mudou. Remova o cupom no carrinho para continuar." });
  }
  let coupon: Awaited<ReturnType<typeof checkCoupon | typeof checkFirstVisitCoupon>> | null = null;
  let couponError: string | null = null;
  if (body?.couponCode) {
    coupon = firstVisit ? checkFirstVisitCoupon(requestedCode, promos) : await checkCoupon(requestedCode, subtotal);
    if ("error" in coupon) couponError = coupon.error;
  }
  // Pagando online, não cobra um valor diferente do que o cliente viu no carrinho.
  if ((online || firstVisit || body?.firstVisitCoupon === true) && couponError) return reply(409, { couponChanged: true, error: `Cupom não aplicado: ${couponError} Remova o cupom no carrinho para continuar.` });

  const shippingDiscount = pickup ? null : promos.shippingDiscount;
  let discount = 0;
  let qualifyingDiscount = 0;
  let couponCode: string | null = null;
  let releaseFirstVisit: (() => Promise<void>) | null = null;
  if (coupon && "coupon" in coupon) {
    const redeemed = usesAsaas || (firstVisit
      ? Boolean(releaseFirstVisit = await reserveFirstVisitCoupon(customerDocument))
      : "id" in coupon.coupon && typeof coupon.coupon.id === "number" && await redeemCoupon(coupon.coupon.id));
    if (redeemed) {
      // O mínimo do cupom já foi conferido com o preço cheio; o desconto vale sobre o que o cliente paga nos produtos.
      discount = couponDiscount({ ...coupon.coupon, minSubtotal: null }, productsTotal);
      qualifyingDiscount = couponDiscount(coupon.coupon, subtotal);
      couponCode = coupon.coupon.code;
    } else {
      couponError = firstVisit ? "Este cupom já foi usado com este CPF." : "Este cupom já atingiu o limite de usos.";
      if (online || firstVisit) return reply(409, { couponChanged: true, error: `Cupom não aplicado: ${couponError} Confira seus dados ou remova o cupom no carrinho.` });
    }
  }

  if (shippingDiscount && round(subtotal - qualifyingDiscount) >= shippingDiscount.minSubtotal) {
    freight = discountedFreight(freight, shippingDiscount.percent);
  }
  const total = round(productsTotal - discount + freight);
  if (usesAsaas && ((body.expectedTotal !== undefined && body.expectedTotal !== Math.round(total * 100)) ||
      (body.expectedFreight !== undefined && body.expectedFreight !== Math.round(freight * 100)))) {
    return reply(409, { shippingChanged: !pickup, error: "O preço ou o frete mudou. Atualize o carrinho e confira o novo total antes de pagar." });
  }
  if (usesAsaas && total < ASAAS_MINIMUM_PAYMENT) {
    return reply(400, { error: ASAAS_MINIMUM_ERROR });
  }

  const origin = cleanSource(body?.origin?.source, body?.origin?.campaign);
  let order;
  try {
    order = await createOrder({
      customerName, customerPhone, customerEmail, customerDocument,
      deliveryMode: pickup ? "pickup" : "delivery",
      address, shipping, items,
      subtotal, freight, discount, couponCode, paymentMethod, paymentDiscount, total,
      ...(usesAsaas && { paymentData: {
        provider: "asaas" as const, sandbox: asaasSandbox(), attempt, reservedUntil: new Date(Date.now() + 30 * 60_000).toISOString(),
        firstVisitKey: firstVisit ? firstVisitKey(customerDocument) ?? undefined : undefined,
        couponId: coupon && "coupon" in coupon && "id" in coupon.coupon && typeof coupon.coupon.id === "number" ? coupon.coupon.id : undefined
      } }),
      notes: str(body?.notes, 1000) || null,
      source: origin?.source ?? null,
      campaign: origin?.campaign || null
    });
  } catch (error) {
    if (error instanceof CheckoutConflict) return reply(409, { error: error.message, [error.field]: true });
    console.error("Falha ao gravar pedido:", error);
    if (releaseFirstVisit) await releaseFirstVisit().catch(() => {});
    else if (!usesAsaas && couponCode) await releaseCoupon(couponCode).catch(() => {});
    return reply(500, { error: "Não foi possível registrar o pedido." });
  }

  const finish = (data: object) => {
    if (customerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      after(async () => {
        if (await sendBuyerOrderLinks(customerEmail, [order], online ? "pending" : "whatsapp") === false) await schedulePaymentCheck(order.id, "receipt");
      });
    }
    return reply(200, data);
  };
  const result = { code: order.code, token: order.publicToken, subtotal, discount, couponCode, couponError, paymentDiscount, freight, total };
  if (!online) {
    await markCartRecovered(customerPhone, order.code).catch(() => {});
    // Pedido pelo WhatsApp: avisa a loja por e-mail (Pix/cartão avisam quando o pagamento é aprovado).
    const saved = await adminGetOrder(order.id).catch(() => null);
    if (saved) await Promise.all([notifySale(saved, "whatsapp"), notifyOrderPush(saved, "new")]);
    return finish(result);
  }

  // Cria a sessão de pagamento. Se falhar, o pedido é desfeito.
  const payer = { email: customerEmail!, name: customerName };
  const description = `Pedido nº ${order.code} - ${store.name}`;
  try {
    if (usesAsaas) await schedulePaymentCheck(order.id).catch(() => console.error("Falha na fila de conciliação", order.id));
    if (asaasPix && customerDocument) {
      const { id, ...pix } = await createAsaasPix({ code: order.code, total, payer: { ...payer, document: customerDocument } });
      pix.pixExpiresAt = new Date(Math.min(Date.parse(pix.pixExpiresAt ?? "") || Infinity, Date.now() + 30 * 60_000)).toISOString();
      try {
        await setOrderPayment(order.id, {
          paymentId: id, paymentStatus: "aguardando", paymentData: { ...pix, provider: "asaas", asaasPix: true }
        });
      } catch (error) {
        await deleteAsaasPix(id).catch(() => {});
        throw error;
      }
      await pushNewOrder(order.id).catch(error => console.error("Falha ao notificar novo pedido:", error));
      return finish({ ...result, pix });
    }
    if (provider === "asaas") {
      const checkout = await createAsaasCheckout({
        method: paymentMethod, code: order.code, total, siteUrl: store.siteUrl, token: order.publicToken,
        customer: { ...payer, phone: customerPhone, document: customerDocument, address }
      });
      await setOrderPayment(order.id, {
        paymentId: checkout.id,
        paymentStatus: "aguardando",
        paymentData: { provider: "asaas", checkoutUrl: checkout.url }
      });
      await pushNewOrder(order.id).catch(error => console.error("Falha ao notificar novo pedido:", error));
      return finish({ ...result, checkoutUrl: checkout.url });
    }
    if (paymentMethod === "pix") {
      const pix = await createPixPayment({ code: order.code, total, payer, description });
      const paymentData = { pixCode: pix.pixCode, pixQrBase64: pix.pixQrBase64, pixExpiresAt: pix.pixExpiresAt };
      await setOrderPayment(order.id, { paymentId: pix.paymentId, paymentStatus: pix.status, paymentData });
      await pushNewOrder(order.id);
      return finish({ ...result, pix: paymentData });
    }
    const card = await createCardCheckout({ code: order.code, token: order.publicToken, total, payer, description, installments: store.commerce.maxInstallments ?? store.commerce.installments });
    await setOrderPayment(order.id, { paymentId: null, paymentStatus: "aguardando", paymentData: { checkoutUrl: card.checkoutUrl } });
    await pushNewOrder(order.id);
    return finish({ ...result, checkoutUrl: card.checkoutUrl });
  } catch (error) {
    console.error("Falha ao criar pagamento em", provider, error);
    const reason = error instanceof Error ? error.message : String(error);
    if (provider === "mercado-pago") await saveLastError(`${paymentMethod === "pix" ? "Pix" : "Cartão"}: ${reason}`);
    const discarded = await discardOrder(order.id).catch(() => false);
    if (discarded && releaseFirstVisit) await releaseFirstVisit().catch(() => {});
    if (!usesAsaas && discarded && !firstVisit && couponCode) await releaseCoupon(couponCode).catch(() => {});
    return reply(502, { error: "Não foi possível iniciar o pagamento agora. Tente de novo ou finalize pelo WhatsApp." });
  }
}
