// What a shop sells, as one of a few aisles (TASKS-TEDI 160). "Online shop"
// says nothing a video could be about: the first real read of it found dances
// and babies. Lamps or pet beds do. Only the aisle leaves the business, never
// a product's name, so one read still serves every shop that sells the same.

/** What is searched for, and the words that show an offer or a page is about it. */
export const AISLES = {
  home: {
    search: "home decor and lighting",
    words:
      /\blights?\b|\blighting|\blamps?\b|\bcandles?\b|home decor|\bdecor\b|\binterior|\bcushions?\b|\bcurtains?\b|\brugs?\b|\bvases?\b|\bfurniture|(?<!\p{L})lámp|világít|gyerty|dekor|díszpárna|függöny|szőnyeg|bútor|leuchte|\blampen?\b|kerze|teppich|vorh[aä]ng|möbel|lumière|luminaire|bougie|coussin|rideau|lámpara|iluminación|\bvelas?\b|cojín|cortina|светильник|ламп[аы]|свеч|декор|штор|灯|蜡烛|家居|装饰/iu,
  },
  storage: {
    search: "home storage and organisers",
    words:
      /\bstorage|organi[sz]ers?\b|vacuum bags?|compression bags?|declutter|tidy|tárol|rendszerező|rendező|vákuumzsák|aufbewahrung|rangement|almacenaje|organizador|хранени|органайзер|收纳/iu,
  },
  kitchen: {
    search: "kitchenware and tableware",
    words:
      /kitchen|cookware|\bpans?\b|\bknife|\bknives|\bmugs?\b|\bcups?\b|tableware|ceramic|konyh|bögre|tányér|kerámia|küche|tasse|teller\b|keramik|cuisine|vaisselle|céramique|cocina|\btazas?\b|cerámica|кухон|кухн|кружк|посуд|厨|杯|餐具/iu,
  },
  beauty: {
    search: "skincare and cosmetics",
    words:
      /skin ?care|cosmetic|make-?up|\bserums?\b|\bcream|shampoo|perfume|beauty|bőrápol|kozmetik|smink|hautpflege|kosmetik|parfüm|parfum|cosmétique|maquill|cosmétic|crema facial|косметик|уход за кожей|духи|护肤|化妆|香水/iu,
  },
  fashion: {
    search: "clothes and shoes",
    words:
      /cloth(?:es|ing)|fashion|\bdress(?:es)?\b|t-?shirts?\b|hoodie|\bjeans\b|\bshoes?\b|sneaker|\bbags?\b(?! sealer)|ruha|ruhá|divat|cipő|póló\b|táska|kleid|\bmode\b|schuhe|vêtement|chaussure|\bropa\b|zapat|\bmoda\b|одежд|обув|плать|服装|衣|鞋/iu,
  },
  jewellery: {
    search: "jewellery",
    words:
      /jewel|necklace|bracelet|earring|\brings?\b|ékszer|nyaklánc|karkötő|fülbevaló|schmuck|bijou|joyer|joyas|pendientes|украшени|серьг|首饰|珠宝/iu,
  },
  sport: {
    search: "sports and fitness gear",
    words:
      /fitness|\bgym\b|\byoga|dumbbell|resistance band|\bsports?\b|cycling|edzés|sportszer|súlyzó|hantel|deporte|musculation|спорт|фитнес|健身|运动/iu,
  },
  pets: {
    search: "pet supplies",
    words:
      /\bpets?\b|\bdogs?\b|\bcats?\b|\bpupp|\bkitten|kutya|macska|állatfelszerel|\bhunde?|katze|haustier|\bchien|\bchats?\b|animalerie|\bperros?\b|\bgatos?\b|mascota|собак|кошк|宠物|狗|猫/iu,
  },
  kids: {
    search: "toys and baby products",
    words:
      /\btoys?\b|\bbaby|\bbabies|toddler|\bkids?\b|játék|baba|gyerek|spielzeug|kinder|jouet|bébé|juguete|\bbebés?\b|игрушк|дет(?:ск|ей)|玩具|婴儿/iu,
  },
  gadgets: {
    search: "phone accessories and gadgets",
    words:
      /gadget|phone case|\bchargers?\b|headphone|earbud|power ?bank|\bcables?\b|smart ?watch|telefontok|töltő|fülhallgató|handyhülle|ladegerät|kopfhörer|coque de téléphone|chargeur|écouteurs|funda de móvil|cargador|auriculares|чехол|зарядк|наушник|手机壳|充电|耳机/iu,
  },
  food: {
    search: "food and drinks",
    words:
      /\bcoffee|\btea\b|chocolate|\bsnacks?\b|\bhoney|\bwine|\bsauces?\b|\bspices?\b|kávé|csoki|méz\b|\bbor\b|fűszer|kaffee|schokolade|honig|\bwein|café en grano|chocolat|\bmiel\b|\bvins?\b|\bvino|especias|кофе|шоколад|мёд|вино|咖啡|茶|巧克力|蜂蜜/iu,
  },
  craft: {
    search: "stationery and craft supplies",
    words:
      /stationery|notebook|planner|\bcrafts?\b|\byarn|knitting|sewing|papír|füzet|kézműves|fonal|schreibwaren|bastel|papeterie|loisirs créatifs|papelería|manualidades|канцеляр|рукодел|文具|手工/iu,
  },
  garden: {
    search: "plants and garden",
    words:
      /\bplants?\b|garden|flower|bouquet|növény|kert(?:i|észet)|virág|pflanzen|garten|blumen|\bplantes?\b|jardin|fleurs|\bplantas?\b|jardín|flores|растени|(?<!\p{L})сад|цвет(?:ы|ок)|植物|花/iu,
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
