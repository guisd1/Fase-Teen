import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getProducts } from "@/db/products";
import SaleForm from "./SaleForm";

export default async function NewOrder({ searchParams }: { searchParams: Promise<{ links?: string }> }) {
  await requireAdmin();
  const links = (await searchParams).links === "1";
  const products = await getProducts();
  return <>
    <div className="admin-head">
      <div>
        <Link href="/admin/pedidos">← Pedidos</Link>
        <h1>{links ? "Gerar links de pagamento" : "Criar pedido presencial"}</h1>
        <p>{links ? "Um pedido para retirada na loja, com até 10 links. O estoque fica reservado durante o pagamento." : "Registre uma venda já paga e entregue na loja."}</p>
      </div>
      <Link className="btn btn-light" href={links ? "/admin/pedidos/novo" : "/admin/pedidos/novo?links=1"}>
        {links ? "Registrar venda já paga" : "Gerar links de pagamento"}
      </Link>
    </div>
    <SaleForm key={links ? "links" : "loja"} links={links} products={products.map(({ id, name, reference, sizes, colors, price, pixPrice, images }) =>
      ({ id, name, reference, sizes, colors, price, pixPrice, image: images[0]?.src }))} />
  </>;
}
