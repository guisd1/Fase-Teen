"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { META_CONSENT_EVENT, META_CONSENT_KEY, META_PIXEL_ID, pixelBootstrap } from "@/lib/meta-pixel";

type Fbq = (...args: unknown[]) => void;
const fbq = () => (window as Window & { fbq?: Fbq }).fbq;

function useAdvertisingConsent() {
  const [choice, setChoice] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      try { setChoice(localStorage.getItem(META_CONSENT_KEY) ?? "undecided"); }
      catch { setChoice("unavailable"); }
    };
    read();
    window.addEventListener(META_CONSENT_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(META_CONSENT_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  return choice;
}

function setConsent(choice: "accepted" | "declined") {
  try {
    localStorage.setItem(META_CONSENT_KEY, choice);
    window.dispatchEvent(new Event(META_CONSENT_EVENT));
  } catch { /* Permanece desativado sem uma escolha persistida. */ }
}

export function trackMetaCart(id: number, value: number) {
  try {
    if (localStorage.getItem(META_CONSENT_KEY) !== "accepted") return;
    fbq()?.("trackSingle", META_PIXEL_ID, "AddToCart", {
      content_ids: [String(id)], content_type: "product", value, currency: "BRL"
    });
  } catch { /* A medição é opcional. */ }
}

export function MetaPixel() {
  const choice = useAdvertisingConsent();
  const path = usePathname();
  const [ready, setReady] = useState(false);
  const [editing, setEditing] = useState(false);
  const lastPath = useRef("");
  const publicPage = !path.startsWith("/pedido/");

  useEffect(() => {
    if (!ready) return;
    const allowed = choice === "accepted" && publicPage;
    fbq()?.("consent", allowed ? "grant" : "revoke");
    if (!allowed || lastPath.current === path) return;
    lastPath.current = path;
    fbq()?.("trackSingle", META_PIXEL_ID, "PageView");
    const productId = path.match(/^\/produto\/(\d+)(?:-|$)/)?.[1];
    if (productId) fbq()?.("trackSingle", META_PIXEL_ID, "ViewContent", {
      content_ids: [productId], content_type: "product"
    });
  }, [choice, path, publicPage, ready]);

  return (
    <>
      {choice === "accepted" && publicPage && <Script id="fase-teen-meta-pixel" strategy="afterInteractive" onReady={() => setReady(true)}>{pixelBootstrap}</Script>}
      {choice === "undecided" || editing ? (
        <aside className="shipping-location-prompt cookie-banner" aria-label="Cookies de publicidade">
          <p>Utilizamos cookies essenciais para o funcionamento do site e, com a sua permissão, cookies de análise e publicidade para melhorar sua experiência. Saiba mais em nossa <a className="text-link" href="/institucional/privacidade">Política de Privacidade</a></p>
          <button type="button" className="btn btn-light small-btn" onClick={() => { setConsent("accepted"); setEditing(false); }}>Aceitar cookies</button>
          <button type="button" className="btn btn-light small-btn" onClick={() => { setConsent("declined"); setEditing(false); }}>Recusar cookies</button>
        </aside>
      ) : choice && choice !== "unavailable" ? (
        <button type="button" className="footer-cookie-preferences" onClick={() => setEditing(true)}>Preferências de cookies</button>
      ) : null}
    </>
  );
}

export function MetaPurchase({ code, total }: { code: string; total: number }) {
  const choice = useAdvertisingConsent();
  const [enabled, setEnabled] = useState(false);
  const key = `fase-teen:meta-purchase:${code}`;

  useEffect(() => {
    if (choice !== "accepted") return;
    try { setEnabled(!localStorage.getItem(key)); }
    catch { /* Sem armazenamento, evitamos conversões repetidas. */ }
  }, [choice, key]);

  if (!enabled || choice !== "accepted" || !/^\d{6}$/.test(code) || !Number.isFinite(total) || total <= 0) return null;
  return (
    <iframe hidden title="Medição de compra" sandbox="allow-scripts" referrerPolicy="no-referrer"
      src={`/medicao-meta?pedido=${code}&valor=${total.toFixed(2)}`}
      onLoad={() => { try { localStorage.setItem(key, "1"); } catch { /* Deduplicação pelo ID do evento. */ } }}
    />
  );
}
