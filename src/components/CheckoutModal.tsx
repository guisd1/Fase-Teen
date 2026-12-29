"use client";

import { asaasPhone, isAsaasFullName, ASAAS_MINIMUM_ERROR, ASAAS_MINIMUM_PAYMENT, ASAAS_NAME_ERROR, ASAAS_PHONE_ERROR } from "@/lib/asaas-validation";
import { asaasCardInstallments } from "@/lib/asaas-installments";
import { useEffect, useState, type FormEvent } from "react";
import type { StoreConfig } from "@/stores/types";
import { cleanCep, formatCep, money, withRef } from "@/lib/format";
import { hasWhatsapp, whatsappUrl } from "@/lib/whatsapp";
import type { Address, Cart } from "./useCart";
import { isPreorder, PREORDER_DAYS } from "@/lib/preorder";
import { MetaPurchase } from "./MetaPixel";
import PixPayment, { useOrderStatus, type PixData } from "./PixPayment";
import { FIRST_VISIT_CODE } from "@/lib/coupon";
import { orderSource } from "@/lib/traffic-source";
import { cleanCpf, formatCpf, isValidCpf } from "@/lib/cpf";

interface FormData {
  name: string;
  phone: string;
  email: string;
  cpf: string;
  cep: string;
  address: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
  notes: string;
}

function initialForm(cart: Cart): FormData {
  const a = cart.deliveryMode === "delivery" ? cart.address : null;
  return {
    name: "", phone: "", email: "", cpf: "",
    cep: cart.cep ? formatCep(cart.cep) : "",
    address: a?.address || "", number: "", complement: a?.complement || "",
    district: a?.district || "", city: a?.city || "", state: a?.state || "",
    notes: ""
  };
}

/** Pedido gravado no painel, com o desconto confirmado pelo servidor. */
interface Registered {
  token?: string;
  freight: number;
  /** Número do pedido que o cliente vê. */
  code: string;
  discount: number;
  couponCode: string | null;
  couponError: string | null;
}

const orderBody = (cart: Cart, data: FormData, paymentMethod: PaymentChoice) => JSON.stringify({
  paymentMethod,
  expectedTotal: Math.round((paymentMethod === "pix" ? cart.pixTotal : cart.total) * 100),
  expectedFreight: Math.round(((paymentMethod === "pix" ? cart.pixFreight : cart.freight) ?? 0) * 100),
  customer: { name: data.name, phone: data.phone, email: data.email, document: cleanCpf(data.cpf) || undefined },
  items: cart.items.map(x => ({ id: x.id, size: x.size, color: x.color, qty: x.qty, preorder: isPreorder(x.product, x.size) })),
  giftProductId: cart.gift?.productId ?? null,
  deliveryMode: cart.deliveryMode,
  address: { ...data, cep: cleanCep(data.cep) },
  shipping: cart.selectedShipping,
  couponCode: cart.discount > 0 ? cart.coupon?.code : undefined,
  firstVisitCoupon: cart.discount > 0 && cart.coupon?.firstVisit,
  notes: data.notes,
  // De onde a cliente veio (anúncio, Instagram...), para o relatório do painel.
  origin: orderSource()
});

type PaymentChoice = "pix" | "card" | "whatsapp";

/** Pedido criado para pagamento online. */
interface OnlineOrder {
  code: string;
  token: string;
  total: number;
  pix?: PixData;
  checkoutUrl?: string;
}

/** Cria o pedido e a cobrança (Pix ou cartão). Em caso de erro, devolve a mensagem. */
async function startOnlinePayment(cart: Cart, data: FormData, method: "pix" | "card"): Promise<OnlineOrder | { error: string; shippingChanged?: boolean }> {
  try {
    let attempt = crypto.randomUUID() as string;
    try {
      attempt = sessionStorage.getItem("checkout-attempt") || attempt;
      sessionStorage.setItem("checkout-attempt", attempt);
    } catch { /* Navegação sem armazenamento */ }
    const r = await fetch("/api/pedidos", {
      method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": attempt },
      body: orderBody(cart, data, method)
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok || typeof json.token !== "string") return { error: json.error || "Não foi possível iniciar o pagamento.", shippingChanged: json.shippingChanged };
    return { code: json.code, token: json.token, total: Number(json.total), pix: json.pix, checkoutUrl: json.checkoutUrl };
  } catch {
    return { error: "Sem conexão. Confira a internet e tente de novo." };
  }
}

/** Registra o pedido no painel. Devolve null se não deu para gravar. */
async function registerOrder(cart: Cart, data: FormData): Promise<Registered | { orderError: string } | null> {
  try {
    const r = await fetch("/api/pedidos", { method: "POST", headers: { "Content-Type": "application/json" }, body: orderBody(cart, data, "whatsapp") });
    const json = await r.json().catch(() => ({}));
    // Tamanho esgotou desde que a página abriu: não manda o pedido.
    if (r.status === 409 && (json.stockChanged || json.couponChanged)) return { orderError: String(json.error) };
    if (!r.ok || typeof json.code !== "string") return null;
    return { code: json.code, token: typeof json.token === "string" ? json.token : undefined, freight: Number(json.freight) || 0, discount: Number(json.discount) || 0, couponCode: json.couponCode ?? null, couponError: json.couponError ?? null };
  } catch {
    return null;
  }
}

function orderMessage(store: StoreConfig, cart: Cart, data: FormData, order: Registered | null) {
  const s = cart.selectedShipping;
  const freight = order?.freight ?? cart.freight ?? 0;
  const delivery = cart.deliveryMode === "pickup" || !s
    ? "Retirada na loja física — frete R$ 0,00"
    : `${s.company}${s.service ? ` • ${s.service}` : ""} — ${money(freight)}${s.deliveryTime ? ` — prazo estimado: ${s.deliveryTime} dias úteis após a postagem` : ""}`;
  const addressLines = cart.deliveryMode === "pickup" ? [] : [
    `*Endereço:* ${data.address}, ${data.number}`,
    `*Complemento:* ${data.complement || "Não informado"}`,
    `*Bairro:* ${data.district}`,
    `*Cidade:* ${data.city}`,
    `*Estado:* ${data.state.toUpperCase()}`,
    `*CEP:* ${formatCep(data.cep)}`
  ];
  // Com o pedido gravado, vale o desconto conferido pelo servidor; sem ele, o do carrinho.
  const discount = order ? order.discount : cart.discount;
  const couponCode = order ? order.couponCode : cart.coupon?.code;
  const total = cart.subtotal - discount + freight;
  return [
    `Olá! Quero fazer um pedido na *${store.name}*.`,
    ...(order ? [`*Pedido nº ${order.code}*`] : []), "",
    "*Produtos:*", ...cart.items.map(x => `• ${withRef(x.product.name, x.product.reference)} | Tam. ${x.size} | Cor: ${x.color} | Qtd: ${x.qty} | ${money(x.product.price * x.qty)}${isPreorder(x.product, x.size) ? " | Pré-venda" : ""}`), "",
    ...(cart.gift ? [`*Brinde:* ${withRef(cart.gift.product.name, cart.gift.product.reference)} • 1 un.`] : []),
    `*Subtotal:* ${money(cart.subtotal)}`,
    ...(discount > 0 ? [`*Cupom ${couponCode}:* − ${money(discount)}`] : []),
    `*Entrega:* ${delivery}`,
    ...(cart.hasPreorder ? [`*Pré-venda:* postagem ou retirada em até ${PREORDER_DAYS} dias úteis após a confirmação do pagamento.`] : []),
    `*TOTAL:* ${money(total)}`, "",
    `*Nome:* ${data.name}`, `*WhatsApp:* ${data.phone}`, `*E-mail:* ${data.email}`,
    ...addressLines,
    `*Observações:* ${data.notes || "Não informado"}`, "", "Aguardo confirmação de estoque, pagamento e envio."
  ].join("\n");
}


export default function CheckoutModal({ store, cart, onlinePayments, onClose, onBackToCart }: {
  store: StoreConfig;
  cart: Cart;
  /** Pagamento online configurado. */
  onlinePayments: boolean;
  onClose: () => void;
  onBackToCart: () => void;
}) {
  const [form, setForm] = useState<FormData>(() => initialForm(cart));
  const [addressNote, setAddressNote] = useState("");

  // Carrinho abandonado: com nome e WhatsApp preenchidos, guarda o carrinho para a loja
  // poder chamar a cliente se ela não finalizar (some da lista quando o pedido sai).
  const contactKey = form.name.trim() && form.phone.replace(/\D/g, "").length >= 10
    ? JSON.stringify([form.name.trim(), form.phone, form.email, cart.items.map(x => [x.id, x.size, x.color, x.qty])])
    : "";
  useEffect(() => {
    if (!contactKey) return;
    const timer = setTimeout(() => {
      fetch("/api/carrinho", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.name, phone: form.phone, email: form.email, items: cart.items.map(x => ({ id: x.id, size: x.size, color: x.color, qty: x.qty })) }),
        keepalive: true
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [contactKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [note, setNote] = useState("");
  /** Frete faltando ou desatualizado: mostra o botão para voltar ao carrinho (sem fechar sozinho). */
  const [needsShipping, setNeedsShipping] = useState(false);
  const [sending, setSending] = useState(false);
  const [method, setMethod] = useState<PaymentChoice>(onlinePayments ? "pix" : "whatsapp");
  const [onlineOrder, setOnlineOrder] = useState<OnlineOrder | null>(null);
  const pixStatus = useOrderStatus(onlineOrder?.token ?? "", Boolean(onlineOrder), () => cart.clearCart());
  // Economia no Pix em relação ao cartão (o Pix tem taxa menor).
  const cardInstallments = store.commerce.asaasCardMinimumPerInstallment ? asaasCardInstallments(cart.total) : store.commerce.installments;
  const pixSaving = Math.round((cart.total - cart.pixTotal) * 100) / 100;
  const [registered, setRegistered] = useState<{ key: string; order: Registered | null; url: string } | null>(null);
  const delivery = cart.deliveryMode === "delivery";
  const usesAsaas = Boolean(store.commerce.asaasPixInline && method !== "whatsapp");
  const firstVisit = cart.coupon?.firstVisit || cart.coupon?.code === FIRST_VISIT_CODE;
  const requiresCpf = delivery || usesAsaas || firstVisit;
  // Mudar qualquer dado depois de registrar pede um novo registro (e uma nova mensagem).
  const orderKey = JSON.stringify([form, cart.items.map(x => [x.id, x.size, x.color, x.qty]), cart.deliveryMode, cart.selectedShipping?.id, cart.coupon?.code, cart.gift?.productId, cart.hasPreorder]);
  const ready = registered?.key === orderKey ? registered : null;

  const set = (field: keyof FormData) => (e: { target: { value: string } }) =>
    setForm(f => ({ ...f, [field]: e.target.value }));

  const fillAddress = (a: Address | null) => setForm(f => ({
    ...f,
    address: a?.address || "",
    district: a?.district || "",
    city: a?.city || "",
    state: a?.state || "",
    complement: f.complement || a?.complement || ""
  }));

  const handleCepLookup = async () => {
    setForm(f => ({ ...f, cep: formatCep(f.cep) }));
    setAddressNote("Consultando CEP...");
    try {
      const found = await cart.lookupCep(form.cep, { showStatus: false });
      fillAddress(found);
      setAddressNote(`Endereço encontrado: ${found.city}/${found.state}. Confira e complete número/complemento.`);
    } catch (e) {
      cart.clearAddress();
      fillAddress(null);
      setAddressNote(e instanceof Error ? e.message : "Não foi possível consultar o CEP.");
    }
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const checkoutForm = e.currentTarget;
    if (usesAsaas && !isAsaasFullName(form.name)) {
      setNote(ASAAS_NAME_ERROR);
      const name = checkoutForm.elements.namedItem("name");
      if (name instanceof HTMLInputElement) name.focus();
      return;
    }
    if (usesAsaas && !asaasPhone(form.phone)) {
      setNote(ASAAS_PHONE_ERROR);
      const phone = checkoutForm.elements.namedItem("phone");
      if (phone instanceof HTMLInputElement) phone.focus();
      return;
    }
    if (delivery) {
      if (!cart.selectedShipping) {
        cart.setShippingStatus("Calcule e escolha o frete para este CEP antes de enviar o pedido.");
        setNeedsShipping(true);
        setNote("Falta escolher o frete para este CEP. Volte ao carrinho, calcule o frete e escolha a opção de envio.");
        return;
      }
      if (!cart.address || cleanCep(form.cep) !== cart.address.cep) {
        setNote("Consulte o CEP antes de finalizar o pedido.");
        return;
      }
    }
    if (!form.name || !form.phone || !form.email) {
      setNote("Preencha nome, WhatsApp e e-mail.");
      return;
    }
    if (requiresCpf && !isValidCpf(form.cpf)) {
      setNote(firstVisit ? "Informe um CPF válido para usar o cupom." : delivery ? "Confira o CPF: ele é necessário para a etiqueta de envio." : "Informe um CPF válido para continuar com o pagamento.");
      return;
    }
    if (sending) return;
    if (cart.items.length > 50 || cart.items.some(item => item.qty > 50)) {
      setNote("Divida a compra em pedidos com até 50 modelos e até 50 unidades por variação.");
      return;
    }

    if (method !== "whatsapp") {
      if (usesAsaas && (method === "pix" ? cart.pixTotal : cart.total) < ASAAS_MINIMUM_PAYMENT) {
        setNote(ASAAS_MINIMUM_ERROR);
        return;
      }
      setSending(true);
      setNote(method === "pix" ? "Gerando o Pix..." : "Abrindo o pagamento seguro...");
      const result = await startOnlinePayment(cart, form, method);
      if ("error" in result) {
        setSending(false);
        setNote(result.error);
        if (result.shippingChanged) {
          cart.setShippingStatus(result.error);
          setNeedsShipping(true);
        }
        return;
      }
      setSending(false);
      setNote("");
      setOnlineOrder(result);
      return;
    }

    if (!hasWhatsapp(store)) {
      setNote(`Configure o WhatsApp em src/stores/${store.id}.ts antes de usar esta etapa.`);
      return;
    }
    /*
      Abrir o WhatsApp sozinho depois de gravar o pedido é bloqueado como pop-up
      em vários navegadores. Por isso o clique só grava, e o botão vira um link
      comum para o WhatsApp, que abre em qualquer navegador.
      Se não der para registrar, o link sai mesmo assim (sem o número do pedido).
    */
    setSending(true);
    setNote("Registrando o pedido...");
    const registered = await registerOrder(cart, form);
    if (registered && "orderError" in registered) {
      setSending(false);
      setNote(registered.orderError);
      return;
    }
    if (!registered && cart.gift) {
      setSending(false);
      setNote("Não foi possível confirmar o brinde agora. Tente novamente.");
      return;
    }
    if (!registered && firstVisit) {
      setSending(false);
      setNote("Não foi possível confirmar o cupom agora. Tente novamente ou remova o cupom no carrinho.");
      return;
    }
    const order = registered;
    setRegistered({ key: orderKey, order, url: whatsappUrl(store, orderMessage(store, cart, form, order)) });
    setSending(false);
    setNote(order?.couponError ? `Cupom não aplicado: ${order.couponError}` : "");
  };

  return (
    <div className="checkout-modal" role="dialog" aria-modal="true" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="checkout-card">
        <button className="modal-close" type="button" onClick={onClose}>×</button>
        {onlineOrder ? (
          <>
            <p className="eyebrow">PEDIDO Nº {onlineOrder.code}</p>
            {pixStatus?.paid ? (
              <div className="pix-paid">
                {store.id === "fase-teen" && <MetaPurchase code={onlineOrder.code} total={onlineOrder.total} />}
                <h2>Pagamento aprovado!</h2>
                <p>Obrigado! Seu pedido já está em preparação. A gente te avisa pelo WhatsApp a cada etapa.</p>
                <a className="btn btn-dark full" href={`/pedido/${onlineOrder.token}`}>Acompanhar pedido</a>
              </div>
            ) : onlineOrder.checkoutUrl ? (
              <>
                <h2>Aguardando pagamento</h2>
                <a className="btn btn-dark full" href={onlineOrder.checkoutUrl}>Continuar para o pagamento</a>
                <p className="pix-later"><a href={`/pedido/${onlineOrder.token}`}>Acompanhar pedido</a></p>
              </>
            ) : (
              <>
                <h2>Aguardando pagamento</h2>
                {onlineOrder.pix && <PixPayment pix={onlineOrder.pix} total={onlineOrder.total} />}
                <p className="pix-later">
                  Veja o status do pagamento a qualquer momento.{" "}
                  <a href={`/pedido/${onlineOrder.token}`}>Acompanhar pedido</a>.
                </p>
              </>
            )}
          </>
        ) : (
        <>
        <p className="eyebrow">FINALIZAR PEDIDO</p>
        <h2>Quase lá</h2>
        <p className="checkout-intro">{store.texts.checkout.intro}</p>
        {cart.hasPreorder && <p className="preorder-notice">Pedido com pré-venda. {delivery ? "Postagem" : "Retirada"} em até {PREORDER_DAYS} dias úteis após a confirmação do pagamento.</p>}
        <form onSubmit={submit}>
          <div className="checkout-section-title">Dados do cliente</div>
          <div className="form-grid">
            <label>Nome completo
              <input name="name" required autoComplete="name" placeholder="Seu nome completo" value={form.name} onChange={set("name")} maxLength={120} />
              {usesAsaas && form.name.trim() && !isAsaasFullName(form.name) && <small className="field-error">{ASAAS_NAME_ERROR}</small>}
            </label>
            <label>WhatsApp
              <input name="phone" required inputMode="tel" autoComplete="tel" placeholder="(00) 00000-0000" value={form.phone} onChange={set("phone")} />
            </label>
          </div>
          <label>E-mail
            <input name="email" type="email" required autoComplete="email" placeholder="seuemail@email.com" value={form.email} onChange={set("email")} />
          </label>

          {requiresCpf && (
            <label>CPF <small className="field-hint">{firstVisit ? "uso do cupom limitado a um por CPF" : delivery ? "para a etiqueta de envio" : "para identificar o pagamento"}</small>
              <input
                name="cpf" required inputMode="numeric" autoComplete="off" placeholder="000.000.000-00"
                value={formatCpf(form.cpf)}
                onChange={e => setForm(f => ({ ...f, cpf: cleanCpf(e.target.value) }))}
              />
              {form.cpf.length === 11 && !isValidCpf(form.cpf) && <small className="field-error">CPF inválido. Confira os números.</small>}
            </label>
          )}

          {delivery && (
            <>
              <div className="checkout-section-title address-title">Endereço de entrega</div>
              <p className="checkout-address-note">Digite o CEP para buscar automaticamente o logradouro, bairro, cidade e estado.</p>
              <div className="form-grid cep-checkout-grid">
                <label>CEP
                  <input
                    name="cep" required inputMode="numeric" maxLength={9} placeholder="00000-000" autoComplete="postal-code"
                    value={form.cep}
                    onChange={e => setForm(f => ({ ...f, cep: formatCep(e.target.value) }))}
                    onBlur={() => { if (cleanCep(form.cep).length === 8) handleCepLookup(); }}
                  />
                </label>
                <button className="btn btn-light cep-search-btn" type="button" onClick={handleCepLookup}>Buscar CEP</button>
              </div>
              <p className="form-note">{addressNote}</p>

              <label>Logradouro
                <input name="address" required autoComplete="street-address" placeholder="Rua, Avenida, etc." value={form.address} onChange={set("address")} />
              </label>
              <div className="form-grid form-grid-number">
                <label>Número
                  <input name="number" required inputMode="text" autoComplete="address-line2" placeholder="123" value={form.number} onChange={set("number")} />
                </label>
                <label>Complemento <span className="optional-label">(opcional)</span>
                  <input name="complement" autoComplete="address-line2" placeholder="Apto, bloco, casa..." value={form.complement} onChange={set("complement")} />
                </label>
              </div>
              <div className="form-grid">
                <label>Bairro
                  <input name="district" required autoComplete="address-level3" placeholder="Bairro" value={form.district} onChange={set("district")} />
                </label>
                <label>Cidade
                  <input name="city" required autoComplete="address-level2" placeholder="Cidade" value={form.city} onChange={set("city")} />
                </label>
              </div>
              <label>Estado (UF)
                <input name="state" required maxLength={2} autoComplete="address-level1" placeholder="MG" value={form.state} onChange={set("state")} />
              </label>
            </>
          )}

          <label>Observações
            <textarea name="notes" rows={3} placeholder="Deixar na portaria, tocar a campainha, preferência de entrega" value={form.notes} onChange={set("notes")} />
          </label>

          {onlinePayments && (
            <>
              <div className="checkout-section-title">Pagamento</div>
              <div className="pay-options" role="radiogroup" aria-label="Forma de pagamento">
                <button type="button" role="radio" aria-checked={method === "pix"} className={`pay-option ${method === "pix" ? "active" : ""}`} onClick={() => setMethod("pix")}>
                  <span><strong>Pix</strong>{pixSaving > 0 && <em>economize {money(pixSaving)}</em>}</span>
                  <b>{money(cart.pixTotal)}</b>
                </button>
                <button type="button" role="radio" aria-checked={method === "card"} className={`pay-option ${method === "card" ? "active" : ""}`} onClick={() => setMethod("card")}>
                  <span><strong>Cartão de crédito</strong>{cardInstallments > 1 && <em>em até {cardInstallments}x de {money(cart.total / cardInstallments)} sem juros</em>}</span>
                  <b>{money(cart.total)}</b>
                </button>
                <button type="button" role="radio" aria-checked={method === "whatsapp"} className={`pay-option ${method === "whatsapp" ? "active" : ""}`} onClick={() => setMethod("whatsapp")}>
                  <span><strong>Combinar pelo WhatsApp</strong><em>pagamento combinado na conversa</em></span>
                  <b>{money(cart.total)}</b>
                </button>
              </div>
            </>
          )}

          {method !== "whatsapp" ? (
            <button className="btn btn-dark full" type="submit" disabled={sending}>
              {sending ? "Aguarde..." : method === "pix" ? `Gerar Pix de ${money(cart.pixTotal)}` : "Pagar com cartão"}
            </button>
          ) : ready ? (
            <div className="checkout-ready">
              {ready.order ? (
                <p>Pedido <strong>nº {ready.order.code}</strong> registrado. Pagamento a combinar pelo WhatsApp.</p>
              ) : (
                <p>Não conseguimos registrar o pedido agora, mas você pode enviá-lo pelo WhatsApp do mesmo jeito.</p>
              )}
              <a className="btn btn-dark full" href={ready.url} target="_blank" rel="noopener">Abrir o WhatsApp</a>
              {ready.order?.token && <a className="btn btn-light full" href={`/pedido/${ready.order.token}`}>Acompanhar pedido</a>}
              {!ready.order && (
                <button className="btn btn-light full" type="submit" disabled={sending}>{sending ? "Registrando..." : "Tentar registrar de novo"}</button>
              )}
            </div>
          ) : (
            <button className="btn btn-dark full" type="submit" disabled={sending}>{sending ? "Registrando..." : "Enviar pedido pelo WhatsApp"}</button>
          )}
          <p className="form-note">{note}</p>
          {needsShipping && (
            <button className="btn btn-light full" type="button" onClick={onBackToCart}>Voltar ao carrinho e escolher o frete</button>
          )}
        </form>
        </>
        )}
      </div>
    </div>
  );
}
