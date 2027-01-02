// Reading the owner's own words for the marketing plan (TASKS-MARKETING M-1):
// which channel an answer names, a distance in kilometres, whether ads are
// ruled out, whether a refund policy is a promise. Fixed word lists in the
// seven languages, no model. When the words don't plainly say it, the answer
// is "not said".

import { readInterval } from "../core/interval";

/** A word may not start mid-word; Chinese is written without that border, also before one ("在Facebook上"). */
const latin = (words: string) =>
  new RegExp(String.raw`(?<!(?!\p{Script=Han})\p{L})(?:${words})`, "iu");

const PLATFORM_WORDS: Readonly<Record<string, readonly RegExp[]>> = {
  instagram: [
    latin(
      String.raw`instagram|inst[aá](?:n|nk|ra|s|t|r[oó]l|ban?|b[oó]l|val|hoz|n[aá]l|nak|ig)?(?!\p{L})|(?<![\d-])ig(?!\p{L})|инст[аеуы](?!\p{L})`,
    ),
    /инстаграм/iu,
  ],
  facebook: [latin(String.raw`facebook|fb(?!\p{L})`), /фейсбук|脸书/iu],
  tiktok: [latin(String.raw`tik\s?tok`), /тик\s?ток|抖音/iu],
  youtube: [latin("youtube"), /ють?юб|ютуб|油管/iu],
  linkedin: [latin("linkedin")],
  pinterest: [latin("pinterest")],
  whatsapp: [latin("whatsapp"), /вотсап|ватсап/iu],
  messenger: [latin("messenger")],
};
/** Places people sell or talk in that no list of ours has: read only to tell that two answers name the same one. */
const OTHER_PLACES: readonly (readonly RegExp[])[] = [
  [latin("telegram"), /телеграм|电报/iu],
  [latin("snap\\s?chat"), /снапчат/iu],
  [latin("nextdoor")],
  [latin("viber"), /вайбер/iu],
  [latin("discord"), /дискорд/iu],
  [latin("reddit"), /реддит/iu],
  [latin("twitter"), /твиттер|推特/iu],
  [latin("vkontakte"), /вконтакте/iu],
  [latin("we\\s?chat"), /微信/u],
  [/小红书/u],
  [latin("vinted")],
  [latin("etsy")],
  [latin("ebay")],
  [latin("amazon")],
];
/** Beside a platform's name, these make it something other than the business's own page there. */
const NOT_ITS_PAGE = [
  latin(
    String.raw`groups?(?!\p{L})|gruppen?(?!\p{L})|grup[oe]s?(?!\p{L})|groupes?(?!\p{L})|\p{L}*csoport\p{L}*|market\s?place|piactér\p{L}*|shops?(?!\p{L})|ads?(?!\p{L})|advert\p{L}*|werbung|anzeigen?|anuncios?|publicidad|publicités?|hirdet\p{L}*`,
  ),
  /\p{L}*gruppen?(?!\p{L})/iu,
  /групп|реклам|маркетплейс|群|广告/iu,
  // Somebody else's page: an influencer, a partner, a friend, family.
  latin(
    String.raw`influen[cs]\p{L}*|creators?(?!\p{L})|v?blogg?er\p{L}*|youtuber\p{L}*|tiktoker\p{L}*|partner\p{L}*|friend\p{L}*|some(?:one|body)|(?:other|another)\s+\p{L}+|(?:sister|brother|wife|husband|mother|father|daughter|son|cousin|mum|mom|dad)(?!\p{L})`,
  ),
  latin(
    String.raw`freund\p{L}*|jemand\p{L}*|fremde\p{L}*|andere\p{L}*|(?:schwester|bruder|frau|mann|mutter|vater|tochter|sohn)(?:e?s)?(?!\p{L})|amig[oa]s?(?!\p{L})|herman[oa]s?(?!\p{L})|espos[oa]|marido|hij[oa]s?(?!\p{L})|prim[oa](?!\p{L})|madre|padre|alguien|soci[oa]s?(?!\p{L})|creador\p{L}*|colabora\p{L}*|otr[oa]s?(?!\p{L})`,
  ),
  latin(
    String.raw`créat(?:eur|rice)\p{L}*|amie?s?(?!\p{L})|s(?:œ|oe)ur|frère|mari(?!\p{L})|femme|fille|fils|mère|père|quelqu|partenaire\p{L}*|autres?(?!\p{L})|véleményvezér\p{L}*|barát\p{L}*|nővér\p{L}*|húg\p{L}*|testvér\p{L}*|öcs\p{L}*|báty\p{L}*|férj\p{L}*|feleség\p{L}*|any(?:u|ám)\p{L}*|apám\p{L}*|lány\p{L}*|fi[aú]m\p{L}*|valaki\p{L}*|ismerős\p{L}*|más(?:ok)?(?!\p{L})`,
  ),
  latin(
    String.raw`инфлю[еэ]нс\p{L}*|блогг?ер\p{L}*|партн[её]р\p{L}*|друг(?:а|у|ом)?(?!\p{L})|друз\p{L}*|подруг\p{L}*|сестр\p{L}*|брат\p{L}*|муж(?:а|у|ем)?(?!\p{L})|жен[аыуе](?!\p{L})|мам[аыуе](?!\p{L})|пап[аыуе](?!\p{L})|доч\p{L}*|сын\p{L}*|чуж\p{L}*|кого-то|знаком\p{L}*`,
  ),
  /网红|达人|博主|朋友|[姐妹哥弟]|别人|合作|丈夫|妻子|老婆|老公/u,
];

/** A shop of their own on the web; on a marketplace it can also be their shop there. */
const ONLINE_SHOP = [
  latin(
    String.raw`on-?line[\s-]?(?:shops?|stores?)|e-?shops?(?!\p{L})|web\s?shops?|tiendas?\s+(?:online|en\s+línea|virtual)|(?:boutiques?|magasins?|shops?)\s+en\s+ligne|web-?(?:áruház|bolt|shop)\p{L}*|(?:интернет|онлайн)[\s-]?магазин\p{L}*`,
  ),
  /网店|网上商店|线上商?店/u,
];
/** Google Maps is a listing, not the website, so it doesn't count as finding the site. */
const WEBSITE_WORDS = [
  ...ONLINE_SHOP,
  latin(
    String.raw`web\s?sites?|web\s?pages?|web\s?shop|google(?!\s*(?:maps|térkép))|search|seo(?!\p{L})|honlap|weboldal|webseite|suchmaschine|página\s+web|sitio\s+web|buscador|site\s+(?:web|internet)|(?:our|my|notre|mon)\s+(?:own\s+)?site(?!\p{L})|moteurs?\s+de\s+recherche`,
  ),
  /сайт|гугл(?!\s*карт)|网站|官网|搜索/iu,
];
const EMAIL_WORDS = [
  latin(String.raw`e-?mails?|newsletter|hírlev[eé]l|boletín|correos?\s+electrónicos?`),
  /рассылк|邮件/iu,
];

const NOT_WORDS = [
  /(?<!\p{L})(?:no|not|never|nobody|none|without|nicht|kein\p{L}*|nie|niemand|nem|soha|senki|sem|pas|jamais|personne|aucun\p{L}*|nunca|nadie|ningun\p{L}*|ningún|не|нет|никто|никогда|никак\p{L}*)(?!\p{L})/iu,
  /n['’]t(?!\p{L})/iu,
  /[不没]/u,
];
export const denies = (text: string): boolean => NOT_WORDS.some((re) => re.test(text));

/** Parts of an answer that stand alone, so "not from Facebook, mostly Instagram" reads right. */
const CLAUSES =
  /[.,;:!?\n。，；！？、]|(?<!\p{L})(?:but|aber|sondern|hanem|pero|sino|mais|но)(?!\p{L})/iu;

/** The platforms some words name and don't rule out, in the order of our own list. */
function platformsNamed(words: string): string[] {
  const clauses = words.split(CLAUSES).filter((c) => !denies(c));
  return Object.entries(PLATFORM_WORDS).flatMap(([code, res]) =>
    clauses.some((c) => res.some((re) => re.test(c))) ? [code] : [],
  );
}

/**
 * Pure: the platforms a channel's own words name as the business's page there:
 * "Insta reels" is Instagram. That is reading a name, never a likeness, so a
 * platform that isn't on our list names none. Nor does a group, a shop or an
 * ad on one: nothing may be posted to the page because of those words.
 */
export const pagesNamed = (words: string | null): string[] =>
  words === null || NOT_ITS_PAGE.some((re) => re.test(words)) ? [] : platformsNamed(words);

const GOOGLE = [latin(String.raw`google(?!\s*(?:maps|térkép|reviews?))`), /гугл|谷歌/iu];
const META = /(?<!\p{L})meta(?!\p{L})/iu;

/** Every platform a rule can name, each one character of its own while its words are read. */
const RULE_PLATFORMS = [...Object.keys(PLATFORM_WORDS), "google"];
const markOf = (code: string) => String.fromCharCode(0xe000 + RULE_PLATFORMS.indexOf(code));
export const codeOf = (mark: string) => RULE_PLATFORMS[mark.charCodeAt(0) - 0xe000]!;
export const isMark = (word: string) => /^[\ue000-\ue0ef]$/u.test(word);

/** The words with each platform's name, and what is written onto it ("Facebookon"), as one mark. */
export function marked(words: string): string {
  const named: [readonly RegExp[], string[]][] = [
    ...Object.entries(PLATFORM_WORDS).map(([code, res]): [readonly RegExp[], string[]] => [
      res,
      [code],
    ]),
    [GOOGLE, ["google"]],
    // Meta is both of its platforms.
    [[META], ["facebook", "instagram"]],
  ];
  return named.reduce(
    (text, [res, codes]) =>
      res.reduce(
        (t, re) =>
          t.replace(
            new RegExp(String.raw`(?:${re.source})[\p{Script=Latin}\p{Script=Cyrillic}]*`, "giu"),
            // "Elég a TikTokból" is enough OF it: that ending is a word of its own.
            (m) => ` ${codes.map(markOf).join(" ")} ${/b[óőoö]l$/iu.test(m) ? "ból " : ""}`,
          ),
        text,
      ),
    words,
  );
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What a channel in the owner's own words is looked for by: a place it names, else those words themselves. */
function wordsOfOwn(own: string): readonly RegExp[] {
  const places = OTHER_PLACES.filter((res) => res.some((re) => re.test(own)));
  if (places.length > 0) return places.flat();
  const said = own.trim().replace(/\s+/g, " ");
  // Chinese is written without a space between words.
  const edge = /\p{Script=Han}/u.test(said)
    ? ["", ""]
    : [String.raw`(?<!\p{L})`, String.raw`(?!\p{L})`];
  return [new RegExp(`${edge[0]}${escaped(said)}${edge[1]}`, "iu")];
}

/** Pure: where in the owner's words the channel is named (0 first), or null when it isn't. */
export function foundAt(
  text: string | null,
  channel: {
    type: string | null;
    platform: string | null;
    /** The channel in the owner's own words, when it is none of our list. */
    words?: string | null;
  },
): number | null {
  if (text === null) return null;
  const listed =
    channel.type === "email"
      ? EMAIL_WORDS
      : channel.type === "website"
        ? WEBSITE_WORDS
        : channel.platform !== null
          ? PLATFORM_WORDS[channel.platform]
          : undefined;
  const own = channel.words?.trim() ?? "";
  const words = [...(listed ?? []), ...(own === "" ? [] : wordsOfOwn(own))];
  if (words.length === 0) return null;
  let start = 0;
  for (const clause of text.split(CLAUSES)) {
    if (!denies(clause)) {
      const at = words.map((re) => clause.search(re)).filter((n) => n >= 0);
      if (at.length > 0) return start + Math.min(...at);
    }
    start += clause.length + 1;
  }
  return null;
}

/** Selling face to face, by phone or through other people: a place of its own beside a platform's name. */
const IN_PERSON = [
  latin(
    String.raw`shops?(?!\p{L})|stores?(?!\p{L})|in[\s-]person|markets?(?!\p{L})|fairs?(?!\p{L})|phone|calls?(?!\p{L})|word\s+of\s+mouth|referr\p{L}*|recommend\p{L}*|laden|läden|geschäft\p{L}*|persönlich\p{L}*|markt(?!\p{L})|märkte\p{L}*|messen?(?!\p{L})|telefon\p{L}*|anruf\p{L}*|empfehl\p{L}*|mundpropaganda`,
  ),
  latin(
    String.raw`tiendas?(?!\p{L})|local(?!\p{L})|persona(?!\p{L})|mercad\p{L}*|ferias?(?!\p{L})|tel[eé]fono|llamadas?|boca\s+a|recomend\p{L}*|magasins?|boutiques?|personne|marchés?(?!\p{L})|foires?|téléphone|appels?|bouche\s+à|recommand\p{L}*|bolt\p{L}*|üzlet\p{L}*|személyes\p{L}*|piac\p{L}*|vásár(?:on|ok\p{L}*)?(?!\p{L})|szájr[oó]l|szájhagyomány\p{L}*|ajánl\p{L}*`,
  ),
  latin(
    String.raw`магазин\p{L}*|лично|рын(?:ок|к)\p{L}*|ярмар\p{L}*|телефон\p{L}*|звон\p{L}*|сарафан\p{L}*|рекоменд\p{L}*`,
  ),
  /店|线下|市场|集市|电话|口碑|推荐|当面/u,
];

/** "Everything except Instagram" speaks of all the others. */
const EXCEPTION =
  /(?<!\p{L})(?:except\p{L}*|excluding|other\s+than|(?:apart|aside)\s+from|besides|(?:all|any\p{L}*|every\p{L}*|nothing|none)\s+but|au(?:ß|ss)er|ausgenommen|abgesehen|bis\s+auf|kivéve|kivételével|kívül|salvo|excepto|(?:tod[oa]s?|cualquiera?|ningun[oa]?|ningún|nada)(?:\s+\p{L}+)?\s+menos|aparte\s+de|sauf|hormis|excepté|à\s+part|кроме|помимо|за\s+исключением)(?!\p{L})|除/iu;
/** It was so once, or is over: not what is so today. STOPPED and ONCE, below, say it too. */
const OVER =
  /(?<!\p{L})(?:dead|died|dying|gone|closed|ended|(?:ne\s+|n['’])\p{L}+\s+plus|plus\s+(?:rien|maintenant|jamais)|tot|gestorben|vorbei|muert[oa]|murió|cerrad[oa]|mort|morte|fini|fermée?|halott|meghalt|megszűnt|vége|bezárt\p{L}*|м[её]ртв\p{L}*|умер\p{L}*|закры\p{L}*)(?!\p{L})|死|完了|倒闭|关了|曾|过去/iu;
const WAS =
  /(?<!\p{L})(?:was|were|war|waren|era|eran|fue|fueron|était|étaient|volt|voltak|был|была|было|были)(?!\p{L})/iu;
/** Hoped for or planned: not where they sell today. */
const NOT_YET =
  /(?<!\p{L})(?:hopefully|soon|hoffentlich|bald|remélem|remélhetőleg|hamarosan|ojalá|pronto|bientôt|j['’]espère|надеюсь|скоро)(?!\p{L})|希望|很快|将来/iu;
/** "No doubt Instagram": the "no" is said of the doubt. */
const NO_DOUBT =
  /(?<!\p{L})(?:no\s+(?:doubt|question)|without\s+(?:an?y?\s+)?(?:doubt|question)|ohne\s+(?:zweifel|frage)|kein(?:e)?\s+(?:zweifel|frage)|sin\s+(?:duda|dudarlo)|sans\s+(?:aucun\s+)?(?:doute|hésiter)|nem\s+kérdés|без\s+(?:сомнени[йя]|вопросов))(?!\p{L})|毫无疑问|无疑|没问题/giu;

/** Nobody buys there, or no orders come from there: the "no" is said of the sales, and the channel is meant. */
const NO_SALES = [
  new RegExp(
    String.raw`(?:${NOT_WORDS[0]!.source}|n['’]t|nothing)[\s'’]+(?:\p{L}+[\s'’]+){0,2}?(?:buy\p{L}*|bought|sales?|sell\p{L}*|sold|orders?|com(?:es?|ing)|works?|(?:ver)?k[aä]uf\p{L}*|bestell\p{L}*|vesz\p{L}*|vásárol\p{L}*|vevő\p{L}*|rendel\p{L}*|elad\p{L}*|megy|jön|hoz|compra\p{L}*|vend\p{L}*|ventas?|pedidos?|achèt\p{L}*|achats?|ventes?|command\p{L}*|покуп\p{L}*|прода\p{L}*|заказ\p{L}*)(?!\p{L})`,
    "iu",
  ),
  /[不没无].*(?:买|卖|订单|销售|销量|成交)/u,
];
/** With one of these beside it, which channel sells too little can't be told. */
const NARROWER =
  /(?<!\p{L})(?:less|fewer|only|just|worse|complain\p{L}*|weniger|nur|menos|solo|sólo|moins|seulement|kevesebb\p{L}*|csak|меньше|только)(?!\p{L})|[只少]/iu;
const SELLS_ALL =
  /(?<!\p{L})(?:sells?\s+(?:everything|it\s+all|all|most|the\s+most)|(?:nothing|nobody|none)\s+else|verkauft\s+(?:alles|das\s+meiste|am\s+meisten)|sonst\s+(?:nichts|keiner)|(?:mindent|legtöbb\p{L}*)|semmi\s+más|vende\s+(?:todo|lo\s+más|más)|nada\s+más|ningún\s+otro|vend\s+(?:tout|le\s+plus)|rien\s+d['’]autre|aucun\s+autre|продаёт\s+вс[её]|продает\s+вс[её]|больше\s+ничего|остальное)(?!\p{L})|全靠|都靠|别的都|其他都/iu;
const SELLS_WELL =
  /(?<!\p{L})(?:well|fine|good|great|best|gut|bestens|besten|super|jól|legjobb\p{L}*|bien|mejor|mieux|хорошо|лучше)(?!\p{L})|好/iu;

/**
 * An answer up to its "not": "Facebook doesn't sell" speaks of Facebook, "not
 * Facebook" of nothing. "Nobody buys from Facebook" speaks of it too.
 */
const beforeNot = (words: string): string =>
  words
    .split(CLAUSES)
    .map((clause) =>
      NO_SALES.some((re) => re.test(clause)) && !NARROWER.test(clause)
        ? NOT_WORDS.reduce((c, re) => c.replace(new RegExp(re.source, "giu"), " "), clause)
        : clause.slice(
            0,
            Math.min(...NOT_WORDS.map((re) => clause.search(re)).filter((n) => n >= 0)),
          ),
    )
    .join(", ");

/**
 * Pure: the one channel of theirs an answer in the owner's own words names,
 * by its id; null when it names none, several, or another place beside it
 * ("our shop, then Instagram"). `sellsLess`: the question was which one sells
 * too little, so "Facebook doesn't sell" names Facebook. An exception
 * ("everything except Instagram") or what is over ("Instagram is dead") names
 * none: the plan quotes the words instead.
 */
export function channelMeant(
  words: string,
  channels: readonly (Parameters<typeof foundAt>[1] & { channel_id: string })[],
  { sellsLess = false }: { sellsLess?: boolean } = {},
): string | null {
  const sure = words.replace(NO_DOUBT, " ");
  if ([EXCEPTION, OVER, ONCE, NOT_YET, ...STOPPED].some((re) => re.test(sure))) return null;
  if (!sellsLess && WAS.test(sure)) return null;
  const text = sellsLess ? beforeNot(sure) : sure;
  if (sellsLess && (SELLS_WELL.test(text) || SELLS_ALL.test(sure))) return null;
  const named = channels.filter((c) => foundAt(text, c) !== null);
  const [only] = named;
  if (only === undefined || named.length > 1) return null;
  const own = only.words?.trim() ?? "";
  // A group or an ad on it is not their page there.
  if (own === "" && only.type === "social_organic" && NOT_ITS_PAGE.some((re) => re.test(text)))
    return null;
  const website = only.type === "website";
  // "Our online shop" is the website, unless a marketplace of theirs can be meant as well.
  if (
    website &&
    channels.some((c) => c.type === "marketplace") &&
    ONLINE_SHOP.some((re) => re.test(text))
  )
    return null;
  const said = text
    .split(CLAUSES)
    .filter((c) => !denies(c))
    // "Our web shop" is no shop beside the website.
    .map((c) =>
      website
        ? WEBSITE_WORDS.reduce((s, re) => s.replace(new RegExp(re.source, "giu"), " "), c)
        : c,
    );
  const places: (readonly RegExp[])[] = [
    ...Object.entries(PLATFORM_WORDS).flatMap(([code, res]) =>
      code === only.platform ? [] : [res],
    ),
    ...OTHER_PLACES,
    ...(website ? [] : [WEBSITE_WORDS]),
    ...(only.type === "email" ? [] : [EMAIL_WORDS]),
    IN_PERSON,
  ];
  const elsewhere = places.some(
    (res) =>
      !res.some((re) => re.test(own)) && said.some((clause) => res.some((re) => re.test(clause))),
  );
  return elsewhere ? null : only.channel_id;
}

/** The whole answer is "none" or "not yet", in one of the seven languages. */
const NONE =
  /^(?:none|no|nothing|not|nincs|nem|semmi|még|keine?|nichts|noch|nein|ningun[oa]?|nada|no|todav[ií]a|a[uú]n|aucune?|rien|non|pas|encore|нет|ничего|пока|没有|无|暂无|还没有|never|nope|nah|zero|not\s+at\s+all|niemals|nie|gar\s+nicht|überhaupt\s+nicht|soha|sosem?|sehogy|egyáltalán\s+nem|nunca|jamás|para\s+nada|jamais|pas\s+du\s+tout|никогда|нисколько|从不|从来不)(?:[\s,.!。]+(?:yet|sincs|noch|nicht|keine?|no|encore|aucune?|rien|нет|ничего|nada|semmi|nincs|még|ningun[oa]))*[\s.!。]*$/iu;

/** Pure: what the owner says they can show as proof is something, not "none yet". */
export const showsProof = (words: string | null): boolean =>
  words !== null && words.trim() !== "" && !NONE.test(words.trim());

/** How often, or when: with one of these, a "not" is about that and not about posting at all. */
const HOW_OFTEN = [
  latin(
    String.raw`often|much|many|regular\p{L}*|every|daily|weekly|monthly|always|enough|usual\p{L}*|weekend\p{L}*|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|when|if(?!\p{L})|oft|viel|regelmäßig\p{L}*|jede\p{L}*|täglich|immer|genug|wenn|wochenend\p{L}*|(?:mon|diens|donners|frei|sams|sonn)tags?`,
  ),
  latin(
    String.raw`much[oa]s?|menudo|regular\p{L}*|cada|siempre|diari\p{L}*|cuando|fines?\s+de|domingo\p{L}*|souvent|beaucoup|régul\p{L}*|chaque|toujours|quand|week|dimanche\p{L}*|tous\s+les|gyakran|sok\p{L}*|rendszeres\p{L}*|minden\p{L}*|mindig|naponta|hetente|amikor|ha(?!\p{L})|hétvég\p{L}*|vasárnap\p{L}*`,
  ),
  latin(
    String.raw`част\p{L}*|много|регулярн\p{L}*|кажд\p{L}*|всегда|когда|если|выходн\p{L}*|воскресень\p{L}*`,
  ),
  /经常|常|每|定期|总|周末|时候|很多/u,
];
const POSTS = [
  latin(
    String.raw`post(?:s|ing|ed)?(?!\p{L})|publish\p{L}*|start\p{L}*|beg[aiu]n\p{L}*|poste[tn]?(?!\p{L})|gepostet|veröffentlich\p{L}*|angefangen|begonnen|gestartet|publi\p{L}*|empez\p{L}*|empiez\p{L}*|comenz\p{L}*|commenc\p{L}*|posztol\p{L}*|kezd\p{L}*|közz\p{L}*`,
  ),
  latin(String.raw`публик\p{L}*|пост(?:а|ы|ов|им|ить|ил\p{L}*)?(?!\p{L})|пощу|нач(?:ал|ин)\p{L}*`),
  /发|开始/u,
];
const STOPPED = [
  latin(
    String.raw`stopped|quit(?!\p{L})|gave\s+(?:it\s+)?up|paused|any\s?more|no\s+longer|aufgehört|eingestellt|pausier\p{L}*|nicht\s+mehr|(?:lo\s+)?dej(?:é|amos)|par(?:é|amos)(?!\p{L})|ya\s+no(?!\p{L})|arrêt\p{L}*|abandonn\p{L}*|abbahagy\p{L}*|leáll\p{L}*|már\s+nem`,
  ),
  latin(String.raw`перестал\p{L}*|бросил\p{L}*|прекратил\p{L}*|больше\s+не`),
  /停了|停止|停更|不再/u,
];
const NOTHING = latin(String.raw`nothing|nichts|nada(?!\p{L})|rien(?!\p{L})|semmi\p{L}*|ничего`);

/** One kind of post: none of those is not none at all, unless it is neither moving nor still. */
const MOVING = [
  latin(
    String.raw`videos?(?!\p{L})|vídeos?(?!\p{L})|vidéos?(?!\p{L})|videó\p{L}*|reels?(?!\p{L})|clips?(?!\p{L})|shorts(?!\p{L})`,
  ),
  /видео|рилс|视频/iu,
];
const STILL = [
  latin(
    String.raw`photos?(?!\p{L})|pictures?|images?(?!\p{L})|fotos?(?!\p{L})|fotó(?!z)\p{L}*|kép(?:et|eket|ek)?(?!\p{L})|bild(?:er)?(?!\p{L})|imágenes`,
  ),
  /фото|картин|图片|照片/iu,
];
const ONE_FORMAT = [
  ...MOVING,
  ...STILL,
  latin(String.raw`stor(?:y|ys|ies)(?!\p{L})|történet\p{L}*|historias?(?!\p{L})`),
  /сторис/iu,
];
/** "No photos or anything": one kind named, and every other with it. */
const ANYTHING =
  /(?<!\p{L})(?:anything|irgend\p{L}*|sonst\s+(?:et)?was|nichts|bármi\p{L}*|semmi\p{L}*|nada|rien|ничего|что-либо)(?!\p{L})|任何|什么/iu;
/** Somebody else who does something: how often they do says nothing of the owner's own posts. */
const OTHER_PEOPLE =
  /(?<!\p{L})(?:customers?|clients?|people|others?|they|followers?|friends?|visitors?|guests?|buyers?|users?|competitors?|kund(?:e|en|in|innen)|leute|andere\p{L}*|freunde?|gäste|besucher|konkurren\p{L}*|ügyfel\p{L}*|vevő\p{L}*|vendég\p{L}*|emberek|mások|barát\p{L}*|követő\p{L}*|clientes?|gente|otr[oa]s|amig[oa]s|seguidor\p{L}*|gens|autres|ami(?:e?s)?|abonnés?|visiteurs?|клиент\p{L}*|покупател\p{L}*|люди|другие|друзья|гост\p{L}*|подписчик\p{L}*)(?!\p{L})|顾客|客户|客人|别人|人们|朋友|粉丝|大家/iu;
/** Making, sending or looking at something, which is not posting it. */
const NOT_POSTING =
  /(?<!\p{L})(?:tak(?:e|es|en|ing)|shoot\p{L}*|film\p{L}*|record\p{L}*|send\p{L}*|watch\p{L}*|check\p{L}*|scroll\p{L}*|us(?:e|ing)|mach(?:e|en)|dreh(?:e|en)|fotograf\p{L}*|schick\p{L}*|schau\p{L}*|nutz\p{L}*|fotóz\p{L}*|fényképez\p{L}*|készít\p{L}*|küld\p{L}*|néz\p{L}*|használ\p{L}*|hacemos|hago|sac(?:o|amos)|grab\p{L}*|envi\p{L}*|mir(?:o|amos)|us(?:o|amos)|prends|prenons|tourn(?:e|ons)|envoy\p{L}*|regard\p{L}*|utilis\p{L}*|снима\p{L}*|фотографир\p{L}*|отправля\p{L}*|смотр\p{L}*|использу\p{L}*)(?!\p{L})|[拍看刷寄]|使用/iu;
/** How it was, not how it is. */
const ONCE =
  /(?<!\p{L})(?:used\s+to|before|earlier|früher|vorher|antes(?!\s+(?:que|de))|avant(?!\s+tout)|régen|korábban|előtte|раньше|прежде)(?!\p{L})|以前|之前/iu;

const NOW =
  /(?<!\p{L})(?:now|today|jetzt|heute|most|ma|ahora|hoy|maintenant|сейчас|теперь)(?!\p{L})|现在/iu;

/** What a person says of their own posting, now, beside how often: no wish, no plan, no one else. */
const OWN_HABIT = [
  latin(
    String.raw`(?:we|i)['’](?:re|m)|(?:currently|now|already|regularly|always|just|only|almost|nearly|at\s+least|more\s+than|at\s+the\s+moment|post(?:ing)?|publish(?:ing)?|upload(?:ing)?|share|film\s+and|record\s+and|put\s+up|something|stuff|content|new|our\s+(?:team|staff|agency|assistant)(?:\s+posts)?)(?!\p{L})`,
  ),
  latin(
    String.raw`(?:jetzt|derzeit|aktuell|bereits|schon|regelmäßig|immer|nur|fast|mindestens|mehr\s+als|wir|ich|poste[n]?|veröffentliche[n]?|etwas|neue[ns]?|auf|unsere\s+agentur\s+postet)(?!\p{L})`,
  ),
  latin(
    String.raw`(?:most|jelenleg|már|rendszeresen|mindig|csak|szinte|legalább|több\s+mint|mi|én|posztolok|posztolunk|közzéteszek|közzéteszünk|teszek|teszünk|rakok|rakunk|ki|fel|valamit|új|az\s+ügynökségünk\s+posztol)(?!\p{L})`,
  ),
  latin(
    String.raw`(?:ahora|actualmente|ya|regularmente|siempre|solo|sólo|casi|al\s+menos|más\s+de|yo|nosotr[oa]s|publico|publicamos|posteo|posteamos|subo|subimos|algo|nuev[oa]s?|nuestra\s+agencia\s+publica)(?!\p{L})`,
  ),
  latin(
    String.raw`(?:maintenant|actuellement|déjà|régulièrement|toujours|seulement|presque|au\s+moins|plus\s+de|je|j['’]|nous|on|poste|postons|publie|publions|mets|mettons|quelque\s+chose|nouve(?:au|lle)s?|sur|notre\s+agence\s+publie)(?!\p{L})`,
  ),
  latin(
    String.raw`(?:сейчас|уже|регулярно|всегда|только|почти|как\s+минимум|не\s+реже|больше|я|мы|публикую|публикуем|пощу|постим|выкладываю|выкладываем|делаем\s+посты|что-то|новое|новые|наше\s+агентство\s+публикует)(?!\p{L})`,
  ),
  /现在|目前|已经|一直|都会|至少|几乎|我们|我|发布|发帖|发文|发|更新|内容|帖子?|条/gu,
];
const A_POST = latin(
  String.raw`posts?(?!\p{L})|poszt(?:ot|ok|okat)?(?!\p{L})|beitr[aä]ge?(?!\p{L})|publicaci(?:ón|ones)|publications?|пост(?:а|ы|ов)?(?!\p{L})`,
);

/**
 * Whether one part of an answer plainly says how often they post: the words of
 * a person's own present habit, the platforms and the kinds of post are taken
 * out, and what is left has to be how often and nothing else. Somebody else
 * ("my rival posts daily"), a wish, a plan or a word not known here stays in,
 * and then it isn't said.
 */
function isOwnPace(part: string): boolean {
  if (denies(part)) return false;
  const named = marked(part)
    .replace(/[\ue000-\ue0ef]/gu, " ")
    // "2 or 3 times a week", "2-3x a week": how often, either way.
    .replace(/(\d+)\s*(?:[-–]|to|or|bis|oder|vagy|a|o|à|ou|или|до|到|或|至)\s*(?=\d)/giu, " ")
    .replace(/(\d+)\s*[x×](?!\p{L})/giu, "$1 times ");
  const without = (words: string, kinds: readonly RegExp[], by: string) =>
    kinds.reduce((said, re) => said.replace(new RegExp(re.source, "giu"), by), words);
  // "3 posts a week" is three times a week; "posts twice a week" is twice.
  return [" ", " times "].some(
    (by) => readInterval(without(without(named, [A_POST, ...ONE_FORMAT], by), OWN_HABIT, " ")).ok,
  );
}

/**
 * Whether one part of an answer may say how often they post: enough for "we
 * don't post" not to be the whole of it, never for saying that they do.
 */
function isPace(part: string): boolean {
  const has = (res: readonly RegExp[]) => res.some((re) => re.test(part));
  if (denies(part) || ONCE.test(part) || OTHER_PEOPLE.test(part) || has(AD_WORDS)) return false;
  if (NOT_POSTING.test(part) && !has(POSTS)) return false;
  if (readInterval(part).ok) return true;
  if (!has([...POSTS, ...ONE_FORMAT, ...Object.values(PLATFORM_WORDS).flat()])) return false;
  // "Hetente háromszor posztolunk", "我们每周发两次": the pace stands around the verb.
  const around = POSTS.reduce(
    (said, re) => said.replace(new RegExp(re.source, "giu"), " "),
    part.replace(/我们|我/gu, ""),
  );
  return [part, around].some((words) => {
    const said = words.trim();
    return [...said.matchAll(/(?<=^|\s)\S|\p{Script=Han}/gu)].some(
      (m) => readInterval(said.slice(m.index)).ok,
    );
  });
}
/** Pure: whether how often they post gives a pace of their own anywhere: "no videos, photos twice a week". */
export const postsAtAPace = (words: string): boolean =>
  !ONCE.test(words) && words.split(CLAUSES).some(isOwnPace);

/**
 * Pure: whether how often they post (8.1f), in the owner's own words, says
 * they don't: "not yet", "I stopped last year", "wir posten nichts", "no videos
 * or photos". "Not every day" says nothing of the kind, nor does "no videos,
 * photos twice a week": one format left out, or a pace of their own given
 * beside it, is no "no".
 */
export function saysNoPosts(words: string): boolean {
  if (NONE.test(words.trim())) return true;
  const parts = words.split(CLAUSES);
  if (EXCEPTION.test(words) || parts.some(isPace)) return false;
  const has = (part: string, res: readonly RegExp[]) => res.some((re) => re.test(part));
  const plain = parts.some((part) => {
    if (has(part, HOW_OFTEN) || has(part, ONE_FORMAT)) return false;
    // "We never stopped" is no stop; "no longer" holds a no of its own.
    if (has(part, STOPPED))
      return !/(?<!\p{L})(?:never|nie|nunca|jamais|soha|никогда)(?!\p{L})|n['’]t\s+stop|从未/iu.test(
        part,
      );
    return has(part, POSTS) && (denies(part) || NOTHING.test(part));
  });
  if (plain) return true;
  const once = parts.findIndex((part) => ONCE.test(part) && has(part, POSTS));
  if (
    once >= 0 &&
    parts.slice(once + 1).some((part) => NOW.test(part) && (denies(part) || NOTHING.test(part)))
  )
    return true;
  // Neither moving nor still pictures, or none "or anything", and no kind that they do post.
  const formats = parts.filter((part) => has(part, ONE_FORMAT));
  const none = formats.every(
    (part) => denies(part) && !has(part, HOW_OFTEN) && !OTHER_PEOPLE.test(part),
  );
  return (
    none &&
    (formats.some((part) => ANYTHING.test(part)) ||
      (formats.some((part) => has(part, MOVING)) && formats.some((part) => has(part, STILL))))
  );
}

const KM =
  /(\d{1,3})\s*[-‑]?\s*(?:km(?!\p{L}|\/)|kilomet\p{L}*|kilómet\p{L}*|kilomèt\p{L}*|км|километр\p{L}*|公里|千米)/giu;

/** Pure: the one distance the owner gave, in whole kilometres; two different ones say nothing sure. */
export function kmIn(text: string): number | null {
  const found = new Set([...text.matchAll(KM)].map((m) => Number(m[1])));
  const [km] = found;
  return found.size === 1 && km !== undefined && km > 0 ? km : null;
}

const AD_WORDS = [
  latin(
    String.raw`ads?(?!\p{L})|adverts?(?!\p{L})|advertis\p{L}*|werb(?:ung|eanzeig)\p{L}*|anzeigen?(?!\p{L})|anuncios?|publicidad|publicités?|hirdet\p{L}*`,
  ),
  /реклам|广告/iu,
];

/** Paying for a post to be seen is an ad too, whatever it is called. */
const PAID_POSTS = [
  latin(
    String.raw`boost(?:s|ed|ing)?(?!\p{L})|(?:sponsored|promoted|paid)\s+(?:\p{L}+\s+)?(?:posts?|stor(?:y|ies)|content|reels?|videos?|tweets?|pins?)(?!\p{L})|promoting\s+(?:\p{L}+\s+)?posts?|ppc(?!\p{L})|(?:gesponserte?|beworbene?|bezahlte)\p{L}*\s+(?:beitr|post|stor|reel|video)\p{L}*|(?:szponzorált|fizetett|kiemelt)\s+(?:poszt|bejegyzés|tartalom|videó)\p{L}*|(?:publicaciones?|posts?|contenidos?)\s+(?:patrocinad|promocionad|pagad)\p{L}*|promocionar\s+\p{L}*\s*(?:publicaci|post)\p{L}*|(?:posts?|publications?|contenus?)\s+(?:sponsoris|payant|promu)\p{L}*|(?:booster|sponsoriser)(?!\p{L})`,
  ),
  latin(
    String.raw`таргет\p{L}*|(?:платн|спонсорск)\p{L}*\s+(?:пост|публикац)\p{L}*|продвижени\p{L}*|буст\p{L}*`,
  ),
  /推广|投流|投放|加热/u,
];
/** A campaign is one of ads unless it says it is emails or letters. */
const CAMPAIGN = latin(
  String.raw`campaigns?(?!\p{L})|kampagne\p{L}*|kampány\p{L}*|campañas?(?!\p{L})|campagnes?(?!\p{L})|кампани\p{L}*`,
);
const NO_AD_CAMPAIGN = [
  ...EMAIL_WORDS,
  latin(
    String.raw`mail\p{L}*|sms|letters?|flyers?|leaflets?|szórólap\p{L}*|brief\p{L}*|folletos?|смс|листовк\p{L}*`,
  ),
  /短信|传单/u,
];
const paysToBeSeen = (part: string): boolean =>
  [...AD_WORDS, ...PAID_POSTS].some((re) => re.test(part)) ||
  (CAMPAIGN.test(part) && !NO_AD_CAMPAIGN.some((re) => re.test(part)));

/**
 * Said of a thing that went well: a part of the answer that says so rules
 * nothing out. "Good" and its like count only where they end what is said:
 * "a good deal of money" and "a great waste" are no praise.
 */
const WENT_WELL = [
  latin(
    String.raw`fine|(?:good|great|ok(?:ay)?)(?=\s*(?:for\s+(?:me|us))?\s*$)|worked|paid\s+off|gut(?=\s*$)|funktioniert\p{L}*|in\s+ordnung|hat\s+(?:gut\s+)?geklappt|jó(?=\s*(?:volt\p{L}*)?\s*$)|jól(?!\p{L})|bevált\p{L}*|működ(?:ött|tek)|rendben|bien(?!\p{L})|buen[oa]s?(?=\s*$)|funcion(?:ó|aron|aba\p{L}*)|(?:a|ont)\s+(?:bien\s+)?(?:marché|fonctionné)`,
  ),
  latin(String.raw`хорош\p{L}*|неплох\p{L}*|нормальн\p{L}*|сработал\p{L}*|помогл\p{L}*`),
  /很好|有效|不错|还行/u,
];
/** Said of a thing that went badly, or cost too much: beside it, no praise is sure. */
const WENT_BADLY = [
  latin(
    String.raw`bad(?:ly)?(?!\p{L})|worse|worst|poor\p{L}*|terribl\p{L}*|awful\p{L}*|horribl\p{L}*|useless|disappoint\p{L}*|wast\p{L}*|nothing|los(?:t|e|es|ing|s|ses)(?!\p{L})|fail\p{L}*|cost\p{L}*|expensive|pricey|barely|hardly|only|once|less|little|few(?!\p{L})|zero|too\s+(?:much|many|long|slow)|scam`,
  ),
  latin(
    String.raw`schlecht\p{L}*|schlimm\p{L}*|miserab\p{L}*|nichts|verschwend\p{L}*|verlor\p{L}*|verlust\p{L}*|teu(?:er|re)\p{L}*|gekostet|kostet\p{L}*|kosten|kaum|wenig\p{L}*|umsonst|leider|enttäusch\p{L}*|nur(?!\p{L})|einmal`,
  ),
  latin(
    String.raw`mal(?:a|as|o|os|e)?(?!\p{L})|peor|fatal|nada(?!\p{L})|p[eé]rd\p{L}*|desperdici\p{L}*|car[oa]s?(?!\p{L})|cuest\p{L}*|poc[oa]s?(?!\p{L})|apenas|fracas\p{L}*|solo|sólo|mauvais\p{L}*|pire(?!\p{L})|rien(?!\p{L})|pertes?(?!\p{L})|gaspill\p{L}*|ch(?:er|ère)s?(?!\p{L})|coût\p{L}*|peu(?!\p{L})|échou\p{L}*|échec\p{L}*|déç\p{L}*|seulement`,
  ),
  latin(
    String.raw`rossz\p{L}*|semmi\p{L}*|pazar\p{L}*|kidobott|pénzkidobás\p{L}*|veszt\p{L}*|veszí\p{L}*|elvesz\p{L}*|veszteség\p{L}*|drág\p{L}*|kerül\p{L}*|alig|kev[eé]s\p{L}*|gyeng\p{L}*|hiába|csalód\p{L}*|csak(?!\p{L})|egyszer`,
  ),
  latin(
    String.raw`плох\p{L}*|хуже|ужасн\p{L}*|ничего|впустую|зря|потер\p{L}*|потрат\p{L}*|слив\p{L}*|слил\p{L}*|дорог\p{L}*|стоил\p{L}*|мало|едва|слаб\p{L}*|убыт\p{L}*|провал\p{L}*|разочаров\p{L}*|только|однажды`,
  ),
  /差|坏|糟|浪费|亏|损失|赔|贵|花|白|失败|少|只|仅/u,
];
/** A part that only goes on about the one before it: "Google ads, they were fine". */
const GOES_ON =
  /^\s*(?:and\s+)?(?:they|those|these|it|that|die|das|sie|es|el?l[oa]s|ils|elles|ça|azok?|ez(?:ek)?|они|это|它们?|这些?|那些?)(?!\p{L})/iu;

/**
 * Pure: whether "never try this again" (13.3c) names advertising. Each part is
 * read by itself: "Flyers. Google ads were fine" rules out flyers. The
 * question asks what not to repeat, so ads count as praised only where nothing
 * bad stands beside the praise: in doubt they stay ruled out.
 */
export function adsRuledOut(text: string | null): boolean {
  if (text === null) return false;
  const parts = text
    .split(/[.!?\n。！？]/u)
    .flatMap((sentence, at) => sentence.split(CLAUSES).map((part) => ({ part, at })));
  // "I will never stop ads" is no ban on them.
  const keeps =
    /(?<!\p{L})(?:never|won['’]?t|not)\s+(?:ever\s+)?(?:stop|quit|give\s+up)(?!\p{L})/iu;
  const names = (part: string) => paysToBeSeen(part) && !keeps.test(part);
  // "不错" is praise and holds a no of its own.
  const bad = (part: string) =>
    WENT_BADLY.some((re) => re.test(part)) || denies(part.replaceAll("不错", ""));
  const praised = (i: number): boolean => {
    const { at } = parts[i]!;
    const next = parts[i + 1];
    const goesOn = next !== undefined && GOES_ON.test(next.part);
    // What is said of these ads: this part, the rest of its sentence, and one that goes on about them.
    const about = parts.filter(
      (p, n) => n === i || (n > i && p.at === at && !names(p.part)) || (n === i + 1 && goesOn),
    );
    const said = [parts[i]!, ...(goesOn ? [next] : [])];
    return (
      said.some((p) => WENT_WELL.some((re) => re.test(p.part))) && !about.some((p) => bad(p.part))
    );
  };
  const named = parts.flatMap((p, i) => (names(p.part) ? [i] : []));
  return named.length > 0 && !named.some(praised);
}

/** Pure: a refund policy that names its days and refuses nothing is a promise that can be told. */
export const promisesReturns = (policy: string | null): boolean =>
  policy !== null && /\d/.test(policy) && !denies(policy);
