import { getStore } from "@/stores";
import { META_PIXEL_ID, pixelBootstrap } from "@/lib/meta-pixel";

export function GET(request: Request) {
  if (getStore().id !== "fase-teen" || request.headers.get("sec-fetch-dest") !== "iframe" || request.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 404 });
  const params = new URL(request.url).searchParams;
  const code = params.get("pedido") ?? "";
  const total = params.get("valor") ?? "";
  if (!/^\d{6}$/.test(code) || !/^\d{1,8}\.\d{2}$/.test(total) || Number(total) <= 0) {
    return new Response(null, { status: 400 });
  }

  const event = JSON.stringify({ value: Number(total), currency: "BRL" });
  const eventId = JSON.stringify({ eventID: "fase-teen-order-" + code });
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Medição de compra</title>
    <script>${pixelBootstrap}fbq('trackSingle','${META_PIXEL_ID}','Purchase',${event},${eventId});</script></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "frame-ancestors 'self'",
      "X-Frame-Options": "SAMEORIGIN",
      "X-Robots-Tag": "noindex"
    }
  });
}
