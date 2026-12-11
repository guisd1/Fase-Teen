import Link from "next/link";
import { getPromotions } from "@/db/settings";
import { adminListCoupons } from "@/db/coupons";
import { adminListProducts } from "@/db/products";
import { saveFlashSaleAction, saveGiftPromotionAction, savePromotionsAction } from "../../actions";

/** Data ISO → valor do campo datetime-local no horário de Brasília. */
const brLocal = (iso: string) => new Date(new Date(iso).getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);

export default async function PromotionsPage({ searchParams }: { searchParams: Promise<{ ok?: string; erro?: string }> }) {
  const query = await searchParams;
  const [promo, coupons, allProducts] = await Promise.all([getPromotions(), adminListCoupons(), adminListProducts()]);
  const shopProducts = allProducts.filter(p => p.active && p.price !== null);
  const categories = [...new Set(shopProducts.map(p => p.category).filter((c): c is string => Boolean(c)))].sort();
  const flash = promo.flash;
  const flashIds = new Set(flash?.productIds ?? []);
  const flashOver = flash?.active && new Date(flash.endsAt).getTime() <= Date.now();
  const couponOk = !promo.welcomeCoupon || coupons.some(c => c.code === promo.welcomeCoupon && c.active);

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Promoções</h1>
          <p>Desconto no frete, cupom de boas-vindas da newsletter, contagem regressiva do próximo lançamento, aviso de estoque baixo e promoção relâmpago. Promoção de um produto específico fica no cadastro do produto.</p>
        </div>
      </div>
      {query.ok && <p className="admin-ok">Promoções salvas! O site já está atualizado.</p>}
      {query.erro && <p className="admin-alert">{query.erro}</p>}

      <form action={saveGiftPromotionAction} className="admin-form" id="brindes">
        <section className="admin-card">
          <h2>Brindes</h2>
          <label className="admin-check">
            <input type="checkbox" name="giftOn" defaultChecked={Boolean(promo.gift)} />
            Adicionar um brinde automaticamente
          </label>
          <div className="admin-grid-2">
            <label>Produto do brinde
              <select name="giftProductId" defaultValue={promo.gift?.productId ?? ""}>
                <option value="">Escolha um produto</option>
                {shopProducts.map(p => <option key={p.id} value={p.id}>{p.name}{p.reference ? ` • Ref. ${p.reference}` : ""}</option>)}
              </select>
            </label>
            <label>Valor mínimo em produtos (R$)
              <input name="giftMinimum" inputMode="decimal"
                defaultValue={promo.gift?.minSubtotal.toLocaleString("pt-BR", { useGrouping: false }) ?? "399,00"} />
            </label>
          </div>
          <p className="admin-hint">Um brinde por pedido. O mínimo usa o subtotal dos produtos no Pix antes do cupom e do frete. O brinde depende da disponibilidade.</p>
          <button className="btn btn-dark" type="submit">Salvar brinde</button>
        </section>
      </form>

      <form action={savePromotionsAction} className="admin-form">
        <section className="admin-card">
          <h2>Desconto no frete</h2>
          <label className="admin-check">
            <input type="checkbox" name="shippingDiscountOn" defaultChecked={promo.shippingDiscount !== null} />
            Ativar desconto no frete
          </label>
          <div className="admin-grid-2">
            <label>Valor mínimo em produtos (R$)
              <input name="shippingDiscountMin" inputMode="decimal" defaultValue={promo.shippingDiscount?.minSubtotal.toLocaleString("pt-BR", { useGrouping: false }) ?? ""} placeholder="300,00" />
            </label>
            <label>Desconto no frete (%)
              <input name="shippingDiscountPercent" inputMode="decimal" defaultValue={promo.shippingDiscount ? String(promo.shippingDiscount.percent).replace(".", ",") : ""} placeholder="25" />
            </label>
          </div>
          <p className="admin-hint">O desconto vale para as opções de entrega quando o subtotal dos produtos após o cupom atinge o valor mínimo.</p>
        </section>

        <section className="admin-card">
          <h2>Cupom de primeira visita</h2>
          <label className="admin-check">
            <input type="checkbox" name="firstVisitOn" defaultChecked={promo.firstVisitCoupon?.active} />
            Exibir oferta de primeira visita
          </label>
          <label>Nome do cupom (código)
            <input name="firstVisitCode" defaultValue={promo.firstVisitCouponCode} maxLength={40} autoCapitalize="characters" />
          </label>
          <div className="admin-grid-2">
            <label>Tipo de desconto
              <select name="firstVisitType" defaultValue={promo.firstVisitCoupon?.type ?? "percent"}>
                <option value="percent">Porcentagem (%)</option>
                <option value="fixed">Valor em reais (R$)</option>
              </select>
            </label>
            <label>Valor do desconto
              <input name="firstVisitValue" inputMode="decimal" defaultValue={String(promo.firstVisitCoupon?.value ?? "").replace(".", ",")} />
            </label>
          </div>
          <p className="admin-hint">A oferta aparece uma vez por navegador e IP. O cupom {promo.firstVisitCouponCode} vale uma vez por IP e por cliente.</p>
        </section>

        <section className="admin-card">
          <h2>Cupom de boas-vindas (newsletter)</h2>
          <label>Código do cupom mostrado a quem assina a newsletter
            <input name="welcomeCoupon" defaultValue={promo.welcomeCoupon ?? ""} placeholder="BEMVINDA10" />
          </label>
          {!couponOk && (
            <p className="admin-alert">
              O cupom {promo.welcomeCoupon} não existe ou está desativado. Crie em <Link href="/admin/cupons">Cupons</Link> ou troque o código aqui.
            </p>
          )}
          <p className="admin-hint">Deixe vazio para a newsletter não mostrar cupom. O desconto e as regras do cupom ficam na aba Cupons.</p>
        </section>

        <section className="admin-card">
          <h2>Próximo lançamento</h2>
          <div className="admin-grid-2">
            <label>Nome do lançamento
              <input name="launchTitle" defaultValue={promo.launch?.title ?? ""} placeholder="Coleção Verão" maxLength={80} />
            </label>
            <label>Data e hora
              <input type="datetime-local" name="launchDate" defaultValue={promo.launch ? brLocal(promo.launch.date) : ""} />
            </label>
          </div>
          {promo.launch && new Date(promo.launch.date).getTime() <= Date.now() && (
            <p className="admin-alert">A data deste lançamento já passou, então a contagem não aparece mais no site. Escolha uma nova data ou apague os dois campos.</p>
          )}
          <p className="admin-hint">Mostra uma contagem regressiva na página inicial com o convite para entrar na lista VIP (newsletter). Some sozinha quando a data chega. Deixe vazio para não mostrar.</p>
        </section>

        <section className="admin-card">
          <h2>Estoque baixo</h2>
          <label className="admin-check">
            <input type="checkbox" name="lowStockOn" defaultChecked={promo.lowStockLimit !== null} />
            Mostrar &quot;Últimas peças&quot; na página do produto
          </label>
          <label>Avisar quando o tamanho tiver até (peças)
            <input name="lowStockLimit" type="number" min={1} max={50} step={1} defaultValue={promo.lowStockLimit ?? 5} />
          </label>
          <p className="admin-hint">Ao escolher um tamanho com poucas peças, a cliente vê, por exemplo, &quot;Últimas 2 no tamanho M&quot;. O número vem do estoque cadastrado em cada tamanho.</p>
        </section>

        <div className="admin-save-bar">
          <button className="btn btn-dark" type="submit">Salvar promoções</button>
        </div>
      </form>

      <form action={saveFlashSaleAction} className="admin-form" id="relampago">
        <section className="admin-card">
          <h2>Promoção relâmpago</h2>
          <p className="admin-hint">
            Mostra uma barra com cronômetro no topo do site (ex.: <em>Só hoje: 20% OFF em moletons — termina em 05:42:10</em>), um cronômetro na página dos produtos participantes e no carrinho.
            O desconto entra nos produtos marcados no horário de início e sai sozinho no fim. O tempo é o mesmo para todo mundo (horário de Brasília).
          </p>
          <label className="admin-check">
            <input type="checkbox" name="flashOn" defaultChecked={flash?.active ?? false} />
            Promoção ligada
          </label>
          <label>Texto da barra
            <input name="flashText" defaultValue={flash?.text ?? ""} placeholder="Só hoje: 20% OFF em moletons" maxLength={90} />
          </label>
          <div className="admin-grid-2">
            <label>Desconto (%)
              <input name="flashPercent" inputMode="decimal" defaultValue={flash ? String(flash.percent).replace(".", ",") : ""} placeholder="20" />
            </label>
            <label>Link ao tocar na barra <small>opcional</small>
              <input name="flashLink" defaultValue={flash?.link ?? ""} placeholder="/#colecao" />
            </label>
            <label>Início
              <input type="datetime-local" name="flashStart" defaultValue={flash ? brLocal(flash.startsAt) : ""} />
            </label>
            <label>Fim
              <input type="datetime-local" name="flashEnd" defaultValue={flash ? brLocal(flash.endsAt) : ""} />
            </label>
          </div>
          {flashOver && <p className="admin-alert">Esta promoção já terminou e não aparece mais no site. Escolha novas datas ou desligue.</p>}

          {categories.length > 0 && (
            <fieldset className="admin-picks">
              <legend>Categorias inteiras <small>marca todos os produtos da categoria ao salvar</small></legend>
              {categories.map(c => (
                <label key={c} className="admin-check"><input type="checkbox" name="flashCategory" value={c} /> {c}</label>
              ))}
            </fieldset>
          )}
          <fieldset className="admin-picks">
            <legend>Produtos participantes</legend>
            {shopProducts.map(p => (
              <label key={p.id} className="admin-check">
                <input type="checkbox" name="flashProduct" value={p.id} defaultChecked={flashIds.has(p.id)} />
                {p.name}{p.reference ? ` (${p.reference})` : ""}{p.category ? <small> • {p.category}</small> : null}
              </label>
            ))}
          </fieldset>
          <p className="admin-hint">
            Ao salvar com a promoção ligada, o desconto e as datas são gravados na &quot;Promoção com data&quot; de cada produto marcado (substitui a que ele tiver).
            Desligar ou desmarcar um produto tira a promoção dele. Apague todos os campos e desmarque tudo para remover a promoção relâmpago.
          </p>
        </section>
        <div className="admin-save-bar">
          <button className="btn btn-dark" type="submit">Salvar promoção relâmpago</button>
        </div>
      </form>
    </>
  );
}
