"use client";

import { useState, useTransition } from "react";
import { testCorreiosAction, testJtAction } from "@/app/admin/actions";

export default function ShippingTest({ jt = false }: { jt?: boolean }) {
  const [busy, start] = useTransition();
  const [result, setResult] = useState("");
  return (
    <form action={data => start(async () => {
      try {
        setResult(await (jt ? testJtAction : testCorreiosAction)(String(data.get("cep")).replace(/\D/g, "")));
      } catch {
        setResult("Não foi possível consultar a transportadora agora.");
      }
    })}>
      <p>{jt ? "Teste com 500 g e R$ 150,00 declarados, sem emitir etiqueta." : "Teste com uma caixa de 22 × 16 × 5 cm e 500 g, sem emitir etiqueta."}</p>
      <label>CEP de destino <input name="cep" inputMode="numeric" required pattern="[0-9]{5}-?[0-9]{3}" /></label>
      <button className="btn btn-light" disabled={busy}>{busy ? "Consultando…" : "Testar cotação"}</button>
      <p aria-live="polite">{result}</p>
    </form>
  );
}
