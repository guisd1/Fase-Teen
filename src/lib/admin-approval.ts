import { createHmac, randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { getStore } from "@/stores";
import { getOrderEmailSettings } from "@/db/settings";
import { escapeEmailHtml, sendBrevo, storeRecipients } from "./order-email";
import { getRedis, storeKey } from "./redis";

const COOKIE = "admin_login_challenge";
const EXPIRES_IN = 10 * 60;

export function requiresAdminApproval() {
  return getStore().id === "fase-teen";
}

function codeHash(nonce: string, code: string) {
  return createHmac("sha256", process.env.ADMIN_SESSION_SECRET ?? "").update(nonce + ":" + code).digest("hex");
}

function headerValue(headers: Headers, name: string) {
  const raw = headers.get(name)?.trim().slice(0, 400) ?? "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export async function requestAdminApproval(email: string, headers: Headers) {
  const recipients = [...new Set((process.env.ADMIN_APPROVAL_EMAILS ?? "").split(",").map(value => value.trim()).filter(Boolean))];
  if (!recipients.length || recipients.some(value => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) {
    throw new Error("Destinatários da confirmação de acesso não configurados.");
  }
  const sender = await getOrderEmailSettings();
  const from = sender?.from || sender?.to;
  if (!from) throw new Error("Remetente de vendas indisponível.");

  const store = getStore();
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  const nonce = randomBytes(32).toString("hex");
  const redis = getRedis();
  const key = storeKey(`admin-approval:${nonce}`);
  const location = ["x-vercel-ip-city", "x-vercel-ip-country-region", "x-vercel-ip-country"]
    .map(header => headerValue(headers, header)).filter(Boolean).join(", ");
  const details = [
    ["Conta", email],
    ["Data e hora", new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo" }).format(new Date())],
    ["Endereço IP", headerValue(headers, "x-vercel-forwarded-for").split(",")[0].trim()],
    ["Localização aproximada pelo IP", location],
    ["Navegador e dispositivo informados", headerValue(headers, "user-agent")],
    ["Plataforma informada", headerValue(headers, "sec-ch-ua-platform")],
    ["Fuso horário estimado", headerValue(headers, "x-vercel-ip-timezone")]
  ];
  const list = details.filter(([, value]) => value)
    .map(([label, value]) => `<li><strong>${label}:</strong> ${escapeEmailHtml(value)}</li>`).join("");
  await redis.set(key, { hash: codeHash(nonce, code), remaining: 5 }, { ex: EXPIRES_IN });
  try {
    await sendBrevo(storeRecipients(recipients), from, `Confirme o acesso ao painel • ${store.name}`,
      `<h2>Confirme o acesso ao painel</h2><p>Código de uso único válido por 10 minutos</p><p><strong>${code}</strong></p>
      <ul>${list}</ul><p>Se você iniciou esse login, digite o código no mesmo navegador. Caso contrário, ignore este e-mail e mantenha o código em sigilo.</p>`);
    (await cookies()).set(COOKIE, nonce, {
      httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/admin/login", maxAge: EXPIRES_IN
    });
  } catch (error) {
    await redis.del(key).catch(() => {});
    throw error;
  }
}

export async function confirmAdminApproval(code: string) {
  const jar = await cookies();
  const nonce = jar.get(COOKIE)?.value;
  if (!nonce || !/^[a-f0-9]{64}$/.test(nonce) || !/^\d{8}$/.test(code)) return false;

  // A comparação, a contagem de tentativas e o consumo são atômicos.
  const accepted = await getRedis().eval<[string], number>(`
    local raw = redis.call("GET", KEYS[1])
    if not raw then return 0 end
    local challenge = cjson.decode(raw)
    if challenge.hash == ARGV[1] then
      redis.call("DEL", KEYS[1])
      return 1
    end
    challenge.remaining = challenge.remaining - 1
    if challenge.remaining <= 0 then
      redis.call("DEL", KEYS[1])
    else
      redis.call("SET", KEYS[1], cjson.encode(challenge), "KEEPTTL")
    end
    return 0
  `, [storeKey(`admin-approval:${nonce}`)], [codeHash(nonce, code)]);
  if (accepted === 1) jar.set(COOKIE, "", { path: "/admin/login", maxAge: 0 });
  return accepted === 1;
}
