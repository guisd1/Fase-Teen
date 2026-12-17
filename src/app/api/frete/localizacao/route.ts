import { rateLimited } from "@/lib/redis";

const reply = (status: number, body: object) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  if (!key) return reply(503, { error: "Informe o CEP para calcular o frete." });
  if (await rateLimited(request, "cep-localizacao", 6, 60 * 60, true)) {
    return reply(429, { error: "Digite seu CEP para calcular o frete." });
  }

  const data = await request.json().catch(() => null);
  const { latitude, longitude } = data ?? {};
  if (typeof latitude !== "number" || typeof longitude !== "number" ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return reply(400, { error: "Localização indisponível. Digite seu CEP." });
  }

  const url = new URL("https://api.geoapify.com/v1/geocode/reverse");
  url.search = new URLSearchParams({
    lat: latitude.toFixed(4), lon: longitude.toFixed(4), format: "json", limit: "1", apiKey: key
  }).toString();
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!response.ok) return reply(502, { error: "Não foi possível consultar a localização. Digite seu CEP." });
    const result = (await response.json())?.results?.[0];
    const cep = String(result?.postcode ?? "").replace(/\D/g, "");
    if (result?.country_code !== "br" || !/^\d{8}$/.test(cep)) {
      return reply(404, { error: "Não encontramos um CEP para essa localização. Digite seu CEP." });
    }
    return reply(200, { cep });
  } catch {
    return reply(502, { error: "Não foi possível consultar a localização. Digite seu CEP." });
  }
}
