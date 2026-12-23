import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { getProducts } from "@/db/products";
import SaleForm from "./SaleForm";

export default async function NewOrder() {
  await requireAdmin();
  const products = await getProducts();
  return <>
    <div className="admin-head">
      <div>
        <Link href="/admin/pedidos">← Pedidos</Link>
        <h1>Criar pedido presencial</h1>
        <p>Registre uma venda já paga e entregue na loja.</p>
      </div>
    </div>
    <SaleForm products={products.map(({ id, name, reference, sizes, colors, price, pixPrice, images }) =>
      ({ id, name, reference, sizes, colors, price, pixPrice, image: images[0]?.src }))} />
  </>;
}
