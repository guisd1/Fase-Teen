import type { NextConfig } from "next";

/*
  Cabeçalhos de segurança em todas as páginas:
  - frame-ancestors / X-Frame-Options: nenhum outro site pode mostrar a loja ou o
    painel dentro de uma moldura (golpe de "clickjacking").
  - nosniff: o navegador não "adivinha" o tipo de arquivo.
  - Referrer-Policy: outros sites só veem o domínio de onde a pessoa veio.
  - Permissions-Policy: a localização é permitida somente na própria loja.
*/
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" }
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Fotos do Vercel Blob otimizadas (WebP no tamanho da tela). URLs do Blob nunca mudam de conteúdo,
  // então o resultado pode ficar em cache por muito tempo.
  images: {
    remotePatterns: [new URL("https://*.public.blob.vercel-storage.com/**")],
    qualities: [75],
    formats: ["image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 31
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/medicao-meta", headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" }
      ] }
    ];
  },
  // Um endereço só: quem abre o domínio sem "www" vai para o com "www" (o login do
  // painel, os cookies e o Google passam a enxergar um site só).
  async redirects() {
    return ["faseteen.com.br"].map(domain => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: domain }],
      destination: `https://www.${domain}/:path*`,
      permanent: true
    }));
  }
};

export default nextConfig;
