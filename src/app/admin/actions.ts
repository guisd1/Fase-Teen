"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { rateLimited } from "@/lib/redis";
import { del } from "@vercel/blob";
import { confirmAdminApproval, requestAdminApproval, requiresAdminApproval } from "@/lib/admin-approval";
import { checkCredentials, endSession, requireAdmin, startSession } from "@/lib/auth";
import { disconnectYoutube } from "@/lib/youtube";
import { adminApplyFlashSale, adminCreateProduct, adminDeleteProduct, adminDuplicateProduct, adminGetProduct, adminListProducts, adminSetProductOrder, adminSetStock, adminUpdateProduct, allProductImageUrls } from "@/db/products";
import { adminDeleteOrders, adminSetOrderStatus, adminUpdateOrder, type OrderSelection } from "@/db/orders";
import { adminDeleteReview, adminSetReviewApproved, reviewImagesOf } from "@/db/reviews";
import { adminCreateCoupon, adminDeleteCoupon, adminSetCouponActive, couponCodeExists } from "@/db/coupons";
import { FIRST_VISIT_CODE, isFirstVisitCode, normalizeCode } from "@/lib/coupon";
import { getHomeImages, getPromotions, saveHomeImages, saveLabelSender, saveOrderEmailSettings, savePaymentFees, savePromotions, type HomeImages } from "@/db/settings";
import { sendTestEmail } from "@/lib/order-email";
import { buyLabel, cancelLabel, labelOptions, printLabel, refreshLabel } from "@/lib/labels";
import { deleteAbandonedCart, deleteWaitlist, markCartContacted, markWaitlistNotified } from "@/db/recovery";
import type { FlashSale, Promotions } from "@/lib/promotions";
import { parseFee, priceFromMarkup, type MarkupType } from "@/lib/pricing";
import type { NewProductRow, ProductImage, ProductSize, SizeChart, SizeChartPiece } from "@/db/schema";
import { isOrderStatus, type OrderStatus } from "@/lib/order-status";

// ---- Login ----

export interface LoginState {
  error: string;
  awaitingCode?: boolean;
  /** Devolvido para o formulário não apagar o e-mail digitado. */
  email: string;
}

export async function login(_: LoginState | null, form: FormData): Promise<LoginState> {
  const approvalRequired = requiresAdminApproval();
  if (approvalRequired && form.has("code")) {
    try {
      if (!(await confirmAdminApproval(String(form.get("code") ?? "").trim()))) {
        return { error: "Código inválido ou expirado. Confira o e-mail ou solicite um novo código.", email: "", awaitingCode: true };
      }
    } catch {
      return { error: "A confirmação está temporariamente indisponível. Tente novamente.", email: "", awaitingCode: true };
    }
    await startSession();
    redirect("/admin");
  }
  const requestHeaders = await headers();
  const email = String(form.get("email") || "");
  const password = String(form.get("password") || "");
  // Contra tentativas de senha em massa: no máximo 10 tentativas a cada 15 minutos por internet.
  if (await rateLimited({ headers: requestHeaders }, "admin-login", 10, 15 * 60, approvalRequired)) {
    return { error: "Muitas tentativas de login. Aguarde 15 minutos e tente de novo.", email };
  }
  if (!checkCredentials(email, password)) {
    // Atraso fixo para dificultar tentativas em massa.
    await new Promise(r => setTimeout(r, 800));
    return { error: "E-mail ou senha incorretos.", email };
  }
  if (approvalRequired) {
    try {
      await requestAdminApproval(email.trim().toLowerCase(), requestHeaders);
      return { error: "", email, awaitingCode: true };
    } catch {
      console.error("Não foi possível enviar a confirmação de acesso ao painel.");
      return { error: "Não foi possível enviar o código de acesso. Tente novamente em instantes.", email };
    }
  }
  await startSession();
  redirect("/admin");
}

export async function logout() {
  await endSession();
  redirect("/admin/login");
}

// ---- Produtos ----

export interface ProductInput {
  name: string;
  reference: string;
  category: string;
  description: string;
  composition: string;
  price: string;
  costPrice: string;
  markupType: MarkupType;
  markupValue: string;
  oldPrice: string;
  /** Promoção com data: % e período (AAAA-MM-DDTHH:mm, horário de Brasília). */
  promoPercent: string;
  promoStartsAt: string;
  promoEndsAt: string;
  badge: string;
  featured: boolean;
  active: boolean;
  sizes: ProductSize[];
  sizeChart: SizeChart | null;
  colors: string[];
  images: ProductImage[];
  youtubeUrl: string;
  weightKg: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
}

/** Aceita "89,90", "89.90" e "1.299,90". Vazio vira null. */
function toNumber(value: string, label: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const normalized = v.includes(",") ? v.replace(/\./g, "").replace(",", ".") : v;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} inválido: "${value}".`);
  return n;
}

const text = (v: string) => v.trim() || null;

/** Barra valores que nenhuma transportadora aceita (ex.: peso digitado em gramas). */
function checkPackage(weightKg: number | null, dims: (number | null)[]) {
  if (weightKg !== null && weightKg > 30) {
    throw new Error(`Peso de ${weightKg} kg é alto demais. O campo é em quilos: 450 g = 0,45.`);
  }
  if (dims.some(d => d !== null && d > 105)) {
    throw new Error("Alguma medida passou de 105 cm. As medidas são da embalagem, em centímetros.");
  }
}

/**
 * Preço a receber: com custo e mark-up preenchidos, é calculado aqui (o que o
 * navegador mostrou é só prévia); sem custo, vale o preço digitado.
 */
function pricing(input: ProductInput) {
  const costPrice = toNumber(input.costPrice, "Custo da peça");
  const markupType: MarkupType = input.markupType === "fixed" ? "fixed" : "percent";
  const markupValue = toNumber(input.markupValue, "Mark-up");
  if (costPrice !== null && markupValue !== null) {
    return { costPrice, markupType, markupValue, price: priceFromMarkup(costPrice, markupType, markupValue) };
  }
  return { costPrice, markupType, markupValue, price: toNumber(input.price, "Preço") };
}

/** Limpa a tabela de medidas: tira colunas sem nome e devolve null se não sobrar nenhum valor. */
function cleanSizeChartPiece(chart: SizeChartPiece | null | undefined): SizeChartPiece | null {
  if (!chart) return null;
  const cut = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const keep = chart.columns.map((c, i) => ({ name: cut(c, 30), i })).filter(c => c.name).slice(0, 8);
  const rows = chart.rows
    .map(r => ({ size: cut(r.size, 20), values: keep.map(c => cut(r.values?.[c.i], 20)) }))
    .filter(r => r.size && r.values.some(Boolean))
    .slice(0, 30);
  if (!keep.length || !rows.length) return null;
  const note = cut(chart.note, 200);
  const title = cut(chart.title, 60);
  return { columns: keep.map(c => c.name), rows, ...(note && { note }), ...(title && { title }) };
}

function cleanSizeChart(chart: SizeChart | null): SizeChart | null {
  const first = cleanSizeChartPiece(chart);
  const second = cleanSizeChartPiece(chart?.secondPiece);
  if (!first) return second;
  return second ? { ...first, secondPiece: second } : first;
}

/** Data e hora do formulário (horário de Brasília) ou null. */
const brDateTime = (v: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? new Date(`${v}:00-03:00`) : null);

function promoFields(input: ProductInput) {
  const percent = toNumber(input.promoPercent ?? "", "Desconto da promoção");
  if (percent === null || percent === 0) return { promoPercent: null, promoStartsAt: null, promoEndsAt: null };
  if (percent >= 90) throw new Error("O desconto da promoção vai até 89%.");
  const promoStartsAt = brDateTime(input.promoStartsAt ?? ""), promoEndsAt = brDateTime(input.promoEndsAt ?? "");
  if (promoStartsAt && promoEndsAt && promoEndsAt <= promoStartsAt) throw new Error("O fim da promoção é antes do começo.");
  return { promoPercent: percent, promoStartsAt, promoEndsAt };
}

function cleanStock(size: ProductSize, colors: string[]): ProductSize {
  const quantity = (value: number) => Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  const stock = quantity(size.stock);
  const entry = { size: size.size.trim(), ...(size.preorder === true && { preorder: true }) };
  if (!size.stockByColor || !colors.length) return { ...entry, stock };
  const byColor = size.stockByColor;
  if (!Object.keys(byColor).length && stock) throw new Error(`Informe o estoque por cor do tamanho ${size.size}.`);
  const stockByColor = Object.fromEntries(colors.map(color => [color, quantity(Object.hasOwn(byColor, color) ? byColor[color] : 0)]));
  return { ...entry, stock: Object.values(stockByColor).reduce((sum, value) => sum + value, 0), stockByColor };
}

function toRow(input: ProductInput): NewProductRow {
  const name = input.name.trim();
  if (!name) throw new Error("O nome do produto é obrigatório.");
  const weightKg = toNumber(input.weightKg, "Peso");
  const lengthCm = toNumber(input.lengthCm, "Comprimento");
  const widthCm = toNumber(input.widthCm, "Largura");
  const heightCm = toNumber(input.heightCm, "Altura");
  checkPackage(weightKg, [lengthCm, widthCm, heightCm]);
  const seen = new Set<string>();
  const colors = [...new Set(input.colors.map(c => c.trim()).filter(Boolean))];
  const sizes = input.sizes
    .map(s => cleanStock(s, colors))
    .filter(s => s.size && !seen.has(s.size.toLowerCase()) && seen.add(s.size.toLowerCase()));
  return {
    name,
    reference: text(input.reference),
    category: text(input.category),
    description: input.description.trim(),
    composition: text(input.composition),
    ...pricing(input),
    oldPrice: toNumber(input.oldPrice, "Preço antigo"),
    ...promoFields(input),
    badge: text(input.badge)?.toUpperCase() ?? null,
    featured: input.featured,
    active: input.active,
    sizes,
    sizeChart: cleanSizeChart(input.sizeChart),
    colors,
    // Foto marcada com uma cor que não existe mais volta a valer para todas.
    images: input.images.filter(i => i.src).map(i => ({ src: i.src, color: i.color && colors.includes(i.color) ? i.color : null })),
    youtubeUrl: text(input.youtubeUrl),
    weightKg, lengthCm, widthCm, heightCm
  };
}

/** Apaga do Vercel Blob as fotos que não são mais usadas (economiza o limite de 1 GB). */
async function deleteBlobs(urls: string[]) {
  // Foto ainda usada por outro produto (ex.: uma cópia) ou pela página inicial fica no Blob.
  const [inProducts, home] = await Promise.all([allProductImageUrls(), getHomeImages()]);
  const inUse = new Set([...inProducts, ...home.hero, home.banner, home.about]);
  const blobUrls = urls.filter(u => u.includes(".blob.vercel-storage.com/") && !inUse.has(u));
  if (!blobUrls.length) return;
  try {
    await del(blobUrls);
  } catch (error) {
    console.error("Não foi possível apagar fotos do Blob:", error);
  }
}

function refreshSite() {
  revalidatePath("/", "layout");
}

export async function saveProduct(id: number | null, input: ProductInput): Promise<{ error?: string; id?: number }> {
  await requireAdmin();
  try {
    const row = toRow(input);
    if (id) {
      const before = await adminGetProduct(id);
      if (!before) return { error: "Produto não encontrado." };
      await adminUpdateProduct(id, row);
      const kept = new Set(row.images!.map(i => i.src));
      await deleteBlobs(before.images.map(i => i.src).filter(src => !kept.has(src)));
    } else {
      id = await adminCreateProduct(row);
    }
    refreshSite();
    return { id };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível salvar." };
  }
}

export async function deleteProduct(id: number) {
  await requireAdmin();
  // As avaliações somem junto com o produto (cascade); as fotos delas precisam sair do Blob também.
  const reviewPhotos = await reviewImagesOf(id);
  const removed = await adminDeleteProduct(id);
  if (removed) await deleteBlobs([...removed.images.map(i => i.src), ...reviewPhotos]);
  refreshSite();
  redirect("/admin/produtos");
}

export async function duplicateProduct(id: number) {
  await requireAdmin();
  const newId = await adminDuplicateProduct(id);
  revalidatePath("/admin/produtos");
  redirect(newId ? `/admin/produtos/${newId}?copia=1` : "/admin/produtos");
}

/** Ordem da vitrine (arrastar na lista de produtos). */
export async function saveProductOrder(ids: number[]): Promise<{ error?: string }> {
  await requireAdmin();
  const clean = ids.map(Number).filter(n => Number.isInteger(n) && n > 0);
  if (!clean.length) return { error: "Lista vazia." };
  await adminSetProductOrder(clean);
  refreshSite();
  revalidatePath("/admin/produtos");
  return {};
}

/** Estoque de vários produtos de uma vez (aba Estoque). */
export async function saveStock(changes: { id: number; sizes: ProductSize[] }[]): Promise<{ error?: string }> {
  await requireAdmin();
  const current = new Map((await adminListProducts()).map(p => [p.id, p]));
  const updates = changes.flatMap(c => {
    const p = current.get(Number(c.id));
    if (!p) return [];
    const edits = new Map(c.sizes.map(s => [s.size, s]));
    const sizes = p.sizes.map(s => {
      const edit = edits.get(s.size);
      return edit ? cleanStock({ ...edit, preorder: s.preorder }, p.colors) : s;
    });
    return [{ id: p.id, sizes }];
  });
  await adminSetStock(updates);
  refreshSite();
  revalidatePath("/admin/estoque");
  return {};
}

export async function setProductActive(id: number, active: boolean) {
  await requireAdmin();
  await adminUpdateProduct(id, { active });
  refreshSite();
  revalidatePath("/admin/produtos");
}

// ---- Integrações ----

export async function disconnectYoutubeAction() {
  await requireAdmin();
  await disconnectYoutube();
  revalidatePath("/admin/integracoes");
}

// ---- Pedidos ----

export async function setOrderStatus(id: number, status: OrderStatus): Promise<{ error?: string }> {
  await requireAdmin();
  if (!isOrderStatus(status)) return { error: "Status inválido." };
  try {
    await adminSetOrderStatus(id, status);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível mudar o status." };
  }
  // O estoque pode ter mudado.
  refreshSite();
  return {};
}

export async function saveOrderNotes(id: number, form: FormData) {
  await requireAdmin();
  await adminUpdateOrder(id, {
    trackingCode: String(form.get("trackingCode") || "").trim() || null,
    adminNotes: String(form.get("adminNotes") || "").trim() || null
  });
  revalidatePath(`/admin/pedidos/${id}`);
}

export async function deleteOrder(id: number) {
  await requireAdmin();
  await adminDeleteOrders(id);
  refreshSite();
  redirect("/admin/pedidos");
}

export async function deleteSelectedOrders(selection: OrderSelection[]) {
  await requireAdmin();
  if (!Array.isArray(selection) || !selection.length || selection.some(o => !Number.isSafeInteger(o?.id) || o.id < 1)) {
    return { error: "Seleção inválida. Confira os pedidos." };
  }
  const deleted = await adminDeleteOrders(selection);
  refreshSite();
  return deleted ? {} : { error: "Há um pagamento em aberto ou um pedido mudou ou foi removido. Nenhum pedido foi excluído neste lote. Confira a lista novamente." };
}

// ---- Avaliações ----

export async function setReviewApproved(id: number, approved: boolean) {
  await requireAdmin();
  await adminSetReviewApproved(id, approved);
  refreshSite();
}

export async function deleteReview(id: number) {
  await requireAdmin();
  const removed = await adminDeleteReview(id);
  if (removed) await deleteBlobs(removed.images);
  refreshSite();
}

// ---- Cupons ----

/** Data do formulário (AAAA-MM-DD) no horário de Brasília: início do dia ou fim do dia. */
const brDate = (v: FormDataEntryValue | null, end: boolean) =>
  /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T${end ? "23:59:59" : "00:00:00"}-03:00`) : null;

export async function createCoupon(form: FormData) {
  await requireAdmin();
  const fail = (msg: string) => redirect(`/admin/cupons?erro=${encodeURIComponent(msg)}`);
  const code = normalizeCode(form.get("code"));
  if (isFirstVisitCode(code, (await getPromotions()).firstVisitCouponCode)) return fail("Esse código é configurado em Promoções, no cupom de primeira visita.");
  const type = form.get("type") === "fixed" ? "fixed" : "percent";
  let value: number | null, minSubtotal: number | null;
  try {
    value = toNumber(String(form.get("value") || ""), "Valor");
    minSubtotal = toNumber(String(form.get("minSubtotal") || ""), "Compra mínima");
  } catch (error) {
    return fail((error as Error).message);
  }
  const maxUsesText = String(form.get("maxUses") || "").trim();
  const maxUses = maxUsesText ? Math.floor(Number(maxUsesText)) : null;
  const startsAt = brDate(form.get("startsAt"), false);
  const endsAt = brDate(form.get("endsAt"), true);

  if (!/^[A-Z0-9_-]{3,40}$/.test(code)) return fail("Use de 3 a 40 letras, números, - ou _ no código.");
  if (!value || value <= 0) return fail("Informe o valor do desconto.");
  if (type === "percent" && value > 90) return fail("Desconto em porcentagem vai até 90%.");
  if (maxUses !== null && !(maxUses >= 1)) return fail("Limite de usos inválido.");
  if (startsAt && endsAt && endsAt < startsAt) return fail("A data final é antes da inicial.");

  try {
    await adminCreateCoupon({ code, type, value, minSubtotal, maxUses, startsAt, endsAt });
  } catch {
    return fail(`Já existe um cupom ${code}.`);
  }
  revalidatePath("/admin/cupons");
  redirect("/admin/cupons");
}

export async function setCouponActive(id: number, active: boolean) {
  await requireAdmin();
  await adminSetCouponActive(id, active);
  revalidatePath("/admin/cupons");
}

export async function deleteCoupon(id: number) {
  await requireAdmin();
  await adminDeleteCoupon(id);
  revalidatePath("/admin/cupons");
}

// ---- Taxas do Mercado Pago ----

export async function savePaymentFeesAction(form: FormData) {
  await requireAdmin();
  let pixPercent: number, cardPercent: number;
  try {
    pixPercent = parseFee(String(form.get("pixPercent") ?? ""), "Taxa do Pix");
    cardPercent = parseFee(String(form.get("cardPercent") ?? ""), "Taxa do cartão");
  } catch (error) {
    redirect(`/admin/integracoes?taxas=${encodeURIComponent((error as Error).message)}`);
  }
  await savePaymentFees({ pixPercent, cardPercent });
  // Todos os preços do site mudam.
  refreshSite();
  redirect("/admin/integracoes?taxas=ok#taxas-pagamento");
}

// ---- Imagens da página inicial ----

export async function saveHomeImagesAction(input: HomeImages): Promise<{ error?: string }> {
  await requireAdmin();
  const url = (u: unknown) => (typeof u === "string" && /^https:\/\/\S+$/.test(u) ? u : null);
  const images: HomeImages = {
    hero: (Array.isArray(input.hero) ? input.hero : []).map(url).filter((u): u is string => !!u).slice(0, 8),
    heroIntervalSeconds: Number.isFinite(Number(input.heroIntervalSeconds))
      ? Math.min(60, Math.max(2, Math.round(Number(input.heroIntervalSeconds)))) : 5,
    banner: url(input.banner),
    about: url(input.about)
  };
  try {
    const before = await getHomeImages();
    await saveHomeImages(images);
    // Apaga do Blob só as fotos enviadas por esta tela que saíram da página.
    const kept = new Set([...images.hero, images.banner, images.about]);
    await deleteBlobs([...before.hero, before.banner, before.about]
      .filter((u): u is string => !!u && u.includes("/inicio/") && !kept.has(u)));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Não foi possível salvar." };
  }
  revalidatePath("/");
  revalidatePath("/admin/inicio");
  return {};
}

// ---- Carrinhos abandonados e "avise-me" ----

export async function markCartContactedAction(id: number) {
  await requireAdmin();
  await markCartContacted(id);
  revalidatePath("/admin/carrinhos");
}

export async function deleteCartAction(id: number) {
  await requireAdmin();
  await deleteAbandonedCart(id);
  revalidatePath("/admin/carrinhos");
}

export async function markWaitlistNotifiedAction(id: number) {
  await requireAdmin();
  await markWaitlistNotified(id);
  revalidatePath("/admin/avise-me");
}

export async function deleteWaitlistAction(id: number) {
  await requireAdmin();
  await deleteWaitlist(id);
  revalidatePath("/admin/avise-me");
}

// ---- Promoções (desconto no frete, cupom da newsletter, lançamento) ----

export async function savePromotionsAction(form: FormData) {
  await requireAdmin();
  const fail = (msg: string) => redirect(`/admin/promocoes?erro=${encodeURIComponent(msg)}`);
  let shippingDiscount: Promotions["shippingDiscount"] = null;
  if (form.get("shippingDiscountOn") === "on") {
    let minSubtotal: number | null;
    let percent: number | null;
    try {
      minSubtotal = toNumber(String(form.get("shippingDiscountMin") ?? ""), "Valor mínimo da compra");
      percent = toNumber(String(form.get("shippingDiscountPercent") ?? ""), "Desconto no frete");
    } catch (error) {
      return fail((error as Error).message);
    }
    if (minSubtotal === null || minSubtotal < 0.01 || Math.round(minSubtotal * 100) / 100 !== minSubtotal) {
      return fail("Informe um valor mínimo válido em reais, com até duas casas decimais.");
    }
    if (percent === null || percent <= 0 || percent >= 100) return fail("Informe um percentual maior que 0% e menor que 100%.");
    shippingDiscount = { minSubtotal, percent };
  }
  const current = await getPromotions();
  const rawFirstVisitCode = String(form.get("firstVisitCode") ?? current.firstVisitCouponCode).trim();
  const firstVisitCouponCode = normalizeCode(rawFirstVisitCode) || FIRST_VISIT_CODE;
  if (rawFirstVisitCode && !/^[a-z0-9_-]{1,40}$/i.test(rawFirstVisitCode)) {
    return fail("O código de primeira visita deve ter até 40 letras sem acento, números, hífens ou sublinhados.");
  }
  if (firstVisitCouponCode !== current.firstVisitCouponCode && await couponCodeExists(firstVisitCouponCode)) {
    return fail("Esse código já está cadastrado em Cupons. Escolha outro para a primeira visita.");
  }
  const firstVisitOn = form.get("firstVisitOn") === "on";
  const firstVisitType = form.get("firstVisitType") === "fixed" ? "fixed" : "percent";
  let firstVisitValue: number | null;
  try {
    firstVisitValue = toNumber(String(form.get("firstVisitValue") ?? ""), "Cupom de primeira visita");
  } catch (error) {
    return fail((error as Error).message);
  }
  if (firstVisitOn || firstVisitValue !== null) {
    if (firstVisitValue === null || firstVisitValue <= 0 || Math.round(firstVisitValue * 100) / 100 !== firstVisitValue
      || (firstVisitType === "percent" && firstVisitValue >= 100)) {
      return fail("Informe um desconto positivo com até duas casas decimais. Em porcentagem, use um valor abaixo de 100%.");
    }
  }
  const firstVisitCoupon = firstVisitValue === null ? null : { active: firstVisitOn, type: firstVisitType, value: firstVisitValue } satisfies NonNullable<Promotions["firstVisitCoupon"]>;
  const welcomeCoupon = normalizeCode(form.get("welcomeCoupon")) || null;
  const title = String(form.get("launchTitle") ?? "").trim().slice(0, 80);
  const when = String(form.get("launchDate") ?? "");
  let launch: Promotions["launch"] = null;
  if (title || when) {
    if (!title || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(when)) return fail("Para a contagem regressiva, preencha o nome e a data do lançamento.");
    const date = new Date(`${when}:00-03:00`);
    if (date.getTime() <= Date.now()) return fail("A data do lançamento já passou. Escolha uma data e hora no futuro para a contagem regressiva aparecer.");
    launch = { title, date: date.toISOString() };
  }
  let lowStockLimit: number | null = null;
  if (form.get("lowStockOn") === "on") {
    lowStockLimit = Number(String(form.get("lowStockLimit") ?? "").trim());
    if (!Number.isInteger(lowStockLimit) || lowStockLimit < 1 || lowStockLimit > 50) return fail("O limite do estoque baixo precisa ser um número inteiro de 1 a 50.");
  }
  await savePromotions({ ...current, shippingDiscount, welcomeCoupon, firstVisitCouponCode, firstVisitCoupon, launch, lowStockLimit });
  refreshSite();
  redirect("/admin/promocoes?ok=1");
}

export async function saveGiftPromotionAction(form: FormData) {
  await requireAdmin();
  const fail = (message: string) => redirect(`/admin/promocoes?erro=${encodeURIComponent(message)}#brindes`);
  const gifts: Promotions["gifts"] = [];
  if (form.get("giftOn") === "on") {
    const products = form.getAll("giftProductId");
    const minimums = form.getAll("giftMinimum");
    if (!products.length || products.length > 12 || products.length !== minimums.length) {
      return fail("Cadastre entre 1 e 12 faixas de brinde.");
    }
    for (const [i, rawId] of products.entries()) {
      const productId = Number(rawId);
      if (!Number.isInteger(productId) || productId <= 0) return fail(`Escolha o produto da faixa ${i + 1}.`);
      let minSubtotal: number | null;
      try {
        minSubtotal = toNumber(String(minimums[i]), `Valor mínimo da faixa ${i + 1}`);
      } catch (error) {
        return fail((error as Error).message);
      }
      if (minSubtotal === null || minSubtotal <= 0 || Math.round(minSubtotal * 100) / 100 !== minSubtotal) {
        return fail(`Informe um valor mínimo válido na faixa ${i + 1}.`);
      }
      if (gifts.some(gift => gift.minSubtotal === minSubtotal)) return fail("Cada faixa precisa ter um valor mínimo diferente.");
      gifts.push({ productId, minSubtotal });
    }
    const catalog = new Map((await adminListProducts()).map(product => [product.id, product]));
    for (const gift of gifts) {
      const product = catalog.get(gift.productId);
      if (!product?.active || product.price === null || product.price <= 0) {
        return fail("Escolha produtos ativos com preço cadastrado para usar como brinde.");
      }
      if (![product.weightKg, product.heightCm, product.widthCm, product.lengthCm].every(value => value && value > 0)) {
        return fail(`Cadastre o peso e as dimensões de ${product.name} para calcular o frete.`);
      }
    }
  }
  gifts.sort((a, b) => a.minSubtotal - b.minSubtotal);
  await savePromotions({ ...await getPromotions(), gifts });
  refreshSite();
  redirect("/admin/promocoes?ok=1#brindes");
}

/** Campo datetime-local (horário de Brasília) → ISO, ou null se vazio/inválido. */
const fromBrLocal = (v: FormDataEntryValue | null) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(v ?? "")) ? new Date(`${v}:00-03:00`).toISOString() : null;

export async function saveFlashSaleAction(form: FormData) {
  await requireAdmin();
  const fail = (msg: string) => redirect(`/admin/promocoes?erro=${encodeURIComponent(msg)}#relampago`);
  const active = form.get("flashOn") === "on";
  const text = String(form.get("flashText") ?? "").trim().replace(/\s+/g, " ").slice(0, 90);
  const link = String(form.get("flashLink") ?? "").trim();
  const startsAt = fromBrLocal(form.get("flashStart"));
  const endsAt = fromBrLocal(form.get("flashEnd"));
  let percent: number | null;
  try {
    percent = toNumber(String(form.get("flashPercent") ?? ""), "Desconto");
  } catch (error) {
    return fail((error as Error).message);
  }

  // Produtos marcados + todos os produtos das categorias marcadas.
  const categories = new Set(form.getAll("flashCategory").map(String));
  const picked = new Set(form.getAll("flashProduct").map(Number).filter(Number.isInteger));
  for (const p of await adminListProducts()) {
    if (p.active && p.category && categories.has(p.category)) picked.add(p.id);
  }
  const productIds = [...picked];

  const empty = !text && !link && !startsAt && !endsAt && percent === null && !productIds.length;
  let flash: FlashSale | null = null;
  if (!empty) {
    if (!text) return fail("Escreva o texto da barra da promoção relâmpago.");
    if (link && !link.startsWith("/") && !link.startsWith("https://")) return fail("O link precisa começar com / (página da loja) ou https://.");
    if (!percent || percent < 1 || percent > 90) return fail("O desconto da promoção relâmpago precisa ser de 1% a 90%.");
    if (!startsAt || !endsAt) return fail("Preencha o início e o fim da promoção relâmpago.");
    if (Date.parse(endsAt) <= Date.parse(startsAt)) return fail("O fim da promoção precisa ser depois do início.");
    if (active && Date.parse(endsAt) <= Date.now()) return fail("O fim da promoção já passou. Escolha um horário no futuro.");
    if (active && !productIds.length) return fail("Marque pelo menos um produto ou uma categoria para a promoção relâmpago.");
    flash = { active, text, link: link || null, percent, startsAt, endsAt, productIds };
  }

  const current = await getPromotions();
  const before = current.flash?.active ? current.flash : null;
  await adminApplyFlashSale(before, flash?.active ? flash : null);
  await savePromotions({ ...current, flash });
  refreshSite();
  revalidatePath("/admin/produtos");
  redirect("/admin/promocoes?ok=1#relampago");
}

// ---- Etiquetas do Melhor Envio ----

const labelError = (error: unknown) => ({ error: error instanceof Error ? error.message : "Não foi possível falar com o Melhor Envio." });

export async function labelOptionsAction(orderId: number) {
  await requireAdmin();
  try {
    return await labelOptions(orderId);
  } catch (error) {
    return labelError(error);
  }
}

export async function testJtAction(cep: string) {
  await requireAdmin();
  const origin = (process.env.STORE_ORIGIN_POSTAL_CODE || "").replace(/\D/g, "");
  if (!/^\d{8}$/.test(cep) || origin.length !== 8) return "Confira os CEPs de origem e destino.";
  const { jtQuotes } = await import("@/lib/jt-express");
  try {
    const [q] = await jtQuotes(origin, cep, [{weight:0.5,quantity:1,insurance_value:150}], true);
    if (q) return "J&T EZ · " + q.price.toLocaleString("pt-BR", {style:"currency",currency:"BRL"}) + " · " + q.delivery_time + " dia(s) úteis";
  } catch { return "Falha na consulta. Confira as credenciais e as permissões da J&T."; }
  return "Nenhuma tarifa válida. Confira a cobertura do CEP e a modalidade EZ do contrato.";
}

export async function trackJtAction(id: number) {
  await requireAdmin();
  const { JT_DIRECT, jtTracking } = await import("@/lib/jt-express");
  const { adminGetOrder } = await import("@/db/orders");
  const order = await adminGetOrder(id);
  if (order?.shipping?.serviceId !== JT_DIRECT || !order.trackingCode) return "Salve o código de rastreio primeiro.";
  try {
    return await jtTracking(order.trackingCode) || "Sem movimentações para esse código.";
  } catch { return "Não foi possível consultar a J&T agora."; }
}

export async function testCorreiosAction(cep: string) {
  await requireAdmin();
  const origin = (process.env.STORE_ORIGIN_POSTAL_CODE || "").replace(/\D/g, "");
  if (!/^\d{8}$/.test(cep) || origin.length !== 8) return "Confira os CEPs de origem e destino.";
  const { directQuotes } = await import("@/lib/correios");
  const quotes = await directQuotes(origin, cep, [{width:16, length:22, height:5, weight:0.5, quantity:1}], true);
  return quotes.map(q => q.name + " " + q.price.toLocaleString("pt-BR",{style:"currency",currency:"BRL"}) + " em " + q.delivery_time + " dia(s) úteis").join(" · ")
    || "Sem cotação. Confira as credenciais, as permissões de preço e prazo e os serviços disponíveis para o CEP.";
}

export async function buyLabelAction(orderId: number, serviceId: string, document: string, invoice = "", expectedPrice?: number): Promise<{ error?: string }> {
  await requireAdmin();
  try {
    await buyLabel(orderId, serviceId, document, invoice, expectedPrice);
  } catch (error) {
    revalidatePath(`/admin/pedidos/${orderId}`);
    return labelError(error);
  }
  revalidatePath(`/admin/pedidos/${orderId}`);
  return {};
}

export async function printLabelAction(orderId: number): Promise<{ error?: string; url?: string }> {
  await requireAdmin();
  try {
    return { url: await printLabel(orderId) };
  } catch (error) {
    return labelError(error);
  }
}

export async function refreshLabelAction(orderId: number): Promise<{ error?: string }> {
  await requireAdmin();
  try {
    await refreshLabel(orderId);
  } catch (error) {
    return labelError(error);
  }
  revalidatePath(`/admin/pedidos/${orderId}`);
  return {};
}

export async function cancelLabelAction(orderId: number): Promise<{ error?: string }> {
  await requireAdmin();
  try {
    await cancelLabel(orderId);
  } catch (error) {
    return labelError(error);
  }
  revalidatePath(`/admin/pedidos/${orderId}`);
  return {};
}

export async function saveLabelSenderAction(form: FormData) {
  await requireAdmin();
  const v = (k: string, max = 120) => String(form.get(k) ?? "").trim().slice(0, max);
  const sender = {
    name: v("name"), document: v("document").replace(/\D/g, ""), phone: v("phone"), email: v("email"),
    postalCode: v("postalCode").replace(/\D/g, ""), address: v("address"), number: v("number", 20),
    complement: v("complement", 60), district: v("district", 80), city: v("city", 80), state: v("state", 2).toUpperCase()
  };
  const fail = (msg: string) => redirect(`/admin/integracoes?remetente=${encodeURIComponent(msg)}#melhor-envio`);
  if (!sender.name) return fail("Informe o nome do remetente.");
  if (!(sender.document.length === 11 || sender.document.length === 14)) return fail("Informe o CPF (11 números) ou CNPJ (14 números) do remetente.");
  if (sender.postalCode.length !== 8 || !sender.address || !sender.district || !sender.city || sender.state.length !== 2) {
    return fail("Preencha o endereço completo do remetente (CEP, rua, bairro, cidade e UF).");
  }
  await saveLabelSender(sender);
  redirect("/admin/integracoes?remetente=ok#melhor-envio");
}

// ---- Aviso de venda por e-mail ----

export async function saveOrderEmailAction(form: FormData) {
  await requireAdmin();
  const to = String(form.get("to") ?? "").trim().toLowerCase();
  const from = String(form.get("from") ?? "").trim().toLowerCase();
  const valid = (e: string) => !e || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  if (!valid(to) || !valid(from)) redirect(`/admin/integracoes?aviso=${encodeURIComponent("Confira os e-mails digitados.")}#aviso-venda`);
  await saveOrderEmailSettings({ to, from, lastError: null, lastErrorAt: null });
  if (form.get("test") === "1" && to) {
    try {
      await sendTestEmail(to, from);
    } catch (error) {
      redirect(`/admin/integracoes?aviso=${encodeURIComponent(`Salvo, mas o e-mail de teste falhou: ${(error as Error).message}`)}#aviso-venda`);
    }
    redirect("/admin/integracoes?aviso=teste#aviso-venda");
  }
  redirect("/admin/integracoes?aviso=ok#aviso-venda");
}
