"use client";

import { useState, useTransition } from "react";
import { saveStock } from "@/app/admin/actions";
import type { ProductSize } from "@/db/schema";
import StockFields from "./StockFields";

export interface StockRow { id: number; name: string; reference: string | null; image: string | null; colors: string[]; sizes: ProductSize[] }

/** Estoque de todos os produtos numa tela só. */
export default function StockEditor({ initial }: { initial: StockRow[] }) {
  const [rows, setRows] = useState(initial);
  const [changed, setChanged] = useState(new Map<number, Set<string>>());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, start] = useTransition();

  const set = (id: number, value: ProductSize) => {
    setRows(r => r.map(p => p.id !== id ? p : {
      ...p,
      sizes: p.sizes.map(s => s.size === value.size ? value : s)
    }));
    setChanged(c => new Map(c).set(id, new Set(c.get(id)).add(value.size)));
    setMessage(null);
  };
  const save = () => start(async () => {
    const changes = rows.filter(p => changed.has(p.id)).map(p => ({ id: p.id, sizes: p.sizes.filter(s => changed.get(p.id)?.has(s.size)) }));
    try {
      const r = await saveStock(changes);
      if (r.error) setMessage({ ok: false, text: r.error });
      else { setChanged(new Map()); setMessage({ ok: true, text: "Estoque salvo!" }); }
    } catch {
      setMessage({ ok: false, text: "Não foi possível salvar o estoque. Tente novamente." });
    }
  });

  return (
    <>
      <div className="admin-table-wrap">
        <table className="admin-table admin-stock">
          <thead><tr><th>Produto</th><th>Estoque por tamanho e cor</th><th>Total</th></tr></thead>
          <tbody>
            {rows.map(p => (
              <tr key={p.id} className={changed.has(p.id) ? "is-changed" : ""}>
                <td>
                  <div className="admin-report-product">
                    {p.image ? <img src={p.image} alt="" /> : <span />}
                    <div><strong>{p.name}</strong>{p.reference && <small>Ref. {p.reference}</small>}</div>
                  </div>
                </td>
                <td>
                  <div className="admin-stock-sizes">
                    {p.sizes.map(s => (
                      <StockFields key={s.size} size={s} colors={p.colors} disabled={saving} onChange={value => set(p.id, value)} />
                    ))}
                  </div>
                </td>
                <td>{p.sizes.reduce((n, s) => n + s.stock, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-save-bar">
        {message && <span className={message.ok ? "admin-ok" : "admin-error"}>{message.text}</span>}
        <button className="btn btn-dark" type="button" onClick={save} disabled={saving || changed.size === 0}>
          {saving ? "Salvando..." : changed.size ? `Salvar estoque (${changed.size} produto${changed.size > 1 ? "s" : ""})` : "Nada alterado"}
        </button>
      </div>
    </>
  );
}
