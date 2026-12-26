import type { ReactNode } from "react";
import Link from "next/link";
import { getStore } from "@/stores";
import { requireAdmin } from "@/lib/auth";
import { adminOrderCounts } from "@/db/orders";
import { adminCountPendingReviews } from "@/db/reviews";
import { logout } from "../actions";
import OrderNotifier from "@/components/admin/OrderNotifier";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  const store = getStore();
  const [counts, pendingReviews] = await Promise.all([
    adminOrderCounts(),
    adminCountPendingReviews().catch(() => 0)
  ]);
  return (
    <div className="admin-shell">
      <aside className="admin-side">
        <div className="admin-brand">
          <strong>{store.name}</strong>
          <small>Painel</small>
        </div>
        <nav>
          <Link href="/admin">Resumo</Link>
          <Link href="/admin/produtos">Produtos</Link>
          <Link href="/admin/estoque">Estoque</Link>
          <Link href="/admin/inicio">Página inicial</Link>
          <Link href="/admin/integracoes">Integrações</Link>
          <Link href="/admin/pedidos">Pedidos {counts.preparing > 0 && <em title="Pagos em preparação" className="admin-badge admin-badge-orders">{counts.preparing}</em>}</Link>
          <Link href="/admin/carrinhos">Carrinhos abandonados</Link>
          <Link href="/admin/avise-me">Avise-me</Link>
          <Link href="/admin/cupons">Cupons</Link>
          <Link href="/admin/promocoes">Promoções</Link>
          <Link href="/admin/promocoes#brindes">Brindes</Link>
          <Link href="/admin/relatorio">Relatório</Link>
          <Link href="/admin/clientes">Clientes</Link>
          <Link href="/admin/avaliacoes">Avaliações {pendingReviews > 0 && <em className="admin-badge">{pendingReviews}</em>}</Link>
        </nav>
        <div className="admin-side-foot">
          <OrderNotifier preparing={counts.preparing} archived={counts.archived} reconcilePayments={store.id === "fase-teen" && Boolean(process.env.ASAAS_API_KEY?.trim())} />
          <a href="/" target="_blank" rel="noopener">Ver loja ↗</a>
          <form action={logout}><button type="submit">Sair</button></form>
        </div>
      </aside>
      <div className="admin-main">{children}</div>
    </div>
  );
}
