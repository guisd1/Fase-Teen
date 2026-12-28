import type { OrderRow } from "@/db/schema";
import type { LabelSender } from "@/db/settings";
import type { LabelPackage } from "./shipping-quote";

const api = "https://api.correios.com.br";
const path = "/prepostagem/v1/prepostagens";
const digits = (s: string) => s.replace(/\D/g, "");
const card = () => process.env.CORREIOS_CARTAO?.trim();
function services() {
  return [["PAC", process.env.CORREIOS_PAC], ["SEDEX", process.env.CORREIOS_SEDEX]]
    .map(([name, code]) => ({ name: name!, code: code?.trim() || "" }))
    .filter(s => /^\d{5}$/.test(s.code));
}
export function correiosReady() {
  return Boolean(process.env.CORREIOS_USUARIO?.trim() && process.env.CORREIOS_CODIGO_API?.trim()
    && /^\d{10}$/.test(card() || "") && services().length);
}
export function directEnabled() {
  return correiosReady() && process.env.CORREIOS_ATIVO === "true";
}

let cached: { value: string; until: number } | undefined;
let pending: Promise<string> | undefined;
async function authenticate() {
  if (!correiosReady()) throw new Error("Confira as credenciais e serviços dos Correios.");
  const basic = Buffer.from(process.env.CORREIOS_USUARIO!.trim() + ":" + process.env.CORREIOS_CODIGO_API!.trim()).toString("base64");
  const response = await fetch(api + "/token/v1/autentica/cartaopostagem", {
    method: "POST", headers: { Authorization: "Basic " + basic, "Content-Type": "application/json" },
    body: JSON.stringify({ numero: card() }), signal: AbortSignal.timeout(3500), cache: "no-store", redirect: "error"
  });
  if (!response.ok) throw new Error("Correios recusaram a autenticação (" + response.status + ").");
  const { token } = await response.json();
  if (!token || typeof token !== "string") throw new Error("Token dos Correios ausente.");
  cached = { value: token, until: Date.now() + 10 * 60000 };
  return token;
}
async function request(route: string, body?: unknown) {
  const token = cached && cached.until > Date.now() ? cached.value :
    await (pending ??= authenticate().finally(() => { pending = undefined; }));
  const response = await fetch(api + route, {
    method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(body ? 12000 : 4000)
  });
  if (response.status === 401) cached = undefined;
  if (!response.ok) throw new Error("Correios retornaram HTTP " + response.status + ". Confira o contrato e os dados do envio.");
  return response;
}

type ParcelItem = Record<keyof LabelPackage, number | null> & { quantity: number };
export async function directQuotes(origin: string, destination: string, items: ParcelItem[], test = false) {
  if ((!test && !directEnabled()) || !correiosReady() || !items.length) return [];
  // Um pacote de roupas empilhadas. Usa a mesma caixa na pré-postagem.
  const box = {
    width: Math.max(10, ...items.map(i => Math.ceil(Number(i.width)))),
    length: Math.max(15, ...items.map(i => Math.ceil(Number(i.length)))),
    height: Math.max(1, Math.ceil(items.reduce((n,i) => n + Number(i.height)*i.quantity, 0))),
    weight: Math.ceil(items.reduce((n,i) => n + Number(i.weight)*i.quantity, 0)*1000)/1000
  };
  if (box.weight > 30 || Math.max(box.width,box.length,box.height)>100 || box.width+box.height+box.length>200) return [];
  const cep = new URLSearchParams({ cepOrigem: origin, cepDestino: destination });
  const size = new URLSearchParams({ psObjeto: String(Math.round(box.weight*1000)), tpObjeto: "2",
    comprimento: String(box.length), largura: String(box.width), altura: String(box.height) });
  const results = await Promise.allSettled(services().map(async ({name,code}) => {
    const [price,days] = await Promise.all([
      request("/preco/v1/nacional/"+code+"?"+cep+"&"+size).then(r=>r.json()),
      request("/prazo/v1/nacional/"+code+"?"+cep).then(r=>r.json())
    ]);
    const amount = Number(String(price.pcFinal).replace(",", "."));
    const time = Number(days.prazoEntrega);
    if (!Number.isFinite(amount) || amount<=0 || !Number.isInteger(time) || time<1) throw new Error("Cotação incompleta.");
    return { id:"correios-"+code, company:{name:"Correios"}, name, price:amount, delivery_time:time,
      packages:[{dimensions:box,weight:box.weight}] };
  }));
  return results.flatMap(r=>r.status==="fulfilled" ? [r.value] : []);
}

export async function prePost(order: OrderRow, sender: LabelSender, cpf: string, id: string, box: LabelPackage, invoice: string) {
  const a = order.address!;
  const code = services().find(s=>"correios-"+s.code===id)?.code;
  if (!directEnabled() || !code) throw new Error("Serviço dos Correios desativado.");
  const address = (p: typeof a | LabelSender) => ({
    cep: digits("cep" in p ? p.cep : p.postalCode), logradouro:p.address, numero:p.number || "S/N",
    complemento:p.complement || undefined, bairro:p.district, cidade:p.city, uf:p.state.toUpperCase()
  });
  const response = await request(path, {
    numeroCartaoPostagem:card(), codigoServico:code, chaveNFe:invoice, numeroNotaFiscal:String(Number(invoice.slice(25,34))),
    remetente:{nome:sender.name, cpfCnpj:digits(sender.document), email:sender.email, endereco:address(sender)},
    destinatario:{nome:order.customerName, cpfCnpj:cpf, email:order.customerEmail || undefined, endereco:address(a)},
    pesoInformado:String(Math.round(box.weight*1000)), codigoFormatoObjetoInformado:"2",
    alturaInformada:String(box.height), larguraInformada:String(box.width), comprimentoInformado:String(box.length),
    modalidadePagamento:"1", cienteObjetoNaoProibido:"1", observacao:"Pedido "+order.code
  });
  const data = await response.json();
  if (!data.id) throw new Error("Pré-postagem sem identificador. Confira no portal dos Correios.");
  return { id:String(data.id), tracking:data.codigoObjeto || null };
}

export async function labelPdf(id: string) {
  const receipt = await (await request(path+"/rotulo/assincrono/pdf", {
    idsPrePostagem:[id], tipoRotulo:"P", formatoRotulo:"ET"
  })).json();
  const key = receipt.idRecibo || receipt.recibo;
  if (!key) throw new Error("Recibo de impressão ausente.");
  for (let i=0;i<5;i++) {
    await new Promise(resolve=>setTimeout(resolve,1000));
    const r = await request(path+"/rotulo/download/assincrono/"+encodeURIComponent(key));
    if (r.status===202 || r.status===204) continue;
    const bytes = r.headers.get("content-type")?.includes("json")
      ? Buffer.from((await r.json()).dados || "", "base64") : Buffer.from(await r.arrayBuffer());
    if (bytes.subarray(0,5).toString()==="%PDF-") return "data:application/pdf;base64,"+bytes.toString("base64");
  }
  throw new Error("PDF em processamento. Tente imprimir novamente em instantes.");
}

export async function postalStatus(id:string, tracking:string|null, status:string) {
  if (!tracking) {
    const info = await (await request(path+"/"+encodeURIComponent(id))).json();
    tracking = info.codigoObjeto || null;
  }
  if (!tracking) return { tracking, status };
  const data = await (await request("/srorastro/v1/objetos/"+encodeURIComponent(tracking)+"?resultado=T")).json();
  const events: { codigo:string; tipo:string }[] = data.objetos?.[0]?.eventos || [];
  if (events.some(e=>e.codigo==="BDE" && e.tipo==="01")) status="delivered";
  else if (status!=="delivered" && events.some(e=>e.codigo==="PO")) status="posted";
  return {tracking,status};
}
