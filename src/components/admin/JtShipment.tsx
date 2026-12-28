"use client";

import { useState, useTransition } from "react";
import { trackJtAction } from "@/app/admin/actions";

export default function JtShipment({id, tracking}: {id: number; tracking?: string}) {
  const [busy, start] = useTransition();
  const [result, setResult] = useState("");
  return (
    <section className="admin-card">
      <h2>J&amp;T Express · Contrato próprio</h2>
      <p>Crie a remessa e imprima a etiqueta no Portal VIP. Para localizar uma etiqueta existente, procure pela chave da NF-e em Gestão de pedidos.</p>
      <p>Salve o código de rastreio em Controle interno para incluí-lo no aviso pelo WhatsApp.</p>
      <div className="label-actions">
        <a className="btn btn-dark" href="https://vip.jtjms-br.com/" target="_blank" rel="noopener noreferrer">Abrir Portal VIP da J&amp;T ↗</a>
        {tracking && <button type="button" className="btn btn-light" disabled={busy}
          onClick={() => start(async () => {
            try { setResult(await trackJtAction(id)); }
            catch { setResult("Tente consultar novamente em instantes."); }
          })}>{busy ? "Consultando…" : "Consultar rastreio"}</button>}
      </div>
      <p aria-live="polite">{result}</p>
    </section>
  );
}
