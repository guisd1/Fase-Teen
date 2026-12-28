import JtShipment from "@/components/admin/JtShipment";
import { JT_DIRECT } from "@/lib/jt-express";
import OrderLinks from "@/components/OrderLinks";
import Link from "next/link";
import { notFound } from "next/navigation";
import { adminGetOrder, isOpenPayment } from "@/db/orders";
import { getStore } from "@/stores";
import { formatCep, money } from "@/lib/format";
import { STATUS_LABELS } from "@/lib/order-status";
import { customerWhatsapp, statusMessage, orderTracking } from "@/lib/order-messages";
import { paymentMethodLabel, paymentSummary } from "@/lib/payment-labels";
import { SOURCE_LABELS } from "@/lib/traffic-source";
import OrderStatusPanel from "@/components/admin/OrderStatusPanel";
import DeleteButton from "@/components/admin/DeleteButton";
import LabelPanel from "@/components/admin/LabelPanel";
import { getLabelSender } from "@/db/settings";
import { formatCpf } from "@/lib/cpf";
import { deleteOrder, saveOrderNotes } from "../../../actions";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const order = Number.isInteger(id) ? await adminGetOrder(id) : null;
  if (!order) notFound();
  const store = getStore();
  const tracking = orderTracking(order);
  const phone = customerWhatsapp(order.customerPhone);
  const notifyUrl = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(statusMessage(store, order))}` : null;
  const payment = order.archived ? { label: "Prazo encerrado", ok: false } : paymentSummary(order);
  const a = order.address;
  const s = order.shipping;
  const sender = order.deliveryMode === "delivery" ? await getLabelSender() : null;

  return (
    <>
      <div className="admin-head">
        <div>
          <p><Link href="/admin/pedidos">← Pedidos</Link></p>
          <h1>Pedido nº {order.code}</h1>
          <p>
            {order.createdAt.toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short", timeZone: "America/Sao_Paulo" })}
            {" • "}<span className={`admin-status status-${order.status}`}>{order.archived ? "Arquivado" : STATUS_LABELS[order.status]}</span>
          </p>
        </div>
        {!isOpenPayment(order) && <DeleteButton
          action={deleteOrder.bind(null, order.id)}
          label="Excluir pedido"
          warning={order.stockApplied ? "Excluir? O estoque deste pedido volta para os produtos." : "Excluir este pedido de vez?"}
        />}
      </div>

      {order.paymentData?.stockConflict && <p role="alert">Pagamento recebido sem estoque disponível. Confira o pedido antes de enviar.</p>}
      {order.paymentData?.pendingMail?.length ? <p>Confirmação por e-mail pendente.</p> : null}
      {order.archived ? <p>Prazo de pagamento encerrado. Pedido arquivado sem confirmação de pagamento.</p> : isOpenPayment(order) ? <p>Pagamento em aberto. {order.paymentData?.reservedUntil && "Estoque reservado até a confirmação ou encerramento da cobrança."}</p> : <OrderStatusPanel id={order.id} status={order.status} notifyUrl={notifyUrl} />}

      <section className="admin-card">
        <h2>Itens</h2>
        <div className="admin-table-wrap admin-table-plain">
          <table className="admin-table">
            <thead><tr><th>Produto</th><th>Tamanho</th><th>Cor</th><th>Qtd.</th><th>Preço</th><th>Total</th></tr></thead>
            <tbody>
              {order.items.map((i, idx) => (
                <tr key={idx}>
                  <td><Link href={`/admin/produtos/${i.productId}`}><strong>{i.name}</strong></Link>{i.reference && <small>Ref.: {i.reference}</small>}</td>
                  <td>{i.size || "—"}{i.preorder && <small>Pré-venda · até 7 dias úteis</small>}</td>
                  <td>{i.color || "—"}</td>
                  <td>{i.qty}</td>
                  <td>{i.giftOriginalPrice !== undefined ? "Brinde" : money(i.price)}</td>
                  <td>{money(i.price * i.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="admin-totals">
          <dt>Subtotal</dt><dd>{money(order.subtotal)}</dd>
          {order.discount > 0 && <><dt>Desconto{order.couponCode ? ` (${order.couponCode})` : ""}</dt><dd>− {money(order.discount)}</dd></>}
          {order.paymentDiscount > 0 && <><dt>Desconto do Pix</dt><dd>− {money(order.paymentDiscount)}</dd></>}
          <dt>Frete</dt><dd>{money(order.freight)}</dd>
          <dt><strong>Total</strong></dt><dd><strong>{money(order.total)}</strong></dd>
        </dl>
      </section>

      <div className="admin-grid-2">
        <section className="admin-card">
          <h2>Pagamento</h2>
          <p>
            <strong>{paymentMethodLabel(order)}</strong>{" "}
            <span className={`admin-status ${payment.ok ? "ok" : ""}`}>{payment.label}</span>
          </p>
          {order.paidAt && <p>Pago em {order.paidAt.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}</p>}
          {order.paymentData?.parts && (isOpenPayment(order) || payment.ok) &&
            <OrderLinks adminId={order.id} parts={order.paymentData.parts} share={new URL("/pedido/"+order.publicToken,store.siteUrl).href} />}
          {order.paymentId && !order.paymentData?.parts && (
            <p className="admin-hint">
              {order.paymentData?.provider === "asaas" ? <>Checkout no Asaas <code>{order.paymentId}</code></> : <>
              Id no Mercado Pago: <code>{order.paymentId}</code> —{" "}
              <a href={`https://www.mercadopago.com.br/activities?q=${order.paymentId}`} target="_blank" rel="noopener">ver no Mercado Pago ↗</a>
              </>}
            </p>
          )}
          {!order.archived && order.paymentMethod !== "split" && order.paymentMethod !== "whatsapp" && !order.paidAt && (
            <p className="admin-hint">Pedido pago online só entra em preparação sozinho quando o serviço de pagamento aprova. Se o cliente não pagar, cancele.</p>
          )}
          <h2 style={{ marginTop: 18 }}>Cliente</h2>
          <p><strong>{order.customerName}</strong></p>
          <p>WhatsApp: {phone ? <a href={`https://wa.me/${phone}`} target="_blank" rel="noopener">{order.customerPhone}</a> : order.customerPhone || "Não informado"}</p>
          {order.customerEmail && <p>E-mail: <a href={`mailto:${order.customerEmail}`}>{order.customerEmail}</a></p>}
          {order.source && <p>Veio de: <strong>{SOURCE_LABELS[order.source] ?? order.source}</strong>{order.campaign ? ` — campanha ${order.campaign}` : ""}</p>}
          {order.notes && <p className="admin-alert">Observações: {order.notes}</p>}
        </section>
        <section className="admin-card">
          <h2>Entrega</h2>
          {order.deliveryMode === "pickup" ? <p>Retirada na loja</p> : (
            <>
              {s && <p><strong>{s.company}{s.service ? ` • ${s.service}` : ""}</strong>{s.deliveryTime ? ` — ${s.deliveryTime} dias úteis` : ""}</p>}
              {a && (
                <p>
                  {a.address}, {a.number}{a.complement ? ` — ${a.complement}` : ""}<br />
                  {a.district} — {a.city}/{a.state}<br />
                  CEP {formatCep(a.cep)}
                </p>
              )}
              {order.customerDocument && <p className="admin-hint">CPF: {formatCpf(order.customerDocument)}</p>}
            </>
          )}
        </section>
      </div>

      {order.deliveryMode === "delivery" && (
        s?.serviceId === JT_DIRECT && (!order.label || order.label.status === "canceled") ? (
          <JtShipment id={id} tracking={tracking?.code} />
        ) : <LabelPanel
          orderId={order.id}
          label={order.label ?? null}
          customerDocument={order.customerDocument ?? null}
          chosenService={s ? [s.company, s.service].filter(Boolean).join(" ") : null}
          freight={order.freight}
          senderReady={Boolean(sender)}
        />
      )}

      <section className="admin-card">
        <h2>Controle interno</h2>
        <form action={saveOrderNotes.bind(null, order.id)}>
          {order.deliveryMode === "delivery" && (
            <label>Código de rastreio
              <input name="trackingCode" defaultValue={tracking?.code ?? ""} placeholder="Ex.: AB123456789BR" />
            </label>
          )}
          {tracking && <p className="admin-hint"><a href={tracking.url} target="_blank" rel="noopener">Acompanhar rastreio ↗</a></p>}
          <label>Anotações (só aparecem aqui)
            <textarea name="adminNotes" rows={3} defaultValue={order.adminNotes ?? ""} placeholder="Forma de pagamento, combinados com o cliente..." />
          </label>
          <button className="btn btn-dark" type="submit">Salvar</button>
        </form>
        <p className="admin-hint" style={{ marginTop: 12 }}>Salve o código de rastreio antes de avisar o cliente sobre o envio: ele vai junto na mensagem.</p>
      </section>
    </>
  );
}
