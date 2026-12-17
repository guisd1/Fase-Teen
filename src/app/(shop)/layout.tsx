import type { ReactNode } from "react";
import { getProducts } from "@/db/products";
import { getStore } from "@/stores";
import ShopShell from "@/components/ShopShell";
import { getPaymentProvider } from "@/lib/payment-provider";
import { ASAAS_INSTALLMENTS } from "@/lib/asaas";
import { getPromotions } from "@/db/settings";
// Visitas (Vercel Web Analytics): só na loja, sem cookies. Ative em Analytics no projeto da Vercel.
import { Analytics } from "@vercel/analytics/next";

// Recarrega os produtos do banco no máximo a cada 60 segundos
// (o painel também força a atualização ao salvar um produto).
export const revalidate = 60;

export default async function ShopLayout({ children }: { children: ReactNode }) {
  const base = getStore();
  const provider = getPaymentProvider();
  const store = provider === "asaas" ? { ...base, commerce: { ...base.commerce, installments: ASAAS_INSTALLMENTS, asaasCardMinimumPerInstallment: true, asaasPixInline: true } } : base;
  const [products, promotions] = await Promise.all([getProducts(), getPromotions()]);
  return (
    <>
      <ShopShell store={store} products={products} onlinePayments={Boolean(provider)} promotions={promotions} shippingLocationEnabled={Boolean(process.env.GEOAPIFY_API_KEY?.trim())}>{children}</ShopShell>
      <Analytics />
    </>
  );
}
