"use client";

import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Product } from "@/db/products";
import type { ReviewSummary } from "@/db/reviews";
import { Stars } from "./ProductReviews";
import { money } from "@/lib/format";
import ProductGallery from "./ProductGallery";
import { asaasCardInstallments } from "@/lib/asaas-installments";
import { PriceRow, soldOut } from "./ProductCard";
import { useShop } from "./ShopShell";
import { Icon } from "./Icons";
import RelatedProducts from "./RelatedProducts";
import NotifyMe from "./NotifyMe";
import PromoCountdown from "./PromoCountdown";
import { trackMetaCart } from "./MetaPixel";
import ProductShipping from "./ProductShipping";
import SizeChartModal from "./SizeChartModal";
import FavoriteButton from "./FavoriteButton";
import { landedFromOutside, track } from "@/lib/track";
import { detectSource } from "@/lib/traffic-source";
import { optimized } from "@/lib/image";
import { variantStock } from "@/lib/stock-check";
import { isPreorder, PREORDER_DAYS } from "@/lib/preorder";

export default function ProductDetail({ product: initial, reviewSummary, children }: {
  product: Product;
  reviewSummary: ReviewSummary;
  /** Seções abaixo do produto (avaliações). */
  children?: ReactNode;
}) {
  const { store, products, cart, openCart, promotions, onlinePayments, setWhatsappText } = useShop();
  // Mesmo produto, com o preço que vale agora (a promoção pode ter começado ou acabado com a página aberta).
  const product = products.find(p => p.id === initial.id) ?? initial;
  const [color, setColor] = useState(() => product.colors.find(c => product.sizes.some(s => variantStock(product, s.size, c) > 0)) ?? product.colors[0] ?? "");
  const [selectedSize, setSize] = useState("");
  const size = variantStock(product, selectedSize, color) > 0
    ? selectedSize
    : product.sizes.find(s => variantStock(product, s.size, color) > 0)?.size ?? "";
  const [shared, setShared] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const chart = product.sizeChart;
  const hasPreorder = product.sizes.some(s => s.preorder);
  const preorder = isPreorder(product, size);
  const preorderDescription = hasPreorder && product.description && (
    <>
      <h2>Descrição</h2>
      <p>{product.description}</p>
    </>
  );

  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedSize = params.get("tamanho") ?? "";
    const requestedColor = params.get("cor") ?? "";
    if (!requestedSize && !requestedColor) return;
    if (requestedColor && !initial.colors.includes(requestedColor)) return;
    if (requestedSize && !initial.sizes.some(entry => entry.size === requestedSize)) return;
    if (variantStock(initial, requestedSize, requestedColor) <= 0) return;
    setColor(requestedColor);
    setSize(requestedSize);
  }, [initial]);

  useLayoutEffect(() => {
    if (!window.matchMedia("(max-width: 760px), (pointer: coarse)").matches) return;
    const { hash } = window.location;
    if (hash && hash !== "#top") return;
    // O scroll do catálogo pode persistir durante a transição para o produto.
    const frame = window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
    return () => window.cancelAnimationFrame(frame);
  }, [product.id]);

  useEffect(() => {
    track("view", product.id);
    if (landedFromOutside()) {
      track("link", product.id);
      if (detectSource().source === "anuncio") track("ad", product.id);
    }
  }, [product.id]);
  const outOfStock = soldOut(product) || variantStock(product, size, color) === 0;
  // Estoque baixo do tamanho escolhido (painel → Promoções); null = não mostra.
  const sizeStock = variantStock(product, size, color);
  const lowStock = !preorder && promotions.lowStockLimit !== null && sizeStock > 0 && sizeStock <= promotions.lowStockLimit ? sizeStock : null;
  const installments = store.commerce.asaasCardMinimumPerInstallment
    ? asaasCardInstallments(product.price)
    : store.commerce.installments;
  const returnDays = store.commerce.returnDays ?? 0;

  // Botão do WhatsApp com a peça (e o tamanho escolhido) já na mensagem.
  useEffect(() => {
    const ref = product.reference ? ` (Ref. ${product.reference})` : "";
    setWhatsappText(`Oi! Tenho uma dúvida sobre o ${product.name}${ref}${size ? `, tamanho ${size}` : ""}: ${store.siteUrl}/produto/${product.slug}`);
    return () => setWhatsappText(null);
  }, [product.name, product.reference, product.slug, size, store.siteUrl, setWhatsappText]);
  const closeChart = useCallback(() => setChartOpen(false), []);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: product.name, url });
      else { await navigator.clipboard.writeText(url); setShared(true); }
      // Só conta quando o compartilhamento foi até o fim (cancelar cai no catch).
      track("share", product.id);
    } catch { /* compartilhamento cancelado */ }
  };

  return (
    <main className="product-page">
      <nav className="breadcrumb">
        <Link href="/">Início</Link> / <Link href="/#colecao">{product.category || "Coleção"}</Link> / <span>{product.name}</span>
      </nav>
      <div className="quick-product">
        {/* key: volta para a primeira foto ao trocar de cor */}
        {hasPreorder ? (
          <div className="product-gallery-column">
            <ProductGallery key={color} product={product} color={color} />
            {preorderDescription && <div className="product-description-below">{preorderDescription}</div>}
          </div>
        ) : <ProductGallery key={color} product={product} color={color} />}
        <div className="quick-info">
          {product.category && <div className="product-category">{product.category}</div>}
          <div className="product-title-row">
            <h1>{product.name}</h1>
            <FavoriteButton productId={product.id} className="large" />
          </div>
          {product.reference && <div className="product-ref">Ref.: {product.reference}</div>}
          {reviewSummary.total > 0 && (
            <a className="product-rating" href="#avaliacoes">
              <Stars value={reviewSummary.average} /> <small>({reviewSummary.total})</small>
            </a>
          )}
          <PriceRow product={product} installments={installments} />
          {product.promo && (product.promo.endsAt
            ? <PromoCountdown percent={product.promo.percent} endsAt={product.promo.endsAt} />
            : <div className="promo-note">Promoção de {Math.round(product.promo.percent)}% off</div>)}
          {hasPreorder ? (
            <div className="preorder-notice" aria-live="polite">
              {preorder ? (
                <>
                  <strong>Pré-venda · tamanho {size}</strong>
                  <p>Reserve sua peça agora. Este tamanho não está à pronta entrega e será enviado em até {PREORDER_DAYS} dias úteis após a confirmação do pagamento. O prazo da transportadora começa após a postagem.</p>
                </>
              ) : (
                <>
                  <strong>{size ? `Pronta entrega · tamanho ${size}` : "Pré-venda por tamanho"}</strong>
                  {size && <p>{store.commerce.shippingNote}</p>}
                  <p>Os tamanhos marcados como pré-venda são enviados em até {PREORDER_DAYS} dias úteis.</p>
                </>
              )}
            </div>
          ) : product.description && <p className="quick-desc">{product.description}</p>}
          {product.composition && (
            <div className="option-row">
              <span>COMPOSIÇÃO / DETALHES</span>
              <p className="quick-composition">{product.composition}</p>
            </div>
          )}
          {product.sizes.length > 0 && (
            <div className="option-row">
              <span>TAMANHO</span>
              <div className="option-chips">
                {product.sizes.map(s => {
                  const stock = variantStock(product, s.size, color);
                  return <button
                    key={s.size}
                    type="button"
                    disabled={stock <= 0}
                    title={stock <= 0 ? "Esgotado" : s.preorder ? "Pré-venda" : `${stock} em estoque`}
                    className={`option-chip ${s.size === size ? "active" : ""}`}
                    onClick={() => setSize(s.size)}
                  >{s.size}{s.preorder && <small>Pré-venda</small>}</button>;
                })}
              </div>
              {lowStock !== null && (
                <div className="low-stock" role="status">
                  <p>{lowStock === 1 ? <>Última peça no tamanho <strong>{size}</strong></> : <>Últimas <strong>{lowStock}</strong> no tamanho <strong>{size}</strong></>}</p>
                </div>
              )}
            </div>
          )}
          <NotifyMe product={product} />
          {chart && (
            <div className="size-chart">
              <button type="button" className="text-link" aria-haspopup="dialog" onClick={() => setChartOpen(true)}>
                <Icon name="ruler" /> Ver tabela de medidas
              </button>
              {chartOpen && (
                <SizeChartModal
                  chart={chart}
                  size={size}
                  productName={product.name}
                  note={store.commerce.sizeChartNote ?? "Confira as medidas antes de comprar."}
                  onClose={closeChart}
                />
              )}
            </div>
          )}
          {product.colors.length > 0 && (
            <div className="option-row">
              <span>COR</span>
              <div className="option-chips">
                {product.colors.map(c => {
                  const photo = product.images.find(i => i.color === c);
                  return (
                    <button key={c} type="button" className={`option-chip ${photo ? "color-chip" : ""} ${c === color ? "active" : ""}`} onClick={() => setColor(c)}>
                      {photo && <img {...optimized(photo.src, "32px")} alt="" />}
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <button
            className="btn btn-dark quick-buy"
            type="button"
            disabled={outOfStock}
            onClick={() => {
              const line = cart.items.find(item => item.id === product.id && item.size === size && item.color === color);
              if (store.id === "fase-teen" && (!line || cart.canIncrease(line))) trackMetaCart(product.id, product.price);
              cart.addToCart({ id: product.id, size, color, qty: 1 });
              track("cart", product.id);
              openCart();
            }}
          >
            {outOfStock ? "Esgotado" : "Adicionar ao carrinho"}
          </button>
          <button className="btn btn-light share-btn" type="button" onClick={share}>
            {shared ? "Link copiado!" : "Compartilhar produto"}
          </button>
          {/* Selos: só regras reais da loja (configuração da loja e painel → Promoções). */}
          <ul className="trust-list">
            {returnDays > 0 && (
              <li><Icon name="swap" /> <span>Troca de tamanho em até {returnDays} dias após receber. <Link href="/institucional/trocas">Ver política de troca</Link></span></li>
            )}
            {promotions.shippingDiscount && <li><Icon name="truck" /> <span>{String(promotions.shippingDiscount.percent).replace(".", ",")}% de desconto no frete a partir de {money(promotions.shippingDiscount.minSubtotal)} em peças, pelo preço de cartão após cupons.</span></li>}
            {onlinePayments && (
              <li><Icon name="lock" /> <span>Pagamento seguro por Pix ou cartão{installments > 1 ? ` em até ${installments}x de ${money(product.price / installments)} sem juros` : ""}. <Link href="/institucional/perguntas">Formas de pagamento</Link></span></li>
            )}
            {(preorder || store.commerce.shippingNote) && <li><Icon name="bag" /> <span>{preorder ? `Pré-venda: enviado em até ${PREORDER_DAYS} dias úteis após a confirmação do pagamento.` : store.commerce.shippingNote}</span></li>}
          </ul>
          {preorderDescription && <div className="product-description-below product-description-mobile">{preorderDescription}</div>}
          <ProductShipping product={product} />
        </div>
      </div>
      <RelatedProducts product={product} />
      {children}
    </main>
  );
}
