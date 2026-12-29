import type { Metadata } from "next";
import { getStore } from "@/stores";
import OrderLookup from "@/components/OrderLookup";
import { whatsappUrl } from "@/lib/whatsapp";

export function generateMetadata(): Metadata {
  return { title: `Acompanhar pedido | ${getStore().name}` };
}

export default function TrackOrderPage() {
  const store = getStore();
  return (
    <main className="institutional order-lookup-page">
      <h1>Acompanhar pedido</h1>
      <p>Consulte com o número do pedido ou receba os links de acompanhamento por e-mail usando o CPF da compra.</p>
      <OrderLookup />
      <p className="order-lookup-help">
        Não encontrou o número do pedido? Busque pelo CPF e pelo e-mail da compra. Se precisar, <a href={whatsappUrl(store)} target="_blank" rel="noopener">fale com a gente no WhatsApp</a>.
      </p>
    </main>
  );
}
