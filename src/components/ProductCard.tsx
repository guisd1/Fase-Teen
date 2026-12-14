"use client";

import Link from "next/link";
import type { Product } from "@/db/products";
import { asaasCardInstallments } from "@/lib/asaas-installments";
import { useShop } from "./ShopShell";
import { money } from "@/lib/format";
import MediaCarousel from "./MediaCarousel";
import { track } from "@/lib/track";
import FavoriteButton from "./FavoriteButton";

import { availableSizeStock } from "@/lib/stock-check";

export const soldOut = (p: Product) => p.sizes.length > 0 && p.sizes.every(s => availableSizeStock(s) === 0);

export function PriceRow({ product, installments }: { product: Product; installments?: number }) {
  const hasPix = product.pixPrice < product.price;
  return (
    <div className="product-price-block">
      {hasPix && <div className="pix-price-primary"><strong>{money(product.pixPrice)}</strong> <span>no Pix</span></div>}
      <div className="price-row card-price-line">
        <span className="price">{money(product.price)}</span>
        {product.oldPrice && product.oldPrice > product.price ? <span className="old-price">{money(product.oldPrice)}</span> : null}
        {installments && installments > 1 && <span className="installment-label">em até {installments}x de {money(product.price / installments)} sem juros</span>}
      </div>
    </div>
  );
}

/** "ou R$ X no Pix" — só aparece quando o Pix sai mais barato (Mercado Pago ativo). */
export function PixPrice({ product }: { product: Product }) {
  if (!(product.pixPrice < product.price)) return null;
  return <div className="pix-price">ou <strong>{money(product.pixPrice)}</strong> no Pix</div>;
}

export default function ProductCard({ product, showReference = true }: { product: Product; showReference?: boolean }) {
  const { store } = useShop();
  const installments = store.commerce.asaasCardMinimumPerInstallment
    ? asaasCardInstallments(product.price)
    : store.commerce.installments;
  const href = `/produto/${product.slug}#top`;
  const out = soldOut(product);
  const badge = out ? "ESGOTADO" : product.promo ? `-${Math.round(product.promo.percent)}%` : product.badge;
  const promoBadge = !out && Boolean(product.promo);
  const clicked = () => track("click", product.id);
  return (
    <article className="product-card">
      <MediaCarousel
        product={product}
        imageLink={<Link className="product-image-link" href={href} onClick={clicked} aria-label={`Ver ${product.name}`} />}
      >
        {badge && <span className={`badge ${promoBadge ? "badge-promo" : ""}`}>{badge}</span>}
        <FavoriteButton productId={product.id} />
        <Link className="quick-view" href={href} onClick={clicked}>Ver produto</Link>
      </MediaCarousel>
      <div className="product-info">
        {product.category && <div className="product-category">{product.category}</div>}
        <h3><Link href={href} onClick={clicked}>{product.name}</Link></h3>
        {showReference && product.reference && <div className="product-ref">Ref.: {product.reference}</div>}
        <PriceRow product={product} installments={installments} />
      </div>
    </article>
  );
}
