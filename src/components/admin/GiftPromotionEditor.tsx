"use client";

import { useRef, useState } from "react";
import { saveGiftPromotionAction } from "@/app/admin/actions";
import type { GiftPromotion } from "@/lib/promotions";

export default function GiftPromotionEditor({ gifts, products }: {
  gifts: GiftPromotion[];
  products: { id: number; name: string; reference: string | null }[];
}) {
  const [rows, setRows] = useState(() => gifts.length
    ? gifts.map((gift, id) => ({ ...gift, id }))
    : [{ id: 0, productId: 0, minSubtotal: 299 }]);
  const nextId = useRef(rows.length);

  return (
    <form action={saveGiftPromotionAction} className="admin-form" id="brindes">
      <section className="admin-card">
        <h2>Brindes</h2>
        <label className="admin-check">
          <input type="checkbox" name="giftOn" defaultChecked={gifts.length > 0} />
          Adicionar um brinde automaticamente
        </label>
        {rows.map((row, i) => (
          <fieldset className="admin-chart-piece" key={row.id}>
            <legend>Faixa {i + 1}</legend>
            <div className="admin-grid-2">
              <label>Produto do brinde
                <select name="giftProductId" defaultValue={row.productId || ""}>
                  <option value="">Escolha um produto</option>
                  {products.map(p => <option key={p.id} value={p.id}>{p.name}{p.reference ? ` • Ref. ${p.reference}` : ""}</option>)}
                </select>
              </label>
              <label>Valor mínimo em produtos (R$)
                <input name="giftMinimum" inputMode="decimal" placeholder="399,00"
                  defaultValue={row.minSubtotal ? row.minSubtotal.toLocaleString("pt-BR", { useGrouping: false, minimumFractionDigits: 2 }) : ""} />
              </label>
            </div>
            {rows.length > 1 && (
              <button type="button" className="admin-link-btn" onClick={() => setRows(current => current.filter(item => item.id !== row.id))}>Remover faixa {i + 1}</button>
            )}
          </fieldset>
        ))}
        {rows.length < 12 && (
          <button type="button" className="btn btn-light" onClick={() => {
            const id = nextId.current++;
            setRows(current => [...current, { id, productId: 0, minSubtotal: 0 }]);
          }}>+ Adicionar faixa de brinde</button>
        )}
        <p className="admin-hint">O pedido recebe um brinde da maior faixa atingida, conforme o estoque. O valor mínimo usa o subtotal dos produtos no Pix antes do cupom e do frete.</p>
        <button className="btn btn-dark" type="submit">Salvar brindes</button>
      </section>
    </form>
  );
}
