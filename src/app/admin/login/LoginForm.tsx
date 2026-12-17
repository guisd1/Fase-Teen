"use client";

import { useActionState } from "react";
import { login } from "../actions";

export default function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  if (state?.awaitingCode) {
    return (
      <form action={action} className="admin-form">
        <p>Digite o código de 8 dígitos enviado aos e-mails autorizados.</p>
        <label>Código de confirmação
          <input name="code" required inputMode="numeric" pattern="[0-9]{8}" maxLength={8} autoComplete="one-time-code" autoFocus />
        </label>
        {state.error && <p className="admin-error" role="alert">{state.error}</p>}
        <button className="btn btn-dark full" type="submit" disabled={pending}>{pending ? "Confirmando..." : "Confirmar acesso"}</button>
        <a href="/admin/login">Solicitar novo código</a>
      </form>
    );
  }
  return (
    <form action={action} className="admin-form">
      <label>E-mail
        <input name="email" type="email" required autoComplete="username" autoFocus={!state} defaultValue={state?.email} key={state?.email} />
      </label>
      <label>Senha
        <input name="password" type="password" required autoComplete="current-password" autoFocus={Boolean(state)} />
      </label>
      {state?.error && <p className="admin-error">{state.error}</p>}
      <button className="btn btn-dark full" type="submit" disabled={pending}>{pending ? "Entrando..." : "Entrar"}</button>
    </form>
  );
}
