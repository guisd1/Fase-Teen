"use client";

import { useEffect, useState } from "react";
import type { Product } from "@/db/products";
import type { ShippingOption } from "@/lib/shipping";
import { cleanCep, formatCep, money } from "@/lib/format";
import { discountedFreight } from "@/lib/promotions";
import { useShop } from "./ShopShell";
import { Icon } from "./Icons";

/** Frete e prazo de 1 peça na página do produto (não mexe no frete escolhido no carrinho). */
export default function ProductShipping({ product }: { product: Product }) {
  const { cart, promotions } = useShop();
  const [input, setCep] = useState("");
  const [requested, setRequested] = useState<{ cep: string } | null>(null);
  const [touched, setTouched] = useState(false);
  const [options, setOptions] = useState<ShippingOption[] | null>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  const savedCep = cleanCep(cart.cep);
  const cep = touched ? input : savedCep;
  const quoteCep = requested?.cep ?? (touched ? "" : savedCep);

  const promo = promotions.shippingDiscount;
  const percent = promo && product.price >= promo.minSubtotal ? promo.percent : 0;

  const calculate = () => {
    if (cep.length !== 8) {
      setStatus("Digite um CEP válido com 8 números.");
      return;
    }
    setTouched(true);
    setCep(cep);
    setRequested({ cep });
  };

  useEffect(() => {
    if (quoteCep.length !== 8) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    async function quote() {
      setLoading(true);
      setStatus("");
      setOptions(null);
      try {
        const r = await fetch("/api/frete", {
          method: "POST", signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ postalCode: quoteCep, items: [{ id: product.id, quantity: 1 }] })
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || "Não foi possível calcular o frete.");
        const list: ShippingOption[] = Array.isArray(data.options) ? data.options : [];
        if (controller.signal.aborted) return;
        setOptions(list);
        if (!list.length) setStatus("Nenhuma opção de envio para este CEP. Você pode retirar na loja ou falar com a gente no WhatsApp.");
      } catch (e) {
        if (controller.signal.aborted) return;
        setStatus(e instanceof Error ? e.message : "Erro ao calcular o frete.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void quote();
    return () => controller.abort();
  }, [quoteCep, product.id, requested]);

  return (
    <div className="pdp-shipping">
      <strong><Icon name="truck" /> Frete e prazo</strong>
      <form className="cep-row" onSubmit={e => { e.preventDefault(); calculate(); }}>
        <input
          type="text"
          inputMode="numeric"
          maxLength={9}
          placeholder="Digite seu CEP"
          autoComplete="postal-code"
          aria-label="CEP"
          value={formatCep(cep)}
          onChange={e => { setTouched(true); setCep(cleanCep(e.target.value)); setRequested(null); setOptions(null); setStatus(""); }}
        />
        <button className="btn btn-light small-btn" type="submit" disabled={loading}>{loading ? "Calculando..." : "Calcular"}</button>
      </form>
      {status && <p className="shipping-status">{status}</p>}
      {options && options.length > 0 && (
        <ul className="pdp-shipping-options">
          {options.map(o => (
            <li key={o.id}>
              <span>
                <strong>{o.company}{o.service ? ` • ${o.service}` : ""}</strong>
                <small>{o.deliveryTime ? `Chega em até ${o.deliveryTime} dias úteis após a postagem` : "Prazo não informado"}</small>
              </span>
              <b>{money(discountedFreight(o.price, percent))}</b>
            </li>
          ))}
        </ul>
      )}
      {options && options.length > 0 && <p className="mini-note">Valor para 1 peça. No carrinho, o frete é calculado com todos os itens.</p>}
    </div>
  );
}
