import Link from "next/link";
import { getStore } from "@/stores";
import styles from "./NotFoundPage.module.css";

export default function NotFoundPage({ order = false }: { order?: boolean }) {
  const store = getStore();

  return (
    <main className={styles.page} aria-labelledby="not-found-title">
      <div className={styles.card}>
        {store.logo.icon && (
          <img className={styles.logo} src={store.logo.icon} alt={store.name} width={64} height={64} />
        )}
        <p className={styles.code}>404</p>
        <h1 id="not-found-title">{order ? "Pedido não encontrado" : "Página não encontrada"}</h1>
        <p className={styles.message}>
          {order
            ? "Use o número do pedido ou o CPF da compra para buscar o acompanhamento."
            : "O endereço pode ter mudado. Volte ao início da loja ou encontre seu pedido."}
        </p>
        <div className={styles.actions}>
          <Link className={order ? "btn btn-light" : "btn btn-dark"} href="/">Voltar ao início</Link>
          <Link className={order ? "btn btn-dark" : "btn btn-light"} href="/acompanhar">Buscar meu pedido</Link>
        </div>
      </div>
    </main>
  );
}
