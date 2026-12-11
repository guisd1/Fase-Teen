"use client";

import { useEffect, useRef, useState } from "react";
import { couponLabel, type CouponRule } from "@/lib/coupon";

export default function FirstVisitCoupon({ storeId, onApply, onApplied, couponStatus }: {
  storeId: string;
  onApply: (code: string) => Promise<boolean>;
  onApplied: () => void;
  couponStatus: string;
}) {
  const [offer, setOffer] = useState<CouponRule | null>(null);
  const [applying, setApplying] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const key = `${storeId}:first-visit-offer`;
    let current = true;
    const timer = window.setTimeout(async () => {
      try {
        if (localStorage.getItem(key)) return;
      } catch { /* O servidor também confere o IP. */ }
      try {
        const response = await fetch("/api/cupom", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ firstVisitOffer: true })
        });
        if (!response.ok || !current) return;
        const coupon: CouponRule | null = await response.json();
        if (!coupon || !current) return;
        try { localStorage.setItem(key, "1"); } catch { /* Sem armazenamento local. */ }
        setOffer(coupon);
      } catch { /* Uma falha ao carregar a oferta não interrompe a visita. */ }
    }, 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [storeId]);

  useEffect(() => {
    if (offer && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [offer]);

  if (!offer) return null;
  return (
    <dialog ref={dialog} className="first-visit-dialog" aria-labelledby="first-visit-title" onClose={() => setOffer(null)}>
      <button type="button" className="modal-close" aria-label="Fechar oferta" onClick={() => dialog.current?.close()}>×</button>
      <h2 id="first-visit-title">Cupom de primeira visita</h2>
      <div className="welcome-coupon">
        <strong>{couponLabel(offer)}</strong>
        <small>{offer.code} · uso único</small>
      </div>
      <button type="button" className="btn btn-dark" disabled={applying} onClick={async () => {
        setApplying(true);
        const applied = await onApply(offer.code);
        setApplying(false);
        if (applied) {
          dialog.current?.close();
          onApplied();
        }
      }}>{applying ? "Aplicando..." : "Usar cupom"}</button>
      {applying || couponStatus ? <p role="status">{couponStatus}</p> : null}
    </dialog>
  );
}
