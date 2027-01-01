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
  instagram: [latin(String.raw`instagram|insta(?!\p{L})|ig(?!\p{L})`), /инстаграм/iu],
  facebook: [latin(String.raw`facebook|fb(?!\p{L})`), /фейсбук/iu],
  tiktok: [latin(String.raw`tik\s?tok`), /тик\s?ток|抖音/iu],
  youtube: [latin("youtube"), /ютуб/iu],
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

/** Google Maps is a listing, not the website, so it doesn't count as finding the site. */
const WEBSITE_WORDS = [
  latin(
    String.raw`web\s?sites?|web\s?pages?|web\s?shop|google(?!\s*(?:maps|térkép))|search|seo(?!\p{L})|honlap|weboldal|webseite|suchmaschine|página\s+web|sitio\s+web|buscador|site\s+(?:web|internet)|moteurs?\s+de\s+recherche`,
  ),
  /сайт|гугл(?!\s*карт)|网站|官网|搜索/iu,
];
const EMAIL_WORDS = [
  latin(String.raw`e-?mails?|newsletter|hírlevel|boletín|correos?\s+electrónicos?`),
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

/** Pure: what a limit's words name ("never on TikTok", "no Facebook ads"), whatever stands beside it. */
export function platformsRuledOut(words: string): string[] {
  return [
    ...Object.entries(PLATFORM_WORDS).flatMap(([code, res]) =>
      res.some((re) => re.test(words)) ? [code] : [],
    ),
    ...(GOOGLE.some((re) => re.test(words)) ? ["google"] : []),
    // Meta is both of its platforms.
    ...(META.test(words) ? ["facebook", "instagram"] : []),
  ];
}

/** Where a ban ends and a reason or an aside begins, beside the marks that end a part. */
const ASIDE =
  /[()–—]|\s-\s|(?<!\p{L})(?:because|since|while|weil|denn|porque|pues|puisque|parce\s+que|car|mert|потому|поскольку|ведь)(?!\p{L})|因为/giu;
/** Said of where they already are, or of what is enough: no ban of it. */
const CONTENT_WITH =
  /(?<!\p{L})(?:enough(?!\s+of)|sufficient|plenty(?!\s+of)|already\s+(?:have|on|use|there)|genug(?!\s+(?:von|mit))|reicht|reichen|genügt|(?:haben|sind)\s+(?:schon|bereits)|bastan?(?!\s+(?:de|ya))|suficiente|ya\s+(?:tenemos|tengo|estamos|estoy|usamos)|suffi(?:t|sent)|suffisant|(?:avons|ai|a|sommes|suis)\s+déjà|elég(?:\s+(?:az?|nekünk|nekem))|elég(?=\s*$)|már\s+(?:van|ott|fent)|хвата(?:ет|ло)|достаточно|уже\s+(?:есть|в|на))(?!\p{L})|够|已经?[有在]/iu;
/** Platforms in general: one named in the same breath is the one they are on as often as the one they mean. */
const ANY_PLATFORM =
  /(?<!\p{L})(?:platforms?|networks?|channels?|social\s+media|plattform\p{L}*|netzwerk\p{L}*|kan[aä]l\p{L}*|plataformas?|redes|canal(?:es)?|plateformes?|réseaux?|canaux|platform\p{L}*|csatorn\p{L}*|платформ\p{L}*|соцсет\p{L}*|канал\p{L}*)(?!\p{L})|平台|渠道/iu;
/** "Like TikTok": the platform is named as one of those ruled out. */
const SUCH_AS =
  /(?<!\p{L})(?:like|such\s+as|including|especially|wie|como|comme|például|mint|вроде|например|типа)\s*$|(?:像|比如|例如|包括)\s*$/iu;
/** Nothing but a "no": it says of the part before it ("TikTok? Never again."). */
const BARE_NO =
  /^(?:[\s"'“”„«»]|(?<!\p{L})(?:no|not|never|again|ever|nie|niemals|nicht|wieder|mehr|nunca|jamás|más|jamais|plus|soha|sem|többé|többet|нет|никогда|больше)(?!\p{L})|不|绝|永远)+$/iu;

/** Pure: the parts of an answer, a "never" that stands alone kept with the part it is about. */
export const partsOf = (words: string): string[] =>
  words
    // A comma inside a figure ends nothing.
    .replace(/(\d)[.,](?=\d)/gu, "$1\u2024")
    .replace(ASIDE, ", ")
    .split(CLAUSES)
    .reduce<string[]>(
      (parts, part) =>
        part.trim() === ""
          ? parts
          : BARE_NO.test(part) && parts.length > 0
            ? [...parts.slice(0, -1), `${parts.at(-1)} ${part}`]
            : [...parts, part],
      [],
    );

/**
 * Pure: the platforms a limit's words forbid, as against those they only
 * mention: "No TikTok, Instagram is where we belong" forbids TikTok. Words
 * with no "no" in them at all forbid what they name, for the limit itself is
 * the ban.
 */
export function platformsBanned(words: string): string[] {
  if (bansOnlyPlatforms(words)) return platformsRuledOut(words);
  const parts = partsOf(words);
  const says = parts.some(denies);
  const banned = parts.flatMap((part) => {
    if ((says && !denies(part)) || CONTENT_WITH.test(part)) return [];
    if (!ANY_PLATFORM.test(part)) return platformsRuledOut(part);
    return platformsRuledOut(part).filter((code) =>
      (code === "google" ? GOOGLE : PLATFORM_WORDS[code]!).some((re) => {
        const at = part.search(re);
        return at >= 0 && SUCH_AS.test(part.slice(0, at));
      }),
    );
  });
  return [...new Set(banned)];
}

/** Nothing but how a ban is said, so that a platform named beside them is the whole of what it bans. */
const BAN_NOT = wordSet(
  "no not never none don won wouldn nicht nie niemals kein keine keinen keinem keiner nunca jamás ningún ninguna sin pas jamais aucun aucune ne nem soha sose se не нет никогда никакой никакая никаких никакую",
);
const BAN_AROUND = wordSet(
  "i we want to be on in at the a an my our us use using run running place put buy buying pay paying for from of with go going will would like paid post posting t d again",
  "ich wir will wollen möchte möchten mag auf bei im zu der die das mit für werden wird machen schalten sein bezahlte bezahlten mehr gehen wieder",
  "yo nosotros quiero queremos estar en con de del la el los las hacer poner usar pagar pagados más para publicar",
  "je nous on veux voulons être sur avec des du le les faire mettre utiliser payer payante payantes plus l aller",
  "én mi az akarok akarunk szeretnék szeretnénk lenni fent legyek legyünk legyen ön en n ra re ban ben fizetett többé",
  "я мы хочу хотим быть в на с для давать делать запускать размещать платить платной платная платную больше использовать",
);
const BAN_JOINS = wordSet("or and nor oder und noch o y ni ou et vagy és или и");
/** Chinese isn't written in words: these are taken out, and nothing may be left. */
const BAN_CHINESE =
  /永远不|绝不|从不|不要|不想|不会|不|别|我们|我|在|上面|上|里|做|打|投放|投|发布|发|用|去|再|广告|付费|的/gu;
const BAN_ADS = latin(String.raw`werb(?:en|e|t)(?!\p{L})|pubs?(?!\p{L})|hirdess\p{L}*`);

function wordSet(...lists: string[]): ReadonlySet<string> {
  return new Set(lists.flatMap((l) => l.split(" ")));
}

/**
 * Pure: whether a ban is about the platforms it names and nothing else: "no
 * Facebook ads", "never on TikTok". Every other word has to be one that only
 * says the ban, in one clause. "Not even on Facebook", "no ads ever", a reason
 * or a second clause is no such ban: what it forbids may be much more.
 */
export function bansOnlyPlatforms(words: string): boolean {
  if (platformsRuledOut(words).length === 0) return false;
  const said = words.trim().replace(/^[\s"'“”„«»]+|[\s"'“”„«».!。！]+$/gu, "");
  if (/[^\p{L}\p{M}\s'’-]/u.test(said)) return false;
  // A platform with what is written onto its name: "Facebookon", "Facebook-Werbung".
  const marked = [...Object.values(PLATFORM_WORDS).flat(), ...GOOGLE, META].reduce(
    (s, re) =>
      s.replace(
        new RegExp(String.raw`(?:${re.source})[\p{Script=Latin}\p{Script=Cyrillic}]*`, "giu"),
        " \u0001 ",
      ),
    said,
  );
  const kinds = marked
    .replace(/\p{Script=Han}+/gu, (run) => {
      const ads = run.includes("广告") ? " ads " : " ";
      return /[不别]/u.test(run)
        ? ` no ${ads}${run.replace(BAN_CHINESE, "")} `
        : `${ads}${run.replace(BAN_CHINESE, "")} `;
    })
    .toLowerCase()
    .split(/[\s'’-]+/u)
    .filter(Boolean)
    .flatMap((w): ("platform" | "ads" | "not" | "join" | "unknown")[] => {
      if (w === "\u0001") return ["platform"];
      if (BAN_NOT.has(w)) return ["not"];
      if (BAN_JOINS.has(w)) return ["join"];
      if (BAN_ADS.test(w) || AD_WORDS.some((re) => re.test(w))) return ["ads"];
      return BAN_AROUND.has(w) ? [] : ["unknown"];
    });
  const said2 = (k: string | undefined) => k === "platform" || k === "ads";
  const nots = kinds.flatMap((k, i) => (k === "not" ? [i] : []));
  return kinds.every((k, i) => {
    if (k === "unknown") return false;
    // "No Facebook or Google ads": only platforms are joined, never "ads or Facebook".
    if (k === "join") {
      const before = kinds[i - 1] === "ads" ? kinds[i - 2] : kinds[i - 1];
      return before === "platform" && kinds[i + 1] === "platform";
    }
    // "No ads no Facebook" is two bans.
    if (k === "not" && i > nots[0]!) return !kinds.slice(nots[0], i).some(said2);
    return true;
  });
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

/** An answer up to its "not": "Facebook doesn't sell" speaks of Facebook, "not Facebook" of nothing. */
const beforeNot = (words: string): string =>
  words
    .split(CLAUSES)
    .map((clause) =>
      clause.slice(0, Math.min(...NOT_WORDS.map((re) => clause.search(re)).filter((n) => n >= 0))),
    )
    .join(", ");

/**
 * Pure: the one channel of theirs an answer in the owner's own words names,
 * by its id; null when it names none, several, or another place beside it
 * ("our shop, then Instagram"). `sellsLess`: the question was which one sells
 * too little, so "Facebook doesn't sell" names Facebook.
 */
export function channelMeant(
  words: string,
  channels: readonly (Parameters<typeof foundAt>[1] & { channel_id: string })[],
  { sellsLess = false }: { sellsLess?: boolean } = {},
): string | null {
  const text = sellsLess ? beforeNot(words) : words;
  const named = channels.filter((c) => foundAt(text, c) !== null);
  const [only] = named;
  if (only === undefined || named.length > 1) return null;
  const own = only.words?.trim() ?? "";
  // A group or an ad on it is not their page there.
  if (own === "" && only.type === "social_organic" && NOT_ITS_PAGE.some((re) => re.test(text)))
    return null;
  const website = only.type === "website";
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
  /^(?:none|no|nothing|not|nincs|nem|semmi|még|keine?|nichts|noch|nein|ningun[oa]?|nada|no|todav[ií]a|a[uú]n|aucune?|rien|non|pas|encore|нет|ничего|пока|没有|无|暂无|还没有)(?:[\s,.!。]+(?:yet|sincs|noch|nicht|keine?|no|encore|aucune?|rien|нет|ничего|nada|semmi|nincs|még|ningun[oa]))*[\s.!。]*$/iu;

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
    String.raw`post(?:s|ing|ed)?(?!\p{L})|publish\p{L}*|start\p{L}*|beg[aiu]n\p{L}*|poste[tn]?(?!\p{L})|gepostet|veröffentlich\p{L}*|angefangen|begonnen|gestartet|public\p{L}*|publi[eé]\p{L}*|empez\p{L}*|empiez\p{L}*|comenz\p{L}*|commenc\p{L}*|posztol\p{L}*|kezd\p{L}*|közz\p{L}*`,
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

/** One kind of post: none of those is not none at all. */
const ONE_FORMAT = [
  latin(
    String.raw`videos?(?!\p{L})|vídeos?(?!\p{L})|vidéos?(?!\p{L})|videó\p{L}*|reels?(?!\p{L})|clips?(?!\p{L})|shorts(?!\p{L})|stor(?:y|ys|ies)(?!\p{L})|történet\p{L}*|historias?(?!\p{L})|photos?(?!\p{L})|pictures?|images?(?!\p{L})|fotos?(?!\p{L})|fotó\p{L}*|kép(?:et|eket|ek)?(?!\p{L})|bild(?:er)?(?!\p{L})|imágenes`,
  ),
  /видео|фото|сторис|рилс|картин/iu,
  /视频|图片|照片/u,
];
/** How it was, not how it is. */
const ONCE =
  /(?<!\p{L})(?:used\s+to|before|earlier|früher|vorher|antes|avant|régen|korábban|előtte|раньше|прежде)(?!\p{L})|以前|之前/iu;

/** Whether one part of an answer says how often they post: "photos twice a week", never "open every day". */
function isPace(part: string): boolean {
  if (denies(part) || ONCE.test(part)) return false;
  if (readInterval(part).ok) return true;
  const posts = [...POSTS, ...ONE_FORMAT, ...Object.values(PLATFORM_WORDS).flat()];
  if (!posts.some((re) => re.test(part))) return false;
  const said = part.trim();
  return [...said.matchAll(/(?<=\s)\S|\p{Script=Han}/gu)].some(
    (m) => readInterval(said.slice(m.index)).ok,
  );
}
/** Pure: whether how often they post gives a pace anywhere: "no videos, photos twice a week". */
export const postsAtAPace = (words: string): boolean => words.split(CLAUSES).some(isPace);

/**
 * Pure: whether how often they post (8.1f), in the owner's own words, says
 * they don't: "not yet", "I stopped last year", "wir posten nichts". "Not
 * every day" says nothing of the kind, nor does "no videos, photos twice a
 * week": one format left out, or a pace given beside it, is no "no".
 */
export const saysNoPosts = (words: string): boolean =>
  NONE.test(words.trim()) ||
  words.split(CLAUSES).some((part, i, parts) => {
    const has = (res: readonly RegExp[]) => res.some((re) => re.test(part));
    if (has(HOW_OFTEN) || has(ONE_FORMAT)) return false;
    if (parts.some((p, n) => n !== i && isPace(p))) return false;
    // "We never stopped" is no stop; "no longer" holds a no of its own.
    const stop = has(STOPPED);
    if (stop)
      return !/(?<!\p{L})(?:never|nie|nunca|jamais|soha|никогда)(?!\p{L})|n['’]t\s+stop|从未/iu.test(
        part,
      );
    return has(POSTS) && (denies(part) || NOTHING.test(part));
  });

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
  const names = (part: string) => AD_WORDS.some((re) => re.test(part));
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
