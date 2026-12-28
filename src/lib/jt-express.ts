import { createHash } from "node:crypto";
import { getStore } from "@/stores";

const endpoint = "https://openapi.jtjms-br.com/webopenplatformapi/api/";
export const JT_DIRECT = "jt-direct-ez";

function config() {
  const apiAccount = process.env.JT_API_ACCOUNT?.trim();
  const privateKey = process.env.JT_PRIVATE_KEY?.trim();
  const customerCode = process.env.JT_CUSTOMER_CODE?.trim();
  const password = process.env.JT_API_PASSWORD?.trim();
  if (getStore().id !== "fase-teen" || !apiAccount || !privateKey || !customerCode || !password) return null;
  return { apiAccount, privateKey, customerCode, password };
}

export const jtReady = () => Boolean(config());
export const jtEnabled = () => jtReady() && process.env.JT_ATIVO === "true";

// Formato de assinatura exigido pela OpenAPI da J&T Brasil.
const sign = (text: string) => createHash("md5").update(text, "utf8").digest("base64");

async function request(route: string, fields: Record<string, string>, quote = false) {
  const auth = config();
  if (!auth) throw new Error("Configure as credenciais da J&T.");
  const { apiAccount, privateKey, customerCode, password } = auth;
  const digest = quote ? sign(customerCode + createHash("md5").update(password + "jadada236t2")
    .digest("hex").toUpperCase() + privateKey) : undefined;
  const bizContent = JSON.stringify({ customerCode, digest, ...fields });
  const response = await fetch(endpoint + route, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: {
      apiAccount, digest: sign(bizContent + privateKey), timestamp: String(Date.now()),
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ bizContent }).toString()
  });
  if (!response.ok) throw new Error("J&T indisponível.");
  const result = await response.json();
  if (String(result?.code) !== "1" || !result.data) throw new Error("Consulta recusada pela J&T.");
  return result.data;
}

type Item = { weight: number | null; insurance_value: number; quantity: number };

export async function jtQuotes(origin: string, destination: string, items: Item[], test = false) {
  if (!(test ? jtReady() : jtEnabled()) || !items.length) return [];
  if (![origin, destination].every(cep => /^\d{8}$/.test(cep))) return [];
  if (items.some(i => !Number.isInteger(i.quantity) || i.quantity < 1 || !(Number(i.weight) > 0)
    || !Number.isFinite(i.insurance_value) || i.insurance_value < 0)) return [];
  const grams = items.reduce((sum,i) => sum + Math.round(Number(i.weight)*1000)*i.quantity, 0);
  const cents = items.reduce((sum,i) => sum + Math.round(i.insurance_value*100)*i.quantity, 0);
  if (grams < 10 || grams > 30000 || cents <= 0) return [];
  const data = await request("spmComCost/getComCostAndTime", {
    productTypeCode: "EZ", destinationZipCode: destination, originZipCode: origin,
    weight: String(grams / 1000), insuredAmount: (cents / 100).toFixed(2)
  }, true);
  const cost = Number(data.cost);
  const total = Number(data.riskPremiumWaybillFee);
  const days = Number(data.aging);
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(total) || total < cost ||
      !Number.isInteger(days) || days < 1) return [];
  return [{ id: JT_DIRECT, company: {name:"J&T Express"}, name:"Standard", price: total, delivery_time: days }];
}

type Event = { scanTime: string; scanType: string };
export async function jtTracking(code: string) {
  if (!/^[A-Za-z0-9]{6,35}$/.test(code)) return null;
  const data = await request("logistics/trace", { billCodes: code, lang: "pt" });
  const parcel = Array.isArray(data) && data.find(p => String(p?.billCode) === code);
  if (!Array.isArray(parcel?.details)) return null;
  const latest = parcel.details.filter((e: Event) =>
    typeof e?.scanTime === "string" && typeof e.scanType === "string"
  ).sort((a: Event,b: Event) => b.scanTime.localeCompare(a.scanTime))[0];
  return latest ? latest.scanType + " · " + latest.scanTime : null;
}
