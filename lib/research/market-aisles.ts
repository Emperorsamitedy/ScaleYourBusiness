// What a shop sells, as one of a few aisles (TASKS-TEDI 160). "Online shop"
// says nothing a video could be about: the first real read of it found dances
// and babies. Lamps or pet beds do. Only the aisle leaves the business, never
// a product's name, so one read still serves every shop that sells the same.

/** Something that is only there when no letter stands before it, or after it, in any alphabet. */
const START = "(?<!\\p{L})";
const END = "(?!\\p{L})";

/**
 * Pure: whole words; `within`: found inside longer words too, for languages
 * that write "falilámpa" or "Tischleuchte" as one word, and for Chinese;
 * `from`: words that start so.
 */
function words(of: { whole: string; from?: string; within?: string }): RegExp {
  const parts = [`${START}(?:${of.whole})${END}`];
  if (of.from) parts.push(`${START}(?:${of.from})`);
  if (of.within) parts.push(of.within);
  return new RegExp(parts.join("|"), "iu");
}

/** What is searched for, and the words that show an offer or a page is about it. */
export const AISLES = {
  home: {
    search: "home decor and lighting",
    words: words({
      // "Light blue hoodie" is no lamp.
      whole:
        "lights?(?! (?:blue|gr[ae]y|green|pink|brown|beige|purple|yellow|wash|denim|jacket|weight))|lighting|lamps?|candles?|d[eé]cor|interior design|interiors|cushions?|curtains?|rugs?|vases?|furniture|lumières?|luminaires?|bougies?|coussins?|rideaux?|lámparas?|iluminación|velas?|cojín(?:es)?|cortinas?|ламп(?:а|ы|у|ой)",
      from: "gyertya|gyertyá|dekor|függöny|szőnyeg|kerze|светильник|свеч|декор|штор",
      within:
        "lámpa|lámpá|világítás|díszpárn|bútor|leuchte|lampe|teppich|vorh[aä]ng|möbel|kissen|灯|蜡烛|家居|装饰",
    }),
  },
  storage: {
    search: "home storage and organisers",
    words: words({
      whole:
        "(?<!cloud )storage|organi[sz]ers?|vacuum bags?|compression (?:bags?|cubes?)|tidy|rangements?|almacenamiento|almacenaje|organizador(?:es)?",
      from: "declutter|хранени|органайзер",
      within: "tároló|rendszerező|vákuumzsák|aufbewahrung|收纳",
    }),
  },
  kitchen: {
    search: "kitchenware and tableware",
    words: words({
      whole:
        "cookware|pans?|knife|knives|mugs?|(?<!world )cups?|tableware|ceramics?|tassen?|teller|cuisine|vaisselle|céramiques?|cocina|tazas?|cerámica|кухня",
      from: "kitchen|konyha|bögr[eé]|tányér|kerámi|küche|keramik|кухонн|кружк|посуд",
      within: "厨|水杯|杯子|马克杯|餐具",
    }),
  },
  beauty: {
    search: "skincare and cosmetics",
    words: words({
      whole:
        "skin ?care|cosmetics?|make-?up|serums?|(?:face|hand|eye|night|day|body) creams?|shampoos?|perfumes?|beauty|parfums?|cosmétiques?|maquillage|maquillaje|cosmétic[ao]s?|crema facial|уход за кожей|духи",
      from: "moisturi[sz]er|bőrápol|kozmetik|smink|arckrém|hautpflege|kosmetik|parfüm|косметик",
      within: "护肤|化妆|香水",
    }),
  },
  fashion: {
    search: "clothes and shoes",
    words: words({
      whole:
        "cloth(?:es|ing)|fashion|dress(?:es)?|t-?shirts?|hoodies?|jeans|shoes?|sneakers?|handbags?|(?:tote|shoulder) bags?|pólók?|mode (?:femme|homme)|vêtements?|chaussures?|ropa|moda (?:mujer|hombre|femenina|masculina)|плать[ея]",
      from: "ruhá|ruház|divat|zapat|одежд|обув",
      within: "ruha|cipő|táska|kleid|schuhe|服装|衣服|鞋",
    }),
  },
  jewellery: {
    search: "jewellery",
    words: words({
      whole:
        "necklaces?|bracelets?|earrings?|rings?(?! lights?)|bijoux?|joyas?|pendientes|серёжки|серьги",
      from: "jewel|joyer[ií]a|nyaklánc|karkötő|fülbevaló|украшени",
      within: "ékszer|schmuck|首饰|珠宝",
    }),
  },
  sport: {
    search: "sports and fitness gear",
    words: words({
      whole:
        "fitness|gym|yoga|dumbbells?|resistance bands?|sports?|cycling|hanteln?|deportes?|musculation",
      from: "edzés|edző|sportszer|súlyzó|deportiv|спорт|фитнес",
      within: "健身|运动",
    }),
  },
  pets: {
    search: "pet supplies",
    words: words({
      whole:
        "pets?|dogs?|cats?|pupp(?:y|ies)|kittens?|hund|chiens?|pour chats?|animalerie|perros?|gatos?|mascotas?",
      from: "állatfelszerel|hunde(?!rt)|katze|haustier|собак|кошк|кошек|кошач",
      // 天猫 is a shopping site, 熊猫 a panda.
      within: "kutya|kutyá|macska|macská|宠物|狗|(?<![天熊])猫",
    }),
  },
  kids: {
    search: "toys and baby products",
    words: words({
      whole: "toys?|baby|babies|toddlers?|kids?|jouets?|bébés?|juguetes?|beb[eé]s?",
      from: "játék|baba(?!r)|babá|gyerek|gyermek|kinder|игруш|детск",
      within: "spielzeug|玩具|婴儿",
    }),
  },
  gadgets: {
    search: "phone accessories and gadgets",
    words: words({
      whole:
        "gadgets?|phone cases?|chargers?|headphones?|earbuds?|power ?banks?|(?:usb|charging) cables?|coques? de téléphone|chargeurs?|écouteurs?|fundas? (?:de|para) móvil|cargador(?:es)?|auriculares|чехол для (?:телефона|айфона|iphone)",
      from: "smart ?watch|telefontok|töltő|fülhallgató|handyhülle|kopfhörer|зарядк|наушник",
      within: "ladegerät|手机壳|充电|耳机",
    }),
  },
  food: {
    search: "food and drinks",
    words: words({
      whole:
        "coffee|tea|snacks?|honey|wines?|sauces?|spices?|méz|borok|weine?|café en grano|miel|vins?|vinos?|especias|кофе|мёд|вино",
      from: "chocolat|kávé|csoki|fűszer|kaffee|schokolade|honig|шоколад",
      within: "咖啡|茶叶|巧克力|蜂蜜",
    }),
  },
  craft: {
    search: "stationery and craft supplies",
    words: words({
      whole:
        "stationery|notebooks?|(?:paper|daily|weekly) planners?|crafts?|yarns?|knitting|sewing|schreibwaren|papeterie|loisirs créatifs|papelería|manualidades",
      from: "papír|füzet|kézműves|fonal|bastel|канцеляр|рукодел",
      within: "文具|手工",
    }),
  },
  garden: {
    search: "plants and garden",
    words: words({
      whole:
        "plants?|flowers?|bouquets?|kerti|plantes?|fleurs?|plantas?|jardín|flores|цвет(?:ы|ок|ов)",
      from: "garden|növény|kertész|garten|blumen|jardin|растени|садов",
      within: "virág|pflanzen|植物|鲜花",
    }),
  },
} as const satisfies Readonly<Record<string, { search: string; words: RegExp }>>;

export type Aisle = keyof typeof AISLES;

/** Pure: the aisle most of a shop's products belong to, or null when their names don't say. */
export function aisleOf(names: readonly string[]): Aisle | null {
  let best: Aisle | null = null;
  let most = 0;
  for (const aisle of Object.keys(AISLES) as Aisle[]) {
    const n = names.filter((name) => AISLES[aisle].words.test(name)).length;
    if (n > most) [best, most] = [aisle, n];
  }
  return best;
}
