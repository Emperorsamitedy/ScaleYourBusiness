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

/** Pure: where in the owner's words the channel is named (0 first), or null when it isn't. */
export function foundAt(
  text: string | null,
  channel: { type: string | null; platform: string | null },
): number | null {
  if (text === null) return null;
  const words =
    channel.type === "email"
      ? EMAIL_WORDS
      : channel.type === "website"
        ? WEBSITE_WORDS
        : channel.platform !== null
          ? PLATFORM_WORDS[channel.platform]
          : undefined;
  if (!words) return null;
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

/** Pure: whether "never try this again" (13.3c) names advertising. */
export const adsRuledOut = (text: string | null): boolean =>
  text !== null && AD_WORDS.some((re) => re.test(text));

/** Pure: a refund policy that names its days and refuses nothing is a promise that can be told. */
export const promisesReturns = (policy: string | null): boolean =>
  policy !== null && /\d/.test(policy) && !denies(policy);
