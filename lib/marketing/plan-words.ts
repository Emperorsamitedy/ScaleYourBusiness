// Reading the owner's own words for the marketing plan (TASKS-MARKETING M-1):
// which channel an answer names, a distance in kilometres, whether ads are
// ruled out, whether a refund policy is a promise. Fixed word lists in the
// seven languages, no model. When the words don't plainly say it, the answer
// is "not said".

import { readInterval } from "../core/interval";
import { namesSpelledOut } from "./platform-names";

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

/** Pure: what a limit's words name ("never on TikTok", "no facebok ads"), whatever stands beside it. */
export function platformsRuledOut(typed: string): string[] {
  const words = namesSpelledOut(typed);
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
/** Nothing but a "no": it says of the part before it ("TikTok? Never again."). */
const BARE_NO =
  /^(?:[\s"'“”„«»]|(?<!\p{L})(?:no|not|never|again|ever|nie|niemals|nicht|wieder|mehr|nunca|jamás|más|jamais|plus|soha|sem|többé|többet|нет|никогда|больше)(?!\p{L})|不|绝|永远)+$/iu;

/** Nothing but a "yes", said the same way ("Instagram? Yes."). */
const BARE_YES =
  /^(?:[\s"'“”„«»]|(?<!\p{L})(?:yes|ok|okay|sure|ja|gern|gerne|sí|si|oui|igen|jöhet|да|можно)(?!\p{L})|[是好行])+$/iu;

/** Pure: the parts of an answer, each by itself. */
export const partsAlone = (words: string): string[] =>
  words
    // A comma inside a figure ends nothing.
    .replace(/(\d)[.,](?=\d)/gu, "$1\u2024")
    .replace(/(?<!\p{L})max\./giu, "max")
    .replace(ASIDE, ", ")
    .split(CLAUSES)
    .filter((part) => part.trim() !== "");

/** Pure: those parts with a "never" that stands alone kept with the one it is about. */
export const withBareNo = (parts: readonly string[]): string[] =>
  parts.reduce<string[]>(
    (kept, part) =>
      BARE_NO.test(part) && kept.length > 0
        ? [...kept.slice(0, -1), `${kept.at(-1)} ${part}`]
        : [...kept, part],
    [],
  );
/** The same for a "yes", said of a part that names a platform. */
const withBareYes = (parts: readonly string[]): string[] =>
  parts.reduce<string[]>(
    (kept, part) =>
      BARE_YES.test(part) && /[\ue000-\ue0ef]/u.test(kept.at(-1) ?? "")
        ? [...kept.slice(0, -1), `${kept.at(-1)} ${part}`]
        : [...kept, part],
    [],
  );
const partsOf = (words: string): string[] => withBareYes(withBareNo(partsAlone(words)));

/** Every platform a rule can name, each one character of its own while its words are read. */
const RULE_PLATFORMS = [...Object.keys(PLATFORM_WORDS), "google"];
const markOf = (code: string) => String.fromCharCode(0xe000 + RULE_PLATFORMS.indexOf(code));
const codeOf = (mark: string) => RULE_PLATFORMS[mark.charCodeAt(0) - 0xe000]!;
const isMark = (word: string) => /^[\ue000-\ue0ef]$/u.test(word);

/** The words with each platform's name, and what is written onto it ("Facebookon"), as one mark. */
function marked(words: string): string {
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

/** "Except", as one mark, wherever it stands before what it leaves out of the ban. */
const LEFT_OUT = "\ue0ff";
const EXCEPT =
  /(?<=(?:nothing|nowhere|anything|anywhere|everything|everywhere|all|platforms?|networks?|channels?)\s+)but(?!\p{L})|(?<!\p{L})(?:except(?:\s+for)?|besides|(?:apart|aside)\s+from|than(?!\s+enough)|au(?:ß|ss)er|bis\s+auf|als(?!\s+(?:genug|ausreichend))|salvo|excepto|menos|aparte\s+de|(?:más\s+)?que(?!\s+(?:suficiente|bast))|sauf|hormis|excepté|à\s+part|en\s+dehors\s+d[eu]|(?:plus\s+)?qu(?:e(?!\s+suffi)(?!\p{L})|['’])|kivéve|кроме|за\s+исключением)(?!\p{L})/giu;
/** The same, written after the name: "az Instagramon kívül". */
const EXCEPT_AFTER = wordSet("kívül kivételével \ue0ff");

/** Words that say nothing for or against a platform: between it and "is enough" only these may stand. */
const SAYS_NOTHING = wordSet(
  "is are s re ve m am be been on in at to the a an our my us me we i it that which this what where all for with just now then here as or both too also so still very quite more than ever thanks page pages account accounts profile profiles channel channels post posts video videos ads ad organic bring brings gives give do does",
  "ist sind uns mir wir ich unser unsere unserem unserer mein meine auf bei in im mit der die das den dem ein eine für es da ja völlig vollkommen aus oder auch mehr als noch seite seiten konto kanal beiträge werbung anzeigen",
  "es son está están nos me nosotros yo nuestro nuestra mi en con el la los las un una para lo ya o también más que página cuenta perfil canal",
  "est sont nous me moi notre nos mon ma sur avec le la les l un une pour c ça y ou aussi plus que bien page compte profil chaîne",
  "a az nekünk nekem mi én mienk saját is ott itt fent rajta egy meg vagy most oldal oldalunk fiók csatorna",
  "нам мне мы я у нас меня наш наша на в с это и или тоже пока вполне страница канал",
);
/** Said of what is enough, or good as it is. */
const ENOUGH_AS_IS = wordSet(
  "enough sufficient plenty fine good great ok okay works work allowed suffices yes sure",
  "genug reicht reichen genügt genügen ausreichend gut funktioniert okay ja gern gerne",
  "basta bastan suficiente suficientes bastante bien funciona sobra sí si",
  "suffit suffisent suffisant suffisants assez marche fonctionne oui",
  "elég elegendő bőven jó rendben működik igen jöhet mehet",
  "хватает хватило достаточно устраивает нормально хорошо работает да можно",
);
/** These say it of what stands before them: "enough TikTok!" and "too good for TikTok" are no praise. */
const AFTER_ITS_NAME = wordSet(
  "enough sufficient plenty fine good great ok okay works work allowed genug gut ausreichend assez si",
);
/** "Enough with TikTok", "ya basta", "ça suffit": had enough of it, not enough with it. */
const HAD_ENOUGH =
  /(?<!\p{L})(?:enough|genug|assez)\s+(?:with|mit|avec)|reicht['’\s]+(?:e?s)(?!\p{L})|(?<!\p{L})(?:ya\s+basta|ça\s+suffit|ca\s+suffit)(?!\p{L})/iu;
/** More than one is meant: "Instagram and Facebook are plenty". */
const SEVERAL = /(?<!\p{L})(?:are|sind|reichen|genügen|son|bastan|sont|suffisent)(?!\p{L})/iu;
/** Said of where they are or want to be; these verbs say "we" by themselves. */
const OURS = wordSet(
  "stay stick sticking keep",
  "tenemos tengo estamos estoy usamos uso seguimos",
  "avons ai sommes suis utilisons restons",
  "vagyunk vagyok használjuk használunk használom maradunk maradjunk maradok van szeretjük",
  "есть остаёмся остаемся используем",
);
/** And these only beside a "we" of the same language. */
const OURS_WITH_WE: readonly (readonly [ReadonlySet<string>, ReadonlySet<string>])[] = [
  [
    wordSet("have ve got use are re am m belong love like want prefer need"),
    wordSet("we i already"),
  ],
  [
    wordSet("haben habe nutzen nutze sind bin bleiben bleibe wollen will mögen mag lieben"),
    wordSet("wir ich schon bereits"),
  ],
  [wordSet("utilise reste aime"), wordSet("on")],
  [wordSet("happy content satisfied"), wordSet("are am re m")],
  [wordSet("zufrieden glücklich"), wordSet("sind bin")],
];
/** Only sure where every other word of the part is known too: "sick of TikTok already" is no praise. */
const AS_IT_IS = wordSet(
  "only just already always exclusively nur schon bereits immer ausschließlich solo sólo solamente únicamente exclusivamente siempre seulement uniquement exclusivement déjà toujours csak csakis kizárólag már mindig только лишь исключительно уже всегда",
);
/** Against it, without a "no": with one of these in the part, nothing in it is allowed. */
const AGAINST =
  /^(?:avoid|ban(?:s|ned)?$|forbid|prohibit|off$|away$|out$|against|hate|quit|leav|stop|delet|remov|block|trouble|problem|bad$|worse|worst|wast|sick$|annoy|doubt|nothing$|neither$|(?:ver)?meid|verzicht|verb[io]e?t|tabu|weg$|raus$|schlecht|ärger|hass|nichts$|weder$|kerül|tilos|tilt|rossz|baj$|gond$|utál|semmi|nincs|evit|prohib|fuera$|lejos$|mal[oa]?$|odi|nada$|ni$|tampoco|évit|interdit|loin$|arrêt|mauvais|déteste|rien$|ne$|n$|избег|запре|прочь|хватит|плох|ненави|ничего|ни$|нельзя|nowhere$|nirgend|sehol|sehov|nulle$|нигде$|никуда$)/u;
const AND = /(?<!\p{L})(?:and|und|és|y|e|et|и)(?!\p{L})|&|而且|并且/iu;

/** Chinese, which isn't written in words: enough as it is, or the ones they have. */
const ZH_AGAINST = /[不没别无勿禁避烦厌恨停]|受够|拒绝|远离|问题/u;
const ZH_ENOUGH =
  /[\ue000-\ue0ef]\s*(?:就|已经|也)*(?:足够|够|可以|挺好|很好|就好|就行|行|好|是)[用好了的]*\s*$/u;
const ZH_OURS =
  /(?:(?<!所)有|只|仅|已经?在|在用|坚持|留在|喜欢)\p{Script=Han}{0,3}\s*(?:[\ue000-\ue0ef][\s和与跟]*)+(?:就|已经|够|足够|可以|[上用好了的])*\s*$/u;
const ZH_EXCEPT =
  /除[了开去]?[在用]?((?:\s*[\ue000-\ue0ef][\s和与跟]*)+)上?(?:以外|之外|外)?(.*)$/u;

/** "…but never post there": a "no" that goes back to the platform named just before it. */
const GOES_BACK = [
  latin(
    String.raw`(?:there|(?:from|on|off|with|of)\s+it|for\s+us|dort|davon|damit|für\s+uns|ott|oda|onnan|arra|nekünk\s+való|ahí|allí|para\s+nosotros|là|pour\s+nous|там|туда|оттуда|для\s+нас)(?!\p{L})`,
  ),
  /那里|那儿|那上面|不适合/u,
];

interface RulePart {
  said: string;
  /** It follows the part before it after an "and". */
  joined: boolean;
}

const wordsIn = (said: string): string[] =>
  said
    .toLowerCase()
    .split(/[\s'’"“”„«»¿¡!?…-]+/u)
    .filter(Boolean);
const saysNo = (said: string): boolean =>
  denies(said) || wordsIn(said).some((w) => BAN_NOT.has(w) || AGAINST.test(w));

/** The platforms one part of a rule lets through; what it only names is not among them. */
function letThrough(part: string, beside: string | undefined): Set<string> {
  const marksIn = (words: readonly string[]) => new Set(words.join("").match(/[\ue000-\ue0ef]/gu));
  const besideNo = beside !== undefined && saysNo(beside);
  if (/\p{Script=Han}/u.test(part)) {
    const but = ZH_EXCEPT.exec(part);
    if (but) {
      const [before, after] = [part.slice(0, but.index), but[2]!];
      const alone = before.trim() === "" && /^[\s都就]*$/u.test(after);
      return ZH_AGAINST.test(before + after) || (alone && besideNo)
        ? marksIn([but[1]!])
        : new Set();
    }
    const fine = !ZH_AGAINST.test(part) && (ZH_ENOUGH.test(part) || ZH_OURS.test(part));
    return fine ? marksIn([part]) : new Set();
  }

  const words = wordsIn(part);
  const plain = (w: string) => isMark(w) || SAYS_NOTHING.has(w);
  // "Nothing except Instagram", and "except Instagram" beside "no new platforms".
  const at = words.indexOf(LEFT_OUT);
  if (at >= 0 && words.slice(at + 1).every(plain)) {
    const before = words.slice(0, at);
    const after = marksIn(words.slice(at + 1));
    if (after.size > 0)
      return saysNo(before.join(" ")) || (before.every((w) => SAYS_NOTHING.has(w)) && besideNo)
        ? after
        : new Set();
  }
  const last = words.findIndex((w, i) => i > 0 && EXCEPT_AFTER.has(w) && isMark(words[i - 1]!));
  if (last > 0)
    return saysNo(words.filter((_, i) => i !== last).join(" ")) || besideNo
      ? marksIn([words[last - 1]!])
      : new Set();

  if (saysNo(part) || HAD_ENOUGH.test(part)) return new Set();
  const content = (w: string, i: number) =>
    (ENOUGH_AS_IS.has(w) && (!AFTER_ITS_NAME.has(w) || words.slice(0, i).some(isMark))) ||
    OURS.has(w) ||
    OURS_WITH_WE.some(
      ([verbs, we]) =>
        verbs.has(w) && [words[i - 1], words[i + 1]].some((n) => n !== undefined && we.has(n)),
    );
  const known = (w: string, i: number) =>
    plain(w) || content(w, i) || AS_IT_IS.has(w) || OURS_WITH_WE.some(([verbs]) => verbs.has(w));
  // From the end back to the first word nobody knows: what is said of a platform has to end the part.
  const from =
    words.length - [...words].reverse().findIndex((w, i) => !known(w, words.length - 1 - i));
  const run = words.every(known) ? 0 : from;
  const tail = words.slice(run);
  return tail.some((w, i) => content(w, run + i)) ||
    (run === 0 && tail.some((w) => AS_IT_IS.has(w)))
    ? marksIn(tail)
    : new Set();
}

/**
 * Pure: the platforms a limit's words forbid. A platform a rule names is ruled
 * out, unless it stands in a part that is plainly content with it ("Instagram is
 * enough", "only Instagram") or leaves it out of the ban ("nothing but
 * Instagram") and says no "no" of it. Words nobody here knows let nothing
 * through: a post held back can still be made, one sent can't be taken back.
 */
export function platformsBanned(typed: string): string[] {
  const words = namesSpelledOut(typed);
  if (bansOnlyPlatforms(words)) return platformsRuledOut(words);
  const parts = partsOf(marked(words).replace(EXCEPT, ` ${LEFT_OUT} `)).flatMap((part) =>
    part
      .split(AND)
      .filter((said) => said.trim() !== "")
      .map((said, i): RulePart => ({ said, joined: i > 0 })),
  );
  const marks = (said: string) => said.match(/[\ue000-\ue0ef]/gu) ?? [];
  const takenBack = (i: number): boolean => {
    const next = parts[i + 1]?.said;
    return (
      next !== undefined &&
      marks(next).length === 0 &&
      saysNo(next) &&
      GOES_BACK.some((re) => re.test(next))
    );
  };
  const through = parts.map(({ said }, i) =>
    takenBack(i) ? new Set<string>() : letThrough(said, (parts[i - 1] ?? parts[i + 1])?.said),
  );
  // "Facebook and Instagram are enough", "only Facebook and Instagram": names alone go with what they are joined to.
  const bare = parts.map(
    ({ said }) =>
      marks(said).length > 0 && wordsIn(said).every((w) => isMark(w) || SAYS_NOTHING.has(w)),
  );
  const goesWith = (i: number): boolean => {
    let [from, to] = [i, i];
    while (bare[from - 1]) from -= 1;
    while (bare[to + 1]) to += 1;
    const before = parts[from - 1];
    const after = parts[to + 1];
    const withNext =
      after?.joined === true &&
      marks(after.said).length > 0 &&
      marks(after.said).every((m) => through[to + 1]!.has(m));
    const lastNamed = before && marks(before.said).at(-1);
    if (before === undefined || lastNamed === undefined) return withNext;
    // "No TikTok, Instagram and Facebook are plenty", and never "no TikTok and Instagram".
    if (withNext && !parts[from]!.joined && SEVERAL.test(after.said)) return true;
    return (
      parts.slice(from, to + 1).some((p) => p.joined) &&
      before.said.trim().endsWith(lastNamed) &&
      through[from - 1]!.has(lastNamed)
    );
  };
  return [
    ...new Set(
      parts.flatMap(({ said }, i) =>
        bare[i] && goesWith(i)
          ? []
          : marks(said)
              .filter((m) => !through[i]!.has(m))
              .map(codeOf),
      ),
    ),
  ];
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
export function bansOnlyPlatforms(typed: string): boolean {
  const words = namesSpelledOut(typed);
  if (platformsRuledOut(words).length === 0) return false;
  const said = words.trim().replace(/^[\s"'“”„«»]+|[\s"'“”„«».!。！]+$/gu, "");
  if (/[^\p{L}\p{M}\s'’-]/u.test(said)) return false;
  // A platform with what is written onto its name: "Facebookon", "Facebook-Werbung".
  const kinds = marked(said)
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
      if (isMark(w)) return ["platform"];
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

/**
 * What else an everyday ban of a platform says beside its "no": "please don't
 * post on TikTok", "Kérem, ne posztoljanak a TikTokra". Nothing about when, how
 * or how much is here, nor "only" or "just": those make it a rule for posting there.
 */
const POSTS_AROUND = wordSet(
  "please do does should shouldn must mustn let s us them want wants need ever any anything nothing is alone all costs whatsoever absolutely definitely posts content business shop team company brand",
  "bitte veröffentlichen veröffentliche veröffentlicht poste posten postet nichts etwas brauchen brauche kein",
  "favor publiques publique publiquen publicamos publico subir subas suban nada deseo",
  "veuillez publiez publie publier publions postez poste poster postons rien souhaite",
  "kérem kérlek kérjük kérek kérünk posztolj posztoljon posztoljanak posztoljatok posztoljunk posztolni posztolunk posztolok posztot bejegyzést tegyen tegyenek tegyél tegyünk teszünk közzé közzétenni kell kellene szabad használjuk használjunk használják használja használni jelenjünk jelenjen meg menjünk semmit semmi nálunk nekünk ki el",
  "пожалуйста публикуйте публикуй публиковать публикуем постить постите выкладывать выкладывайте выкладывай нужен нужно ничего",
);
/** Against it with no "no": "avoid TikTok", "kerüljük a TikTokot". With one ("don't forget TikTok") it says the opposite. */
const STAY_OFF = wordSet(
  "avoid avoiding off out away stop quit skip drop leave forget touch limits banned forbidden",
  "vermeiden vermeidet meiden weg raus fern stoppen tabu verboten",
  "evita evitar eviten evitemos fuera lejos prohibido",
  "évitez éviter évitons évite loin interdit",
  "kerülje kerüljék kerüld kerüljük kerüljétek kerülni kerüljön mellőzzük mellőzze mellőzzék hagyjuk hagyja hagyják távol tilos felejtsük",
  "избегать избегайте избегаем прочь запрещено",
);
/** May stand beside one of those: "stay away from", "keep us off", "maradjunk távol". */
const STAYS = wordSet(
  "stay staying keep steer clear halten haltet manténganse restez maradjunk maradjanak maradjon держаться",
);

/**
 * Pure: whether the platforms a part names are one list. "No TikToks on
 * Instagram" is about what is posted: two names are one ban only where they are joined.
 */
function oneList(part: string): boolean {
  const said = marked(namesSpelledOut(part));
  if (/\p{Script=Han}/u.test(said)) return true;
  const names = [...said.matchAll(/[\ue000-\ue0ef](?:\s+[\ue000-\ue0ef])*/gu)];
  return names.slice(1).every((m, i) => {
    const before = names[i]!;
    const between = said.slice(before.index + before[0].length, m.index);
    return wordsIn(between).some((w) => BAN_JOINS.has(w));
  });
}

/** Pure: whether one part says no to posting on the platform it names, and nothing else. */
function keepsOff(part: string): boolean {
  const said = marked(namesSpelledOut(part));
  if (!/[\ue000-\ue0ef]/u.test(said) || /\p{Script=Han}/u.test(said)) return false;
  const words = wordsIn(said).filter((w) => !isMark(w));
  const no = (w: string) => BAN_NOT.has(w) || w === "nothing" || w === "nincs" || w === "tilos";
  const off = words.filter((w) => w !== "tilos").some((w) => STAY_OFF.has(w));
  const known = (w: string) =>
    no(w) || [BAN_AROUND, BAN_JOINS, POSTS_AROUND, STAY_OFF, STAYS].some((set) => set.has(w));
  return off !== words.some(no) && words.every(known);
}

/**
 * Pure: the platforms some words plainly keep the business's own posts off:
 * "never on TikTok", "please don't post on TikTok", "TikTok? Never again".
 * `named` is for an answer where a bare name says it too ("what won't you try
 * again?" "TikTok"). A part about ads, a group or a shop there says nothing of
 * posts, and one with more in it ("no Instagram on Sundays") is no ban of the
 * platform. A list goes on through its commas while its last name is joined by
 * an "or": "never on TikTok, Facebook or YouTube".
 */
export function postsRefused(typed: string, named = false): string[] {
  const parts = withBareNo(partsAlone(typed));
  const refuses = (part: string): boolean =>
    !NOT_ITS_PAGE.some((re) => re.test(part)) &&
    !AD_WORDS.some((re) => re.test(part)) &&
    !BAN_ADS.test(part) &&
    oneList(part) &&
    (((named || saysNo(part)) && bansOnlyPlatforms(part)) || keepsOff(part));
  const onlyNames = (part: string): boolean => {
    const words = wordsIn(marked(namesSpelledOut(part)));
    return (
      words.some(isMark) && words.every((w) => isMark(w) || BAN_JOINS.has(w) || LIST_WORDS.has(w))
    );
  };
  const off = new Set<string>();
  parts.forEach((part, i) => {
    if (!refuses(part)) return;
    let end = i + 1;
    while (end < parts.length && onlyNames(parts[end]!) && !refuses(parts[end]!)) end += 1;
    const list = parts.slice(i + 1, end);
    const goesOn = list.some((p) => wordsIn(p).some((w) => OR_WORDS.has(w)));
    for (const p of [part, ...(goesOn ? list : [])])
      platformsRuledOut(p).forEach((x) => off.add(x));
  });
  return [...off];
}
/** What may stand before a name in a list of them. */
const LIST_WORDS = wordSet("on in at the auf bei en sur a az n ra re ban ben на в");
/** These go on with a "no"; an "and" may begin what is fine ("no TikTok, Instagram and Facebook"). */
const OR_WORDS = wordSet("or nor oder noch ni o ou vagy sem se или ни");

/** Every platform at once: "social media", "közösségi média", "соцсети". */
const ALL_SOCIAL = [
  latin(
    String.raw`social[\s-]?(?:media|networks?|networking|platforms?|channels?)|socials(?!\p{L})|sozial\p{L}*[\s-](?:medien|netzwerke\p{L}*|kanäle\p{L}*|plattformen)|(?:redes|medios|plataformas)\s+sociales|redes(?!\p{L})|(?:réseaux?|médias?)\s+socia(?:ux|l)|plateformes?\s+sociales?|(?:réseaux|plateformes)(?:\s+sociales)?(?!\p{L})|közösségi\s+(?:média|oldal|háló|felület|csatorn|platform)\p{L}*|(?:соц(?:иальн\p{L}*)?[\s-]?(?:сет|меди)\p{L}*)|соцсет\p{L}*`,
  ),
  /社交(?:媒体|平台|网络|软件)?|社媒/u,
];
/** What a plain ban of them may say beside its "no", the name and the words every ban uses. */
const ALL_AROUND = wordSet(
  "any all ever whatsoever please single presence have has need",
  "überhaupt gar irgendwelche keinerlei bitte alle brauchen",
  "ningún ninguna ningunas ningunos todas nada absoluto absolutamente ya queremos publiques publiquen publiquéis publicar",
  "aucun aucune tout tous du veut postez publiez poster publier",
  "semmi semmilyen semmiféle egyáltalán kell kellenek nincs legyenek kérek akarok kérünk posztolj posztoljatok posztoljunk posztolni",
  "вообще никаких никакие все всех надо нужны нужно",
);
/** Ruled out with no "no" of its own; with one beside it ("never avoid"), it says the opposite. */
const KEPT_OFF = wordSet(
  "off away out avoid against weg raus fern gegen fuera lejos contra loin contre kerüljük kerüljétek kerülni ellen прочь против",
);

/**
 * Pure: whether the rule plainly rules out every platform there is: "no social
 * media at all". One part of it has to say that and nothing else. With a word
 * more ("no new social media", "no social media at weekends") the owner weighs it.
 */
export function bansAllSocial(typed: string): boolean {
  return partsOf(marked(namesSpelledOut(typed)).replace(EXCEPT, ` ${LEFT_OUT} `)).some((part) => {
    // "No social media except Instagram": what is left out is read by platformsBanned.
    const said = part
      .replace(/[\ue000-\ue0ef]\s*(?:kívül|kivételével|\ue0ff)/giu, " ")
      .replace(/\ue0ff.*$/u, " ");
    if (!ALL_SOCIAL.some((re) => re.test(said))) return false;
    if (AD_WORDS.some((re) => re.test(said)) || BAN_ADS.test(said)) return false;
    const rest = ALL_SOCIAL.reduce((s, re) => s.replace(new RegExp(re.source, "giu"), " "), said);
    if (/\p{Script=Han}/u.test(rest))
      return (
        /[不别没勿禁]/u.test(rest) &&
        rest
          .replace(BAN_CHINESE, "")
          .replace(/[做搞碰玩开弄任何完全一律也都都所有没有\s]/gu, "") === ""
      );
    const words = wordsIn(rest);
    const off = words.some((w) => KEPT_OFF.has(w));
    const not = words.some((w) => BAN_NOT.has(w) || ALL_NONE.has(w));
    const known = (w: string) =>
      [BAN_NOT, BAN_AROUND, ALL_AROUND, ALL_NONE, KEPT_OFF].some((set) => set.has(w)) ||
      (OURS.has(w) && !SAYS_NOTHING.has(w)) ||
      (SAYS_NOTHING.has(w) && !AD_WORDS.some((re) => re.test(w)));
    return off !== not && words.every(known);
  });
}
/** "None of them", where the language says the "no" in the count. */
const ALL_NONE = wordSet(
  "keinerlei ningún ninguna nada semmi semmilyen semmiféle nincs aucun aucune rien zero nix никаких никакие ни tilos",
);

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
