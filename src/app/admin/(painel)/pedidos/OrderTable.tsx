"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import type { OrderSelection } from "@/db/orders";
import { deleteSelectedOrders } from "../../actions";

type Row = { selection: OrderSelection; name: string; total: string; cells: ReactNode };
type Summary = Omit<Row, "cells">;

export default function OrderTable({ rows }: { rows: Row[] }) {
  const [selected, setSelected] = useState(new Set<number>());
  const [review, setReview] = useState<Summary[]>([]);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const checked = rows.filter(row => selected.has(row.selection.id));
  const count = checked.length;

  function toggle(id: number) {
    setMessage("");
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function confirmDeletion() {
    if (pending || !review.length) return;
    startTransition(async () => {
      try {
        const result = await deleteSelectedOrders(review.map(row => row.selection));
        setMessage(result.error ?? (review.length === 1 ? "Pedido excluído." : `${review.length} pedidos excluídos.`));
        setSelected(new Set());
      } catch {
        setMessage("Não foi possível confirmar a exclusão. Atualize a lista antes de tentar novamente.");
      } finally {
        dialog.current?.close();
      }
    });
  }

  return (
    <>
      <div className="admin-row order-selection">
        <label className="admin-check">
          <input type="checkbox" checked={count === rows.length}
            ref={input => { if (input) input.indeterminate = count > 0 && count < rows.length; }}
            onChange={event => {
              setMessage("");
              setSelected(new Set(event.target.checked ? rows.map(row => row.selection.id) : []));
            }} />
          Selecionar todos da lista
        </label>
        {count > 0 && (
          <button type="button" className="btn btn-light admin-danger" onClick={() => {
            setReview(checked.map(({ selection, name, total }) => ({ selection, name, total })));
            dialog.current?.showModal();
          }}>Excluir selecionados ({count})</button>
        )}
      </div>
      {message && <p role="status" className="admin-alert">{message}</p>}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr><th aria-label="Seleção" /><th>Nº</th><th>Cliente</th><th>Itens</th><th>Total</th><th>Entrega</th><th>Status</th></tr>
          </thead>
          <tbody>
            {rows.map(({ selection, cells }) => (
              <tr key={selection.id} className={selected.has(selection.id) ? "order-selected" : undefined}>
                <td><label className="admin-check">
                  <input type="checkbox" aria-label={`Selecionar pedido ${selection.code}`}
                    checked={selected.has(selection.id)} onChange={() => toggle(selection.id)} />
                </label></td>
                {cells}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dialog className="order-delete-dialog" ref={dialog} aria-labelledby="delete-title"
        onCancel={event => { if (pending) event.preventDefault(); }}>
        <h2 id="delete-title">{review.length === 1 ? "Excluir 1 pedido?" : `Excluir ${review.length} pedidos?`}</h2>
        <p>A exclusão é definitiva. Pagamentos não serão estornados.</p>
        {review.some(row => row.selection.stockApplied) && <p>As peças que tiveram baixa voltarão ao estoque.</p>}
        <ul>
          {review.map(({ selection, name, total }) => (
            <li key={selection.id}>
              <strong>nº {selection.code}</strong> · {name} · {total}
              {selection.paid && <strong className="admin-danger"> · Pago</strong>}
            </li>
          ))}
        </ul>
        <div className="admin-row">
          <button type="button" className="btn btn-light" disabled={pending} onClick={() => dialog.current?.close()}>Cancelar</button>
          <button type="button" className="btn btn-dark admin-danger-solid" disabled={pending} onClick={confirmDeletion}>
            {pending ? "Excluindo…" : "Confirmar exclusão"}
          </button>
        </div>
      </dialog>
    </>
  );
}
