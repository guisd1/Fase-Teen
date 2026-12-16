"use client";

import { formatCpf } from "@/lib/cpf";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function OrderLookup() {
  const router = useRouter();
  const [mode, setMode] = useState<"number" | "cpf">("number");
  const [cpf, setCpf] = useState("");
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [contact, setContact] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSent(false);
    setLoading(true);
    try {
      const res = await fetch("/api/pedidos/buscar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "cpf" ? { mode, cpf, email } : { code, contact })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && mode === "cpf" && data.sent) {
        setSent(true);
        return;
      }
      if (!res.ok || !data.url) { setError(data.error || "Não foi possível buscar o pedido."); return; }
      router.push(data.url);
    } catch {
      setError("Sem conexão. Tente de novo.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="order-lookup" onSubmit={submit}>
      <label>Como você quer buscar?
        <select value={mode} disabled={loading} onChange={e => {
          setMode(e.target.value === "cpf" ? "cpf" : "number");
          setError("");
          setSent(false);
        }}>
          <option value="number">Pelo número do pedido</option>
          <option value="cpf">Pelo CPF</option>
        </select>
      </label>
      {mode === "cpf" ? (
        <>
          <label>CPF usado na compra
            <input inputMode="numeric" required maxLength={14} value={cpf} onChange={e => setCpf(formatCpf(e.target.value))} placeholder="000.000.000-00" />
          </label>
          <label>E-mail usado na compra
            <input type="email" required autoComplete="email" maxLength={160} value={email} onChange={e => setEmail(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <label>Número do pedido
            <input inputMode="numeric" maxLength={6} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} placeholder="Ex.: 482913" />
          </label>
          <label>E-mail ou telefone usado na compra
            <input required value={contact} onChange={e => setContact(e.target.value)} placeholder="seu@email.com ou (38) 99999-9999" />
          </label>
        </>
      )}
      {error && <p className="order-lookup-error" role="alert">{error}</p>}
      {sent && <p role="status">Se houver pedidos com esses dados, você receberá os links de acompanhamento por e-mail.</p>}
      <button className="btn btn-dark full" type="submit" disabled={loading}>{loading ? "Buscando..." : mode === "cpf" ? "Enviar links por e-mail" : "Ver meu pedido"}</button>
    </form>
  );
}
