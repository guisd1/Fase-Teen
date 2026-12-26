"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { PaymentPart } from "@/db/schema";
import { money } from "@/lib/format";
import { renewLink } from "@/app/admin/(painel)/pedidos/novo/links";

export default function OrderLinks({parts,adminId,share}: {parts:PaymentPart[];adminId?:number;share?:string}) {
  const router = useRouter();
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const received = parts.filter(p=>p.status==="paid").reduce((sum,p)=>sum+p.cents,0);
  const due = parts.reduce((sum,p)=>sum+p.cents,0)-received;
  const open = parts.some(p=>p.status==="open");
  useEffect(()=>{
    if ((!open && !(due && received)) || busy) return;
    const timer=setInterval(()=>{if(!document.hidden) router.refresh();},15000);
    return ()=>clearInterval(timer);
  },[router,open,busy,due,received]);
  async function copy(url:string) {
    try {await navigator.clipboard.writeText(url);setMessage("Link copiado.");}
    catch {setMessage(url);}
  }
  async function renew(id:string) {
    if (!adminId) return;
    setBusy(true);
    try {
      if (!await renewLink(adminId,id)) setMessage("Confira o status do pedido antes de tentar novamente.");
      else setMessage("Novo link disponível.");
      router.refresh();
    } catch {setMessage("Confira o pedido antes de tentar novamente.");} finally {setBusy(false);}
  }
  return <section style={{textAlign:"left",overflowWrap:"anywhere",marginBlock:20}}>
    <h2>Pagamentos do pedido</h2>
    <p>Recebido <strong>{money(received/100)}</strong> • Falta <strong>{money(due/100)}</strong></p>
    {adminId && share && open && <button className="btn btn-dark" onClick={()=>copy(share)}>Copiar link com todos os pagamentos</button>}
    <p role="status">{message}</p>
    {parts.map((p,i)=><div key={p.id} style={{padding:16,marginBlock:12,border:"1px solid var(--line)",borderRadius:16}}>
      <strong>{i+1}. {p.method==="pix"?"Pix":"Cartão"} • {money(p.cents/100)}</strong>
      <p>{p.label}</p>
      {p.status==="paid" ? <strong style={{color:"#177343"}}>Pago</strong> :
       p.status==="expired" ? <><strong>Encerrado</strong> {adminId && received>0 ?
         <button disabled={busy} className="btn btn-light" onClick={()=>renew(p.id)}>Gerar novo link</button> :
         <p>Fale com a loja para continuar.</p>}</> :
       <>
         <p>Válido até {new Date(p.expires).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",timeZone:"America/Sao_Paulo"})} (Brasília)</p>
         {adminId ? <button className="btn btn-light" onClick={()=>copy(p.url)}>Copiar este link</button> :
          <a className="btn btn-dark" href={p.url}>Pagar {money(p.cents/100)}</a>}
       </>}
    </div>)}
  </section>;
}
