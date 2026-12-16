import type { Metadata } from "next";
import NotFoundPage from "@/components/NotFoundPage";

export const metadata: Metadata = { title: "Pedido não encontrado" };

export default function OrderNotFound() {
  return <NotFoundPage order />;
}
