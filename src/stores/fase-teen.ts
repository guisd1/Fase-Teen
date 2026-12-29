import type { StoreConfig } from "./types";

const brandPurple = "#9a4ea6";

const faseTeen: StoreConfig = {
  id: "fase-teen",
  name: "Fase Teen",
  siteUrl: "https://www.faseteen.com.br",

  meta: {
    title: "Fase Teen | Nova coleção de moda teen feminina",
    description: "Conheça a nova coleção da Fase Teen: moda teen feminina com caimento pensado para meninas que estão criando o próprio estilo."
  },

  // Cores tiradas da marca oficial: roxo do nome, laranja do F, lilás do T e rosas do fundo.
  theme: {
    primary: brandPurple,
    primaryDark: brandPurple,
    primarySoft: "#f8eef6",
    primaryLight: "#ebb8d6",
    accent: "#f08a3c",
    logoText: brandPurple,
    logoSubText: brandPurple,
    ink: brandPurple,
    heroGradient: ["#fde6d6", "#f9e8f1", "#ecdcf3"],
    cardGradient: ["#f39a58", "#a256ad"],
    cardBackGradient: ["#f7c7aa", "#dcc2ea"],
    fonts: {
      googleFontsUrl: "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Lato:wght@700;900&family=Nunito:wght@700;800;900&display=swap",
      heading: "\"Nunito\", \"DM Sans\", Arial, sans-serif",
      body: "\"DM Sans\", Arial, sans-serif",
      logo: "\"Lato\", \"DM Sans\", Arial, sans-serif"
    }
  },

  logo: {
    headerImage: "/brand/fase-teen-ft-header.webp",
    favicon: "/brand/fase-teen-ft-favicon.ico",
    main: "FASE",
    sub: "teen",
    subAlign: "right",
    icon: "/brand/fase-teen-icon.png",
    monogram: "FT"
  },

  contact: {
    whatsapp: "5538991686898",
    instagramUrl: "https://instagram.com/faseteen",
    instagramHandle: "@faseteen"
  },

  commerce: {
    installments: 3,
    maxInstallments: 18,
    shippingNote: "Postagem em até 3 dias úteis após a confirmação do pagamento.",
    sizeChartNote: "Confira as medidas antes de comprar. Se o tamanho não servir, você pode trocar por outro em até 7 dias após receber (o frete da troca é por conta da cliente).",
    returnDays: 7
  },

  texts: {
    topbar: "ENVIO PARA TODO O BRASIL • POSTAGEM EM ATÉ 3 DIAS ÚTEIS OU 7 DIAS ÚTEIS NA PRÉ-VENDA",
    nav: { home: "Início", news: "Lançamentos", collection: "Coleção", about: "A marca" },
    hero: {
      eyebrow: "NOVA COLEÇÃO • FASE TEEN",
      title: "Qualidade que acompanha cada fase.",
      text: "A nova coleção Fase Teen chegou. Peças femininas com tecido escolhido a dedo, acabamento caprichado e caimento pensado para meninas que estão criando o próprio estilo.",
      primaryCta: "Ver a nova coleção",
      secondaryCta: "Lançamentos",
      pill: "NOVA",
      image: "/brand/fase-teen-logo.webp",
      cardTop: "FASE",
      cardBottom: "teen",
      cardCaption: "Moda teen feminina"
    },
    benefitsTitle: "Benefícios especiais de lançamento",
    benefits: [],
    featured: { eyebrow: "LANÇAMENTO", title: "Chegou a nova coleção", link: "Ver todas as peças →" },
    banner: {
      eyebrow: "POR QUE FASE TEEN",
      title: "Roupa bonita que continua bonita.",
      text: "Cada peça é pensada nos detalhes: tecido de qualidade, costura bem-feita e modelagem confortável para o dia a dia. É roupa para usar muito, lavar muito e continuar gostando.",
      cta: "Conhecer a coleção",
      stickers: ["qualidade", "conforto", "estilo", "teen"]
    },
    catalog: {
      eyebrow: "COLEÇÃO",
      title: "Escolha sua próxima peça favorita",
      searchPlaceholder: "Buscar por peça, cor ou categoria..."
    },
    about: {
      eyebrow: "A MARCA",
      title: "Uma marca feita para essa fase.",
      paragraphs: [
        "A Fase Teen nasceu para vestir meninas numa das fases mais cheias de descobertas da vida. Acreditamos que roupa boa é a que acompanha: veste bem, é confortável no dia a dia e continua bonita depois de muitas lavagens.",
        "Por isso, qualidade está no centro de tudo o que fazemos. Escolhemos tecidos que valem o que custam, cuidamos de cada acabamento e pensamos a modelagem para quem está crescendo. A nova coleção é o resultado desse cuidado, e é só o começo."
      ],
      cta: "Ver a nova coleção"
    },
    newsletter: { eyebrow: "FAÇA PARTE", title: "Seja a primeira a saber dos lançamentos." },
    footer: { tagline: "Moda teen feminina com qualidade para acompanhar cada fase." },
    checkout: {
      intro: "Confira seus dados e escolha como pagar. Se escolher o WhatsApp, combine o pagamento com a loja na conversa."
    },
    whatsappGreeting: "Olá! Vim pelo site da Fase Teen e gostaria de atendimento."
  },

  pages: {
    trocas: {
      title: "Trocas, devoluções e envio",
      paragraphs: [
        "PRAZO DE ENVIO: os pedidos são postados em até 3 dias úteis após a confirmação do pagamento. Pedidos com pré-venda são postados em até 7 dias úteis. O prazo de entrega da transportadora começa a contar a partir da postagem e aparece no cálculo do frete.",
        "TROCA POR TAMANHO: você pode trocar a peça por outro tamanho do mesmo modelo em até 7 dias corridos após o recebimento, conforme a disponibilidade em estoque. A peça deve voltar sem uso, sem lavagem e com a etiqueta. O frete para enviar a peça e para receber o novo tamanho é por conta da cliente. Essa troca é opcional e não limita o direito de desistência.",
        "DIREITO DE DESISTÊNCIA: nas compras pela internet, você pode desistir em até 7 dias corridos após receber o pedido. A Fase Teen cobre o frete de devolução e restitui o valor integral da compra, incluindo o frete original.",
        "DEFEITO DE FABRICAÇÃO: se a peça chegar com defeito, avise-nos pelo WhatsApp em até 90 dias após o recebimento, com fotos. Nesse caso, a Fase Teen paga o frete e faz a troca pela mesma peça ou devolve o valor pago.",
        "Para desistência ou defeito, entre em contato pelo WhatsApp informando o número do pedido."
      ]
    },
    perguntas: {
      title: "Perguntas frequentes",
      paragraphs: ["Separamos as dúvidas mais comuns. Se a sua não estiver aqui, é só chamar a gente no WhatsApp."],
      faq: [
        { q: "Qual o prazo de envio?", a: "Os pedidos são postados em até 3 dias úteis após a confirmação do pagamento. Pedidos com pré-venda são postados em até 7 dias úteis. O prazo de entrega da transportadora aparece quando você calcula o frete no carrinho." },
        { q: "Quais as formas de pagamento?", a: "Você pode pagar no site com Pix ou cartão de crédito. As opções de parcelamento aparecem ao finalizar a compra. Se preferir, também dá para finalizar pelo WhatsApp e combinar o pagamento com a gente." },
        { q: "Tem desconto no frete?", a: "Quando há uma promoção ativa, o carrinho mostra o desconto no frete e quanto falta para atingir o valor mínimo." },
        { q: "Como escolho o tamanho certo?", a: "Na página do produto, consulte a tabela de medidas quando disponível. Compare com as medidas de uma roupa que já sirva bem. Ficou na dúvida? Chame a gente no WhatsApp antes de comprar." },
        { q: "Posso trocar se o tamanho não servir?", a: "Pode. A troca por outro tamanho do mesmo modelo pode ser pedida em até 7 dias após o recebimento, conforme o estoque. A peça deve voltar sem uso, sem lavagem e com a etiqueta, e o frete da troca é por conta da cliente." },
        { q: "E se eu me arrepender da compra?", a: "Você pode desistir em até 7 dias após o recebimento, como em toda compra pela internet. A peça volta sem uso e com etiqueta, e devolvemos o valor pago pela mesma forma de pagamento. Veja os detalhes em Trocas, devoluções e envio." },
        { q: "Como acompanho meu pedido?", a: "Abra Meu pedido no menu. Use o número do pedido com o e-mail ou telefone da compra. Você também pode buscar pelo CPF e e-mail usados na compra." },
        { q: "Onde uso meu cupom de desconto?", a: "No carrinho, no campo de cupom, antes de finalizar o pedido. O desconto vale sobre os produtos, não sobre o frete." }
      ]
    },
    privacidade: {
      title: "Política de privacidade",
      paragraphs: [
        "Esta página explica quais dados a Fase Teen coleta no site, para que usa e quais são os seus direitos, de acordo com a Lei Geral de Proteção de Dados (LGPD).",
        "DADOS QUE COLETAMOS: nome, CPF, WhatsApp, e-mail e endereço de entrega informados no pedido, além dos itens comprados. Quando você preenche nome e WhatsApp no checkout, guardamos o carrinho para poder te ajudar caso a compra não seja concluída. Se você pedir para ser avisada quando um tamanho chegar, guardamos seu nome e WhatsApp para esse aviso. Se assinar a newsletter, guardamos seu e-mail. Nas avaliações, seu nome, comentário e fotos ficam públicos na página do produto depois de aprovados.",
        "PARA QUE USAMOS: processar, entregar e acompanhar pedidos, falar com você sobre a compra pelo WhatsApp, enviar avisos que você pediu e, se você assinou, novidades e promoções por e-mail. Não vendemos seus dados.",
        "COM QUEM COMPARTILHAMOS: só com quem precisa para a compra acontecer: Asaas ou Mercado Pago (pagamento), Melhor Envio e transportadoras (entrega), Brevo (e-mails sobre pedidos e newsletter) e Vercel (hospedagem do site). Os dados do cartão são digitados diretamente no serviço de pagamento; a Fase Teen não tem acesso ao número do cartão.",
        "LOCALIZAÇÃO: com sua permissão, enviamos as coordenadas à Geoapify para estimar o CEP e calcular o frete. Você também pode digitar o CEP.",
        "PUBLICIDADE: se você aceitar os cookies opcionais, o Pixel da Meta compartilha eventos de navegação e compra com a Meta para medir anúncios. Você pode alterar sua escolha em Preferências de cookies no rodapé.",
        "ESTATÍSTICAS DO SITE: contamos visitas, cliques e de onde as visitas vêm (por exemplo, Instagram ou Google) apenas em números totais, sem identificar quem visitou. Carrinho e favoritos ficam guardados no seu próprio navegador.",
        "SEUS DIREITOS: você pode pedir para ver, corrigir ou apagar seus dados a qualquer momento pelo nosso WhatsApp. Para sair da newsletter, use o link de descadastro no final de qualquer e-mail. Dados de pedidos podem ser mantidos pelo tempo exigido por lei para fins fiscais."
      ]
    }
  }
};

export default faseTeen;
