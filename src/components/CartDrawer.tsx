"use client";

import { useState } from "react";
import { formatCep, money } from "@/lib/format";
import type { Cart } from "./useCart";
import { mainImage } from "@/lib/product-media";
import { couponLabel } from "@/lib/coupon";
import { Icon } from "./Icons";
import { optimized } from "@/lib/image";
import { discountedFreight, flashLive } from "@/lib/promotions";
import { useShop } from "./ShopShell";
import { giftOffers } from "@/lib/store-benefits";
import { isPreorder, PREORDER_DAYS } from "@/lib/preorder";
import { CartFlashNote } from "./Countdown";

function CouponBox({ cart }: { cart: Cart }) {
  const [code, setCode] = useState("");
  const { coupon } = cart;
  if (coupon) {
    const belowMin = cart.discount === 0 && coupon.minSubtotal;
    return (
      <div className="coupon-box">
        <div className="coupon-applied">
          <span><strong>{coupon.code}</strong> • {couponLabel(coupon)}</span>
          <button type="button" className="remove-btn" onClick={cart.removeCoupon}>Remover</button>
        </div>
        {belowMin && <p className="shipping-status">Vale para compras a partir de {money(coupon.minSubtotal)} em produtos.</p>}
      </div>
    );
  }
  return (
    <div className="coupon-box">
      <form className="cep-row" onSubmit={e => { e.preventDefault(); cart.applyCoupon(code); }}>
        <input type="text" placeholder="Cupom de desconto" autoCapitalize="characters" value={code} onChange={e => setCode(e.target.value.toUpperCase())} />
        <button className="btn btn-light small-btn" type="submit" disabled={!code.trim()}>Aplicar</button>
      </form>
      {cart.couponStatus && <p className="shipping-status">{cart.couponStatus}</p>}
    </div>
  );
}

export default function CartDrawer({ cart, open, onClose, onCheckout, cepInputRef }: {
  cart: Cart;
  open: boolean;
  onClose: () => void;
  onCheckout: () => void;
  cepInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { items, gift, deliveryMode, selectedShipping } = cart;
  const { promotions: { flash, gifts }, products, now, onlinePayments } = useShop();
  const nextGift = giftOffers(gifts, products, items.map(i => ({ ...i, productId: i.id })))
    .find(tier => Math.round(tier.minSubtotal * 100) > Math.round(cart.pixSubtotal * 100));
  const subtotal = onlinePayments ? cart.pixSubtotal : cart.subtotal;
  const discount = onlinePayments ? cart.pixDiscount : cart.discount;
  const freight = onlinePayments ? cart.pixFreight : cart.freight;
  const total = onlinePayments ? cart.pixTotal : cart.total;
  const flashInCart = flash && now !== null && flashLive(flash, now) && items.some(x => flash.productIds.includes(x.id));
  const delivery = deliveryMode === "delivery";

  return (
    <>
      <div className={`overlay ${open ? "" : "hidden"}`} onClick={onClose} />
      <aside className={`cart-drawer ${open ? "open" : ""}`} aria-label="Carrinho">
        <div className="cart-drawer-top">
          <div className="drawer-head">
            <div className="cart-drawer-heading">
              <h3>Seu carrinho</h3>
              {nextGift ? (
                <p className="cart-gift-offer">Ganhe {nextGift.name} {nextGift.range} em peças pelo preço Pix antes de cupons.{gift && " Substitui o brinde atual."}</p>
              ) : gift && <p className="cart-gift-offer">Seu brinde é {gift.product.name}.</p>}
            </div>
            <button className="close-btn" type="button" onClick={onClose}>×</button>
          </div>

          {cart.shippingDiscount && delivery && (
            <div className={`free-shipping ${cart.shippingDiscountPercent ? "done" : ""}`}>
              <p aria-live="polite">
                {cart.shippingDiscountPercent
                  ? <>Você ganhou <strong>{String(cart.shippingDiscount.percent).replace(".", ",")}% de desconto no frete</strong>!</>
                  : <>Faltam <strong>{money(cart.missingForShippingDiscount)}</strong> em peças pelo preço de cartão após cupons para ganhar <strong>{String(cart.shippingDiscount.percent).replace(".", ",")}% de desconto no frete</strong>.</>}
              </p>
              <progress className="free-shipping-bar" aria-label="Progresso para o desconto no frete"
                max={cart.shippingDiscount.minSubtotal} value={Math.min(cart.qualifyingSubtotal, cart.shippingDiscount.minSubtotal)} />
            </div>
          )}
        </div>

        <div className="cart-items">
          {items.map(x => (
            <div className="cart-item" key={`${x.id}|${x.size}|${x.color}`}>
              <img {...optimized(mainImage(x.product, x.color), "80px")} alt={x.product.name} />
              <div>
                <h4>{x.product.name}</h4>
                {x.product.reference && <small className="item-ref">Ref.: {x.product.reference}</small>}
                <small>Tamanho: {x.size || "-"} • Cor: {x.color || "-"}</small>
                {isPreorder(x.product, x.size) && <small className="preorder-label">Pré-venda</small>}
                <div className={`cart-item-price ${onlinePayments ? "cart-pix-price" : ""}`}>
                  {money(onlinePayments ? x.product.pixPrice : x.product.price)}{onlinePayments && " no Pix"}
                </div>
                <div className="qty">
                  <button type="button" onClick={() => cart.changeQty(x, -1)}>−</button>
                  <strong>{x.qty}</strong>
                  <button type="button" disabled={!cart.canIncrease(x)} onClick={() => cart.changeQty(x, 1)}>+</button>
                </div>
                <button className="remove-btn" type="button" onClick={() => cart.removeItem(x)}>Remover</button>
              </div>
            </div>
          ))}
          {gift && (
            <div className="cart-item">
              <img {...optimized(mainImage(gift.product, gift.color), "80px")} alt="" />
              <div>
                <h4>{gift.product.name}</h4>
                <div className="cart-item-price"><s>{money(gift.product.pixPrice)}</s> <strong className="cart-gift-label">Brinde</strong></div>
              </div>
            </div>
          )}
        </div>

        {items.length === 0 ? (
          <div className="cart-empty">
            <div className="empty-icon"><Icon name="bag" /></div>
            <p>Seu carrinho está vazio.</p>
            {cart.coupon && <CouponBox cart={cart} />}
            <button className="btn btn-dark" type="button" onClick={onClose}>Continuar comprando</button>
          </div>
        ) : (
          <div className="cart-footer">
            {cart.hasPreorder && <p className="preorder-notice">Seu pedido inclui pré-venda. {delivery ? "Postagem do pedido" : "Disponível para retirada"} em até {PREORDER_DAYS} dias úteis após a confirmação do pagamento.</p>}
            {flashInCart && <CartFlashNote endsAt={flash.endsAt} percent={flash.percent} />}
            <div className="shipping-box">
              <div className="shipping-title-row">
                <strong>Como você quer receber?</strong>
                <span>Escolha uma opção</span>
              </div>
              <div className="shipping-choice-row">
                <button className={`shipping-choice ${delivery ? "active" : ""}`} type="button" onClick={() => cart.setDeliveryMode("delivery")}>Entrega</button>
                <button className={`shipping-choice ${delivery ? "" : "active"}`} type="button" onClick={() => cart.setDeliveryMode("pickup")}>Retirada na loja</button>
              </div>
              {delivery && (
                <div>
                  <div className="cep-row">
                    <input
                      ref={cepInputRef}
                      type="text"
                      inputMode="numeric"
                      maxLength={9}
                      placeholder="Digite seu CEP"
                      autoComplete="postal-code"
                      value={formatCep(cart.cep)}
                      onChange={e => cart.setCep(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); cart.calculateFreight(); } }}
                    />
                    <button className="btn btn-dark small-btn" type="button" disabled={Boolean(cart.calculating)} onClick={cart.calculateFreight}>
                      {cart.calculating === "validating" ? "Validando..." : cart.calculating === "calculating" ? "Calculando..." : "Calcular"}
                    </button>
                  </div>
                </div>
              )}
              <p className="shipping-status">{cart.shippingStatus}</p>
              {delivery && (
                <div className="shipping-options">
                  {cart.shippingOptions.map(o => {
                    const price = onlinePayments ? o.pixPrice ?? o.price : o.price;
                    const discounted = discountedFreight(price, cart.shippingDiscountPercent);
                    return (
                      <button
                        key={o.id}
                        className={`shipping-option ${selectedShipping?.id === o.id ? "selected" : ""}`}
                        type="button"
                        onClick={() => cart.setSelectedShipping(o)}
                      >
                        <div>
                          <strong>{o.company}{o.service ? ` • ${o.service}` : ""}</strong>
                          <small>{o.deliveryTime ? `Prazo estimado: ${o.deliveryTime} dias úteis após a postagem` : "Prazo não informado"}</small>
                        </div>
                        <span className="shipping-price">{discounted < price && <><s>{money(price)}</s>{" "}</>}{money(discounted)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <CouponBox cart={cart} />
            <div className="totals-row"><span>{onlinePayments ? "Subtotal no Pix" : "Subtotal"}</span><strong>{money(subtotal)}</strong></div>
            {discount > 0 && (
              <div className="totals-row discount-row"><span>Desconto ({cart.coupon?.code})</span><strong>− {money(discount)}</strong></div>
            )}
            <div className="totals-row freight-total-row">
              <span>Frete</span>
              <strong>{freight === null ? "A calcular" : money(freight)}</strong>
            </div>
            <p className="mini-note">O valor do frete é calculado conforme o CEP e a opção de envio escolhida.</p>
          </div>
        )}

        {items.length > 0 && (
          // Total e botão sempre visíveis no rodapé, mesmo rolando o carrinho.
          <div className="cart-checkout-bar">
            <div className={`totals-row grand-total-row ${onlinePayments ? "cart-pix-price" : ""}`}>
              <span>{onlinePayments ? "Total no Pix" : "Total"}{freight === null && " (sem frete)"}</span>
              <strong>{money(total)}</strong>
            </div>
            <button className="btn btn-dark full" type="button" onClick={onCheckout}>Finalizar pedido</button>
          </div>
        )}
      </aside>
    </>
  );
}
