// Reading the owner's own words for the marketing plan (TASKS-MARKETING M-1):
// which channel an answer names, a distance in kilometres, whether ads are
// ruled out, whether a refund policy is a promise. Fixed word lists in the
// seven languages, no model. When the words don't plainly say it, the answer
// is "not said".

/** A Latin word may not start mid-word; other scripts are written without that border. */
const latin = (words: string) => new RegExp(String.raw`(?<!\p{L})(?:${words})`, "iu");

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
  /(?<!\p{L})(?:no|not|never|nobody|none|without|nicht|kein\p{L}*|nie|niemand|nem|soha|senki|sem|pas|jamais|personne|aucun\p{L}*|nunca|nadie|ningun\p{L}*|ningún|не|нет|никто|никогда)(?!\p{L})/iu,
  /n['’]t(?!\p{L})/iu,
  /[不没]/u,
];
const denies = (text: string): boolean => NOT_WORDS.some((re) => re.test(text));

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

/** Pure: what a limit's words name ("never on TikTok", "no Facebook ads"), whatever stands beside it. */
export function platformsRuledOut(words: string): string[] {
  const google = [latin(String.raw`google(?!\s*(?:maps|térkép|reviews?))`), /гугл|谷歌/iu];
  return [
    ...Object.entries(PLATFORM_WORDS).flatMap(([code, res]) =>
      res.some((re) => re.test(words)) ? [code] : [],
    ),
    ...(google.some((re) => re.test(words)) ? ["google"] : []),
    // Meta is both of its platforms.
    ...(/(?<!\p{L})meta(?!\p{L})/iu.test(words) ? ["facebook", "instagram"] : []),
  ];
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

/** The whole answer is "none" or "not yet", in one of the seven languages. */
const NONE =
  /^(?:none|no|nothing|not|nincs|nem|semmi|még|keine?|nichts|noch|nein|ningun[oa]?|nada|no|todav[ií]a|a[uú]n|aucune?|rien|non|pas|encore|нет|ничего|пока|没有|无|暂无|还没有)(?:[\s,.!。]+(?:yet|sincs|noch|nicht|keine?|no|encore|aucune?|rien|нет|ничего|nada|semmi|nincs|még|ningun[oa]))*[\s.!。]*$/iu;

/** Pure: what the owner says they can show as proof is something, not "none yet". */
export const showsProof = (words: string | null): boolean =>
  words !== null && words.trim() !== "" && !NONE.test(words.trim());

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

/** Said of a thing that went well: a part of the answer that says so rules nothing out. */
const WENT_WELL = [
  latin(
    String.raw`fine|good(?!\p{L})|great|ok(?:ay)?(?!\p{L})|worked|paid\s+off|gut(?!\p{L})|funktioniert\p{L}*|in\s+ordnung|hat\s+geklappt|jó(?!\p{L})|jól(?!\p{L})|bevált\p{L}*|működött|rendben|bien(?!\p{L})|buen[oa]s?(?!\p{L})|funcion(?:ó|aron|aba\p{L}*)|(?:a|ont)\s+(?:bien\s+)?(?:marché|fonctionné)`,
  ),
  /хорош|нормальн|сработал|помогл|很好|有效|不错|还行/iu,
];
/** A part that only goes on about the one before it: "Google ads, they were fine". */
const GOES_ON =
  /^\s*(?:they|those|these|it|that|die|das|sie|es|el?l[oa]s|ils|elles|ça|azok?|ez(?:ek)?|они|это|它们?|这些?|那些?)(?!\p{L})/iu;

/**
 * Pure: whether "never try this again" (13.3c) names advertising. Each part is
 * read by itself: "Flyers. Google ads were fine" rules out flyers. With ads
 * both ruled out and spoken well of, it isn't said that they were ruled out.
 */
export function adsRuledOut(text: string | null): boolean {
  if (text === null) return false;
  const parts = text.split(CLAUSES);
  // "不错" is praise and holds a no of its own.
  const well = (part: string | undefined): boolean =>
    part !== undefined &&
    WENT_WELL.some((re) => re.test(part)) &&
    !denies(part.replaceAll("不错", ""));
  const named = parts.flatMap((part, i) =>
    AD_WORDS.some((re) => re.test(part)) ? [{ part, next: parts[i + 1] }] : [],
  );
  return (
    named.length > 0 &&
    !named.some((n) => well(n.part) || (GOES_ON.test(n.next ?? "") && well(n.next)))
  );
}

/** Pure: a refund policy that names its days and refuses nothing is a promise that can be told. */
export const promisesReturns = (policy: string | null): boolean =>
  policy !== null && /\d/.test(policy) && !denies(policy);
