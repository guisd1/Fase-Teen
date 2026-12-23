"use client";

import { isPreorder } from "@/lib/preorder";
import { orderGift } from "@/lib/gift";
import { variantStock } from "@/lib/stock-check";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Product } from "@/db/products";
import { cleanCep, formatCep } from "@/lib/format";
import type { ShippingOption } from "@/lib/shipping";
import { couponDiscount, normalizeCode, type CouponRule } from "@/lib/coupon";
import { discountedFreight, type Promotions } from "@/lib/promotions";

export interface CartItem {
  id: number;
  size: string;
  color: string;
  qty: number;
}

export interface Address {
  cep: string;
  address: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export type DeliveryMode = "delivery" | "pickup";

interface SavedCheckout {
  deliveryMode?: DeliveryMode;
  cep?: string;
  address?: Address | null;
  coupon?: CouponRule | null;
  /** Frete cotado e escolhido (vale por 2 horas; some se o carrinho mudar). */
  shipping?: { cep: string; options: ShippingOption[]; selectedId: string | null; at: number; giftId?: number | null } | null;
}

const SHIPPING_TTL = 2 * 60 * 60 * 1000;

function readJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

const sameLine = (a: CartItem, id: number, size: string, color: string) =>
  a.id === id && a.size === size && a.color === color;

export function useCart(storeId: string, products: Product[], shippingDiscount: Promotions["shippingDiscount"], gifts: Promotions["gifts"]) {
  const cartKey = `${storeId}:cart`;
  const checkoutKey = `${storeId}:checkout`;

  const [hydrated, setHydrated] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [deliveryMode, setDeliveryModeState] = useState<DeliveryMode>("delivery");
  const [cep, setCepState] = useState("");
  const [address, setAddress] = useState<Address | null>(null);
  const [shippingOptions, setShippingOptions] = useState<ShippingOption[]>([]);
  const [selectedShipping, setSelectedShipping] = useState<ShippingOption | null>(null);
  const [shippingStatus, setShippingStatus] = useState("");
  const [calculating, setCalculating] = useState<"" | "validating" | "calculating">("");
  const [coupon, setCoupon] = useState<CouponRule | null>(null);
  const [couponStatus, setCouponStatus] = useState("");

  // O carrinho fica salvo no navegador, separado por loja.
  useEffect(() => {
    const saved = readJson<SavedCheckout>(checkoutKey, {});
    setCart(readJson<CartItem[]>(cartKey, []));
    setDeliveryModeState(saved.deliveryMode === "pickup" ? "pickup" : "delivery");
    setCepState(saved.cep || "");
    setAddress(saved.address || null);
    setCoupon(saved.coupon || null);
    const sh = saved.shipping;
    if (sh && sh.cep === (saved.cep || "") && Date.now() - sh.at < SHIPPING_TTL && Array.isArray(sh.options)) {
      quotedCep.current = sh.cep;
      quotedGift.current = sh.giftId ?? null;
      setShippingOptions(sh.options);
      setSelectedShipping(sh.options.find(o => o.id === sh.selectedId) ?? null);
    }
    setHydrated(true);
  }, [cartKey, checkoutKey]);

  useEffect(() => {
    if (hydrated) localStorage.setItem(cartKey, JSON.stringify(cart));
  }, [hydrated, cartKey, cart]);

  useEffect(() => {
    if (!hydrated) return;
    const shipping = shippingOptions.length && quotedCep.current
      ? { cep: quotedCep.current, options: shippingOptions, selectedId: selectedShipping?.id ?? null, at: Date.now(), giftId: quotedGift.current }
      : null;
    localStorage.setItem(checkoutKey, JSON.stringify({ deliveryMode, cep, address, coupon, shipping }));
  }, [hydrated, checkoutKey, deliveryMode, cep, address, coupon, shippingOptions, selectedShipping]);

  useEffect(() => {
    if (!hydrated) return;
    if (deliveryMode === "pickup") setShippingStatus("Frete R$ 0,00 para retirada na loja.");
    else setShippingStatus(address ? `CEP confirmado: ${formatCep(address.cep)}.` : "");
    // Só reage à troca de modo; as buscas de CEP e frete atualizam a mensagem por conta própria.
  }, [hydrated, deliveryMode]); // eslint-disable-line react-hooks/exhaustive-deps

  /** CEP usado na última cotação de frete. */
  const quotedCep = useRef("");
  const quotedGift = useRef<number | null>(null);

  const resetShipping = () => {
    quotedCep.current = "";
    quotedGift.current = null;
    setShippingOptions([]);
    setSelectedShipping(null);
  };

  const items = useMemo(
    () => cart
      .map(i => ({ ...i, product: products.find(p => p.id === i.id) }))
      .filter((x): x is CartItem & { product: Product } => Boolean(x.product)),
    [cart, products]
  );
  // Conta só o que aparece no carrinho (produto que saiu da loja não entra no número).
  const count = items.reduce((s, x) => s + x.qty, 0);

  // Produto apagado ou escondido no painel sai do carrinho salvo no navegador.
  useEffect(() => {
    if (!hydrated || !products.length) return;
    if (cart.every(i => products.some(p => p.id === i.id))) return;
    setCart(current => current.filter(i => products.some(p => p.id === i.id)));
    resetShipping();
  }, [hydrated, cart, products]);
  const subtotal = Math.round(items.reduce((s, x) => s + x.product.price * x.qty, 0) * 100) / 100;
  const discount = coupon ? couponDiscount(coupon, subtotal) : 0;
  const qualifyingSubtotal = Math.round((subtotal - discount) * 100) / 100;
  const missingForShippingDiscount = shippingDiscount ? Math.max(0, shippingDiscount.minSubtotal - qualifyingSubtotal) : 0;
  const shippingDiscountPercent = deliveryMode === "delivery" && missingForShippingDiscount === 0 ? shippingDiscount?.percent ?? 0 : 0;
  const freight = deliveryMode === "pickup" ? 0 : selectedShipping
    ? discountedFreight(selectedShipping.price, shippingDiscountPercent) : null;
  const total = subtotal - discount + (freight ?? 0);
  // Total pagando no Pix: produtos pelo preço do Pix; o cupom vale sobre esse valor (como no servidor).
  const pixSubtotal = Math.round(items.reduce((s, x) => s + x.product.pixPrice * x.qty, 0) * 100) / 100;
  const gift = orderGift(gifts, pixSubtotal, products, items.map(i => ({ ...i, productId: i.id })));
  const giftId = gift?.productId ?? null;
  useEffect(() => {
    if (hydrated && quotedCep.current && quotedGift.current !== giftId) resetShipping();
  }, [hydrated, giftId, shippingOptions]);
  const pixDiscount = coupon && discount > 0 ? couponDiscount({ ...coupon, minSubtotal: null }, pixSubtotal) : 0;
  // Frete no Pix: leva só a taxa do Pix embutida (menor que a do cartão).
  const pixFreight = deliveryMode === "delivery" && selectedShipping
    ? discountedFreight(selectedShipping.pixPrice ?? selectedShipping.price, shippingDiscountPercent) : freight;
  const pixTotal = Math.round((pixSubtotal - pixDiscount + (pixFreight ?? 0)) * 100) / 100;

  /** Estoque do tamanho escolhido; produtos sem tamanhos cadastrados não têm limite. */
  const stockFor = (line: CartItem, lines = cart) => {
    const product = products.find(p => p.id === line.id);
    if (!product) return 0;
    const stock = variantStock(product, line.size, line.color);
    const size = product.sizes.find(s => s.size === line.size);
    if (stock === 0 || !size || size.stockByColor) return stock;
    const acrossColors = lines.reduce((total, item) =>
      item.id === line.id && item.size === line.size && item.color !== line.color ? total + item.qty : total, 0);
    return Math.max(0, stock - acrossColors);
  };

  const addToCart = (item: CartItem) => {
    setCart(current => {
      const found = current.find(x => sameLine(x, item.id, item.size, item.color));
      const limit = stockFor(item, current);
      if (limit <= 0) return current;
      return found
        ? current.map(x => (x === found ? { ...x, qty: Math.min(limit, x.qty + item.qty) } : x))
        : [...current, { ...item, qty: Math.min(limit, item.qty) }];
    });
    resetShipping();
  };

  const canIncrease = (line: CartItem) => line.qty < stockFor(line);

  const changeQty = (line: CartItem, delta: number) => {
    setCart(current => current
      .map(x => {
        if (!sameLine(x, line.id, line.size, line.color)) return x;
        if (delta > 0 && x.qty >= stockFor(x, current)) return x;
        return { ...x, qty: x.qty + delta };
      })
      .filter(x => x.qty > 0));
    resetShipping();
  };

  const removeItem = (line: CartItem) => {
    setCart(current => current.filter(x => !sameLine(x, line.id, line.size, line.color)));
    resetShipping();
  };

  const setDeliveryMode = (mode: DeliveryMode) => {
    setDeliveryModeState(mode);
    if (mode === "pickup") resetShipping();
  };

  const setCep = (value: string) => {
    setCepState(cleanCep(value));
    setAddress(null);
    resetShipping();
  };

  const lookupCep = useCallback(async (value: string, { showStatus = true } = {}): Promise<Address> => {
    const clean = cleanCep(value);
    if (clean.length !== 8) throw new Error("Digite um CEP válido com 8 números.");
    const response = await fetch(`https://viacep.com.br/ws/${clean}/json/`, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error("Não foi possível consultar o CEP agora. Tente novamente.");
    const data = await response.json();
    if (data.erro) throw new Error("CEP não encontrado. Confira o CEP informado.");
    const found: Address = {
      cep: clean,
      address: String(data.logradouro || "").trim(),
      complement: String(data.complemento || "").trim(),
      district: String(data.bairro || "").trim(),
      city: String(data.localidade || "").trim(),
      state: String(data.uf || "").trim().toUpperCase()
    };
    setCepState(clean);
    setAddress(found);
    // Consultar de novo o mesmo CEP (ex.: ao sair do campo no checkout) não pode apagar o frete já escolhido.
    if (clean !== quotedCep.current) {
      setShippingOptions([]);
      setSelectedShipping(null);
    }
    if (showStatus) setShippingStatus(`CEP encontrado: ${found.city}/${found.state}. Agora calcule o frete.`);
    return found;
  }, []);

  const clearAddress = () => setAddress(null);

  /** Esvazia o carrinho depois de um pedido pago. */
  const clearCart = () => {
    try { sessionStorage.removeItem("checkout-attempt"); } catch { /* Sem armazenamento */ }
    setCart([]);
    setCoupon(null);
    resetShipping();
  };

  const applyCoupon = async (code: string) => {
    const clean = normalizeCode(code);
    if (!clean) return false;
    setCouponStatus("Conferindo o cupom...");
    try {
      const r = await fetch("/api/cupom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: clean, subtotal })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Cupom inválido.");
      setCoupon({ code: data.code, type: data.type, value: Number(data.value), minSubtotal: data.minSubtotal === null ? null : Number(data.minSubtotal), firstVisit: data.firstVisit === true ? true : undefined });
      setCouponStatus("");
      return true;
    } catch (e) {
      setCouponStatus(e instanceof Error ? e.message : "Cupom inválido.");
      return false;
    }
  };

  const removeCoupon = () => {
    setCoupon(null);
    setCouponStatus("");
  };

  const calculateFreight = async () => {
    if (!cart.length) return;
    if (cep.length !== 8) {
      setShippingStatus("Digite um CEP válido com 8 números.");
      return;
    }
    setCalculating("validating");
    setShippingStatus("Validando o CEP...");
    resetShipping();
    try {
      await lookupCep(cep);
      setCalculating("calculating");
      setShippingStatus("Consultando as opções de envio...");
      const r = await fetch("/api/frete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postalCode: cep, items: [...items.map(i => ({ id: i.id, quantity: i.qty })), ...(gift ? [{ id: gift.productId, quantity: 1 }] : [])] })
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Não foi possível calcular o frete.");
      const options: ShippingOption[] = Array.isArray(data.options) ? data.options : [];
      setShippingOptions(options);
      quotedCep.current = cep;
      quotedGift.current = giftId;
      const reasons: string[] = Array.isArray(data.unavailable) ? data.unavailable : [];
      setShippingStatus(options.length
        ? "Escolha uma opção de envio:"
        : `Nenhuma opção de envio para este CEP.${reasons.length ? ` Motivo: ${reasons.slice(0, 2).join(" • ")}` : ""} Você pode escolher retirada na loja ou falar com a gente no WhatsApp.`);
    } catch (e) {
      setShippingStatus(e instanceof Error ? e.message : "Erro ao calcular o frete.");
    } finally {
      setCalculating("");
    }
  };

  return {
    items, gift, hasPreorder: items.some(i => isPreorder(i.product, i.size)), count, subtotal, freight, discount, total, pixSubtotal, pixDiscount, pixFreight, pixTotal, shippingDiscount, shippingDiscountPercent, missingForShippingDiscount, qualifyingSubtotal,
    coupon, couponStatus, applyCoupon, removeCoupon, clearCart,
    addToCart, changeQty, canIncrease, removeItem,
    deliveryMode, setDeliveryMode,
    cep, setCep, address, lookupCep, clearAddress,
    shippingOptions, selectedShipping, setSelectedShipping,
    shippingStatus, setShippingStatus, calculating, calculateFreight
  };
}

export type Cart = ReturnType<typeof useCart>;
