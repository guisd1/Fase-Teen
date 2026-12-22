"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { Product } from "@/db/products";
import type { StoreConfig } from "@/stores/types";
import { whatsappUrl } from "@/lib/whatsapp";
import { Footer, Logo } from "./Chrome";
import CartDrawer from "./CartDrawer";
import ShippingLocationPrompt from "./ShippingLocationPrompt";
import { MetaPixel } from "./MetaPixel";
import FirstVisitCoupon from "./FirstVisitCoupon";
import CheckoutModal from "./CheckoutModal";
import { useCart, type Cart } from "./useCart";
import { Icon, WhatsappIcon } from "./Icons";
import { startVisit } from "@/lib/traffic-source";
import { trackVisit } from "@/lib/track";
import { flashLive, type Promotions } from "@/lib/promotions";
import { liveProduct, nextPriceChange } from "@/lib/live-price";
import { FlashBar } from "./Countdown";

interface Shop {
  store: StoreConfig;
  /** Produtos com o preço que vale agora (promoção com data começa e acaba na hora). */
  products: Product[];
  /** Relógio usado nos preços: muda só quando algum preço ou a promoção relâmpago muda (null até carregar). */
  now: number | null;
  cart: Cart;
  search: string;
  openCart: () => void;
  promotions: Promotions;
  /** Mercado Pago ativo (Pix e cartão no site). */
  onlinePayments: boolean;
  /** Favoritos (coração), guardados neste navegador. */
  favorites: number[];
  toggleFavorite: (id: number) => void;
  /** Mensagem do botão do WhatsApp (a página do produto troca pela dúvida sobre a peça; null = saudação padrão). */
  setWhatsappText: (text: string | null) => void;
}

const ShopContext = createContext<Shop | null>(null);

export function useShop() {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error("useShop precisa estar dentro de <ShopShell>.");
  return shop;
}

/** Maior espera aceita pelo setTimeout (~24 dias). */
const MAX_WAIT = 2 ** 31 - 1;

/**
  Aplica nos produtos o preço do instante atual e acorda sozinho no próximo começo ou fim
  de promoção (dos produtos ou da relâmpago), para a troca acontecer sem recarregar a página.
*/
function useLivePrices(serverProducts: Product[], promotions: Promotions) {
  const [now, setNow] = useState<number | null>(null);
  const flash = promotions.flash;

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    // Celular com a aba em segundo plano atrasa os timers: confere de novo ao voltar.
    const onVisible = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (now === null) return;
    const moments = [nextPriceChange(serverProducts, now)];
    if (flash?.active) moments.push(...[flash.startsAt, flash.endsAt].map(Date.parse).filter(t => t > now));
    const next = Math.min(...moments.filter((t): t is number => t !== null));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(MAX_WAIT, next - now + 50));
    return () => clearTimeout(timer);
  }, [now, serverProducts, flash]);

  const products = useMemo(
    () => (now === null ? serverProducts : serverProducts.map(p => liveProduct(p, now))),
    [now, serverProducts]
  );
  return { products, now };
}

/** Cabeçalho, rodapé, carrinho e checkout, compartilhados por todas as páginas da loja. */
export default function ShopShell({ store, products: serverProducts, onlinePayments, promotions, shippingLocationEnabled, children }: {
  store: StoreConfig;
  products: Product[];
  /** Mercado Pago configurado: o checkout oferece Pix e cartão. */
  onlinePayments: boolean;
  /** Desconto no frete, cupom da newsletter e lançamento (painel → Promoções). */
  promotions: Promotions;
  shippingLocationEnabled: boolean;
  children: ReactNode;
}) {
  const t = store.texts;
  const { products, now } = useLivePrices(serverProducts, promotions);
  const cart = useCart(store.id, products, promotions.shippingDiscount, promotions.gifts);
  const router = useRouter();
  const pathname = usePathname();

  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [whatsappText, setWhatsappText] = useState<string | null>(null);

  // Favoritos sem login: ficam no navegador da cliente.
  const favKey = `${store.id}:favoritos`;
  const [favorites, setFavorites] = useState<number[]>([]);
  useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(favKey) ?? "[]"); if (Array.isArray(saved)) setFavorites(saved.filter(Number.isInteger)); } catch { /* sem localStorage */ }
  }, [favKey]);
  const toggleFavorite = (id: number) => setFavorites(list => {
    const next = list.includes(id) ? list.filter(x => x !== id) : [...list, id];
    try { localStorage.setItem(favKey, JSON.stringify(next)); } catch { /* ignora */ }
    return next;
  });
  const searchRef = useRef<HTMLInputElement>(null);
  const cepInputRef = useRef<HTMLInputElement>(null);

  // Uma vez por visita: registra de onde a pessoa veio (anúncio, Instagram, Google...).
  useEffect(() => {
    const visit = startVisit();
    if (visit) trackVisit(visit.source, visit.campaign);
  }, []);

  useEffect(() => {
    document.body.style.overflow = checkoutOpen ? "hidden" : "";
  }, [checkoutOpen]);

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  const onSearch = (value: string) => {
    setSearch(value);
    if (pathname !== "/") router.push("/#colecao");
  };

  const openCheckout = () => {
    if (!cart.items.length) return;
    if (cart.deliveryMode === "delivery" && !cart.selectedShipping) {
      cart.setShippingStatus("Calcule e escolha o frete antes de finalizar.");
      cepInputRef.current?.focus();
      return;
    }
    setCheckoutOpen(true);
  };

  const closeMenu = () => setMenuOpen(false);
  const launchesAtHome = store.id === "fase-teen";

  return (
    <ShopContext.Provider value={{ store, products, now, cart, search, openCart: () => setCartOpen(true), promotions, onlinePayments, favorites, toggleFavorite, setWhatsappText }}>
      <div id={launchesAtHome ? "inicio" : undefined}>
        {now !== null && promotions.flash && flashLive(promotions.flash, now)
          ? <FlashBar flash={promotions.flash} />
          : <div className="topbar">{t.topbar}</div>}
      </div>

      <header className="header">
        <div className="header-inner">
          <button className="icon-btn mobile-menu-btn" type="button" aria-label="Abrir menu" onClick={() => setMenuOpen(o => !o)}><Icon name="menu" /></button>
          <Logo store={store} href="/" header />
          <nav className={`nav ${menuOpen ? "open" : ""}`}>
            <Link href="/#inicio" onClick={closeMenu}>{t.nav.home}</Link>
            {!launchesAtHome && <Link href="/#novidades" onClick={closeMenu}>{t.nav.news}</Link>}
            <Link href="/#colecao" onClick={closeMenu}>{t.nav.collection}</Link>
            <Link href="/#sobre" onClick={closeMenu}>{t.nav.about}</Link>
            <Link href="/acompanhar" onClick={closeMenu}>Meu pedido</Link>
          </nav>
          <div className="header-actions">
            <button className="icon-btn" type="button" aria-label="Pesquisar" onClick={() => setSearchOpen(o => !o)}><Icon name="search" /></button>
            <button className="icon-btn bag-btn" type="button" aria-label="Abrir carrinho" onClick={() => setCartOpen(true)}>
              <Icon name="bag" /><span className="cart-count">{cart.count}</span>
            </button>
          </div>
        </div>
        <div className={`search-bar-wrap ${searchOpen ? "show" : ""}`}>
          <input
            ref={searchRef}
            type="search"
            placeholder={t.catalog.searchPlaceholder}
            autoComplete="off"
            value={search}
            onChange={e => onSearch(e.target.value)}
          />
        </div>
      </header>

      {shippingLocationEnabled && <ShippingLocationPrompt storeId={store.id} cart={cart} />}
      {children}

      <Footer store={store} cookiePreferences={store.id === "fase-teen" ? <MetaPixel /> : undefined} />

      <a className="floating-whatsapp" href={whatsappUrl(store, whatsappText ?? t.whatsappGreeting)} target="_blank" rel="noopener" aria-label="Falar no WhatsApp"><WhatsappIcon /></a>

      {promotions.firstVisitCoupon?.active && (
        <FirstVisitCoupon
          storeId={store.id}
          couponStatus={cart.couponStatus}
          onApply={cart.applyCoupon}
          onApplied={() => {
            if (pathname === "/" && window.location.hash === "#colecao") {
              document.getElementById("colecao")?.scrollIntoView();
            } else {
              router.push("/#colecao");
            }
          }}
        />
      )}

      <CartDrawer
        cart={cart}
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        onCheckout={openCheckout}
        cepInputRef={cepInputRef}
      />

      {checkoutOpen && (
        <CheckoutModal
          store={store}
          cart={cart}
          onlinePayments={onlinePayments}
          onClose={() => setCheckoutOpen(false)}
          onBackToCart={() => { setCheckoutOpen(false); setCartOpen(true); }}
        />
      )}
    </ShopContext.Provider>
  );
}
