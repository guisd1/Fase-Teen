"use client";

import { useEffect, useState } from "react";
import type { Cart } from "./useCart";
import { formatCep } from "@/lib/format";

export default function ShippingLocationPrompt({ storeId, cart }: { storeId: string; cart: Cart }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const sessionKey = `${storeId}:frete-localizacao`;

  useEffect(() => {
    if (!navigator.geolocation) return;
    try {
      setVisible(!sessionStorage.getItem(sessionKey));
    } catch {
      setVisible(true);
    }
  }, [sessionKey]);

  function rememberChoice() {
    try { sessionStorage.setItem(sessionKey, "1"); } catch { /* armazenamento indisponível */ }
  }

  function locate() {
    setBusy(true);
    rememberChoice();
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const response = await fetch("/api/frete/localizacao", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitude: Number(coords.latitude.toFixed(4)), longitude: Number(coords.longitude.toFixed(4))
          })
        });
        const data = await response.json();
        if (!response.ok || !data.cep) {
          setMessage(data.error || "Digite seu CEP para calcular o frete.");
          return;
        }
        cart.setCep(data.cep);
        setMessage(`CEP sugerido: ${formatCep(data.cep)}. Confira no produto antes de comprar.`);
      } catch {
        setMessage("Não foi possível localizar seu CEP. Digite-o no produto.");
      } finally {
        setBusy(false);
      }
    }, () => {
      setMessage("Você pode digitar seu CEP na página do produto.");
      setBusy(false);
    }, { timeout: 10000, maximumAge: 300000 });
  }

  if (!visible || (cart.cep && !message)) return null;
  return (
    <aside className="shipping-location-prompt" aria-label="Localização para o frete">
      {message ? <p role="status">{message}</p> : (
        <>
          <p>Quer ver o frete ao abrir um produto? Use sua localização para sugerir o CEP.</p>
          <button className="btn btn-light small-btn" type="button" onClick={locate} disabled={busy}>
            {busy ? "Buscando CEP..." : "Usar minha localização"}
          </button>
        </>
      )}
      <button className="text-link" type="button" onClick={() => { rememberChoice(); setVisible(false); }}>
        {message ? "Fechar" : "Agora não"}
      </button>
      <small>Localização por <a href="https://www.geoapify.com/">Geoapify</a> e <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>.</small>
    </aside>
  );
}
