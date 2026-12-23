"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Product } from "@/db/products";
import { money, withRef } from "@/lib/format";
import { stockProblem, variantStock } from "@/lib/stock-check";
import { recordSale, type Method, type Line } from "./sale";

type Piece = Pick<Product, "id" | "name" | "reference" | "colors" | "sizes" | "price" | "pixPrice"> & { image?: string };
const normalize = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function SaleForm({ products }: { products: Piece[] }) {
  const router = useRouter();
  const key = useRef("");
  const [query, search] = useState("");
  const [lines, setLines] = useState<(Line & { rowId:string })[]>([]);
  const [method, setMethod] = useState<Method>("Pix");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const matches = products.filter(p => normalize(withRef(p.name,p.reference)).includes(normalize(query.trim())));
  const total = lines.reduce((sum,i) => sum + i.cents * i.qty, 0);
  const problem = stockProblem(lines.map(i => ({ ...i, productId: i.id })), products);
  const product = (id: number) => products.find(p => p.id === id)!;
  const choices = (p: Piece) => (p.sizes.length ? p.sizes.filter(s => !s.preorder).map(s => s.size) : [""])
    .flatMap(size => (p.colors.length ? p.colors : [""]).map(color => ({size,color,stock:variantStock(p,size,color)})))
    .filter(v => v.stock > 0);
  function change(next: typeof lines) {
    setLines(next);
    setError("");
    setReview(false);
  }
  function add(p: Piece) {
    const [first] = choices(p);
    if (!first) return;
    const price = method === "Crédito" || method === "Débito" ? p.price : p.pixPrice;
    change([...lines,{rowId:crypto.randomUUID(),id:p.id,size:first.size,color:first.color,qty:1,cents:Math.round(price*100)}]);
    search("");
  }
  async function submit(form: FormData) {
    if (busy || !lines.length || problem) return;
    if (!review) { setReview(true); return; }
    setBusy(true);
    try {
      key.current ||= crypto.randomUUID();
      const result = await recordSale({key:key.current, method, lines, name:String(form.get("name") ?? ""),
        phone:String(form.get("phone") ?? ""), notes:String(form.get("notes") ?? "")});
      if (result.id) {
        router.replace("/admin/pedidos/" + result.id);
        return;
      }
      setError(result.error ?? "Confira os dados.");
    } catch {
      setError("Falha de conexão. Confira a lista de pedidos antes de tentar novamente.");
    }
    setBusy(false);
    setReview(false);
  }
  return <form className="admin-form" onSubmit={e => {e.preventDefault(); void submit(new FormData(e.currentTarget));}}>
    <fieldset disabled={busy} inert={review} style={{border:0,padding:0,minWidth:0}}>
      <section className="admin-card">
        <div className="admin-grid-3">
          <label>Pagamento recebido<select value={method} onChange={e => setMethod(e.target.value as Method)}>
            {["Pix","Dinheiro","Crédito","Débito","Outro"].map(m => <option key={m}>{m}</option>)}
          </select></label>
          <label>Cliente (opcional)<input name="name" placeholder="Cliente de balcão" maxLength={120} /></label>
          <label>WhatsApp (opcional)<input name="phone" type="tel" placeholder="DDD e número" /></label>
        </div>
        <label>Observações internas (opcional)<input name="notes" maxLength={1000} /></label>
      </section>
      <section className="admin-card">
        <h2>Adicionar peças</h2>
        <p>Novas peças usam o preço do cartão para crédito e débito, ou o preço Pix nas demais opções. Ajuste o valor de cada peça conforme a venda.</p>
        <label>Buscar produto<input type="search" value={query} onChange={e => search(e.target.value)} placeholder="Nome ou referência" /></label>
        <div style={{maxHeight:235,overflowY:"auto"}}>
          {!matches.length && <p>Nenhum produto encontrado.</p>}
          {matches.map(p => {
            const available = choices(p).length > 0;
            return <div key={p.id} style={{display:"flex",gap:12,alignItems:"center",paddingBlock:8,borderBottom:"1px solid var(--line)"}}>
              {p.image && <img src={p.image} alt="" width={42} height={54} style={{objectFit:"cover",borderRadius:8}} />}
              <strong style={{flex:1}}>{withRef(p.name,p.reference)}</strong>
              <button type="button" className="btn btn-light" disabled={!available} onClick={() => add(p)}>{available ? "+ Adicionar" : "Indisponível"}</button>
            </div>;
          })}
        </div>
      </section>
      {lines.map((line,index) => {
        const p = product(line.id);
        const variants = choices(p);
        const update = (patch: Partial<Line>) => change(lines.map((l,i) => i === index ? {...l,...patch} : l));
        return <section key={line.rowId} className="admin-card">
          <h2>{withRef(p.name,p.reference)}</h2>
          <div className="admin-grid-3">
            <label>Tamanho e cor<select value={variants.findIndex(v => v.size===line.size && v.color===line.color)}
              onChange={e => {const {size,color}=variants[Number(e.target.value)]; update({size,color});}}>
              {variants.map((v,i) => <option key={i} value={i}>{[v.size,v.color].filter(Boolean).join(" • ") || "Único"}{Number.isFinite(v.stock) ? " — " + v.stock + " em estoque" : ""}</option>)}
            </select></label>
            <label>Quantidade<input type="number" required min={1} max={999} value={line.qty || ""} onChange={e => update({qty:Number(e.target.value)})} /></label>
            <label>Valor unitário (R$)<input type="number" required min={0} step="0.01" defaultValue={line.cents/100} onChange={e => update({cents:Math.round(Number(e.target.value)*100)})} /></label>
          </div>
          <button className="btn btn-light" type="button" onClick={() => change(lines.filter((_,i) => i !== index))}>Remover</button> <strong>{money(line.cents*line.qty/100)}</strong>
        </section>;
      })}
    </fieldset>
    <section className="admin-card">
      <h2>Total de {money(total/100)} • {method}</h2>
      {(problem || error) && <p role="alert">{problem || error}</p>}
      {review && <p>Confirme que recebeu o pagamento e entregou as peças. O estoque será atualizado agora.</p>}
      {review && <button type="button" className="btn btn-light" disabled={busy} onClick={() => setReview(false)}>Editar</button>}
      <button type="submit" className="btn btn-dark" disabled={busy || !!problem || total <= 0}>
        {busy ? "Salvando…" : review ? "Confirmar venda" : "Revisar pedido"}
      </button>
    </section>
  </form>;
}
