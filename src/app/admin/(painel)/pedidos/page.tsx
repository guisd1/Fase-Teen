import Link from "next/link";
import { adminListOrdersForPanel } from "@/db/orders";
import { ORDER_STATUSES, STATUS_LABELS, isOrderStatus } from "@/lib/order-status";
import { money, withRef } from "@/lib/format";
import { paymentMethodLabel, paymentSummary } from "@/lib/payment-labels";
import OrderTable from "./OrderTable";

const dateTime = (d: Date) => d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const query = await searchParams;
  const filter = isOrderStatus(query.status) ? query.status : null;
  const search = normalize(query.q?.trim() ?? "");
  const all = await adminListOrdersForPanel();
  const archived = query.status === "arquivados";
  const physical = query.status === "presencial";
  const archiveCount = all.filter(order => order.archived).length;
  const active = all.filter(order => !order.archived);
  // Busca pelo número do pedido, nome ou telefone do cliente.
  const orders = (archived ? all.filter(order => order.archived) : active).filter(o =>
    (!physical || o.paymentMethod === "store") && (!filter || o.status === filter) &&
    (!search || o.code.includes(search) || normalize(o.customerName).includes(search) ||
      (search.replace(/\D/g, "") && o.customerPhone.replace(/\D/g, "").includes(search.replace(/\D/g, "")))));
  const count = (s: (typeof ORDER_STATUSES)[number]) => active.filter(o => o.status === s).length;

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Pedidos</h1>
          <p>Pix e cartão pelo Asaas reservam estoque durante o pagamento. Pelo WhatsApp, a baixa ocorre na confirmação.</p>
        </div>
        <Link className="btn btn-dark" href="/admin/pedidos/novo">+ Criar pedido</Link>
        <Link className="btn btn-dark" href="/admin/pedidos/novo?links=1">Gerar links de pagamento</Link>
        <a className="btn btn-light" href="/admin/exportar/pedidos">Baixar planilha (Excel)</a>
      </div>

      <form className="admin-search" action="/admin/pedidos">
        {(filter || archived || physical) && <input type="hidden" name="status" value={archived ? "arquivados" : filter ?? ""} />}
        <input name="q" type="search" defaultValue={query.q ?? ""} placeholder="Buscar por nº do pedido, nome ou telefone" />
        <button className="btn btn-dark" type="submit">Buscar</button>
      </form>

      <div className="admin-tabs">
        <Link className={!filter && !archived && !physical ? "active" : ""} href="/admin/pedidos">Todos <em>{active.length}</em></Link>
        <Link className={physical ? "active" : ""} href="/admin/pedidos?status=presencial">Presenciais <em>{active.filter(o => o.paymentMethod === "store").length}</em></Link>
        {ORDER_STATUSES.map(s => (
          <Link key={s} className={filter === s ? "active" : ""} href={`/admin/pedidos?status=${s}`}>
            {STATUS_LABELS[s]} <em>{count(s)}</em>
          </Link>
        ))}
        <Link className={archived ? "active" : ""} href="/admin/pedidos?status=arquivados">Arquivados <em>{archiveCount}</em></Link>
      </div>

      {orders.length === 0 ? (
        <div className="admin-empty">
          <p>{search ? "Nenhum pedido encontrado nesta busca." : archived ? "Nenhum pedido arquivado." : filter ? "Nenhum pedido com este status." :"Nenhum pedido ainda. Eles aparecem aqui quando um cliente finaliza a compra pelo site."}</p>
        </div>
      ) : (
        <OrderTable
          key={JSON.stringify([query.status, search])}
          rows={orders.map(o => ({
            selection: {
              id: o.id, code: o.code, status: o.status, paymentStatus: o.paymentStatus,
              paid: Boolean(o.paidAt), stockApplied: o.stockApplied
            },
            name: o.customerName,
            total: money(o.total),
            cells: (
                <>
                  <td><Link href={`/admin/pedidos/${o.id}`}><strong>nº {o.code}</strong></Link><small>{dateTime(o.createdAt)}</small></td>
                  <td><Link href={`/admin/pedidos/${o.id}`}><strong>{o.customerName}</strong></Link><small>{o.customerPhone}</small></td>
                  <td>{o.items.reduce((s, i) => s + i.qty, 0)} un.<small>{o.items.map(i => withRef(i.name, i.reference)).join(", ").slice(0, 60)}</small></td>
                  <td>{money(o.total)}</td>
                  <td>{o.deliveryMode === "pickup" ? "Retirada" : `${o.address?.city ?? ""}/${o.address?.state ?? ""}`}</td>
                  <td>
                    <span className={`admin-status status-${o.status}`}>{o.archived ? "Arquivado" : STATUS_LABELS[o.status]}</span>
                    {o.paymentMethod !== "whatsapp" && <small className={paymentSummary(o).ok ? "admin-paid" : ""}>{o.paymentMethod === "store" || o.paymentMethod === "split" ? paymentMethodLabel(o) : o.paymentMethod === "pix" ? "Pix" : "Cartão"}: {o.archived && o.paymentStatus !== "cancelled" ? "Expirado" : paymentSummary(o).label}</small>}
                  </td>
                </>
            )
          }))}
        />
      )}
    </>
  );
}
