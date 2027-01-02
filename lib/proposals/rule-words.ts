// What a rule in the owner's own words says (TASKS-TEDI 187), read whole or
// not at all. Two plain shapes are read: a ban ("No discounts", "Never on
// TikTok", "Soha ne legyünk TikTokon") and a ceiling ("Max 20% off"). Every
// word has to be one the tables below know, in one language from the first to
// the last; a word nobody listed, a condition, an exception or a platform they
// do want makes the rule unread, and an unread rule is shown to the owner
// before their yes. So a gap here costs a look, never a wrong "no" and never a
// silent "yes".
//
// To teach it a rule, give a word its class. No class and no shape is for one
// sentence alone. Pure: no model, no database.

import { codeOf, isMark, marked } from "../marketing/plan-words";
import { namesSpelledOut } from "../marketing/platform-names";

/** What a ban rules out. "there" is being on the platform at all. */
export type Banned = "discount" | "rise" | "ads" | "post" | "cold" | "spam" | "there" | "fresh";

export interface Ban {
  what: Banned;
  /** The platforms it is about; "social" is all of them; null is everywhere. */
  where: readonly string[] | "social" | null;
}

export type Rule =
  | { kind: "ceiling"; percent: number; /** The figure itself is allowed. */ inclusive: boolean }
  | {
      kind: "bans";
      bans: Ban[];
      /** It may reach further than the places it names. */ loose: boolean;
    };

/* ── the words ── */

/**
 * The classes. no: a "no"; not: the one that also contrasts ("Instagram, not
 * ads"); nil: "nothing", which beside a name is one thing more; off: rules out
 * without a "no"; any: Hungarian's "no … at all", which its "ne" says again; we, say, link: say nothing by
 * themselves; do: a verb for what the class beside it names.
 */
type Class =
  | (
      | "no"
      | "any"
      | "nil"
      | "not"
      | "off"
      | "we"
      | "say"
      | "link"
      | "and"
      | "more"
      | "new"
      | "place"
      | "social"
    )
  | ("discount" | "ads" | "adsDo" | "pay" | "buy" | "post" | "postDo" | "price" | "raise" | "lower")
  | (
      | "rise"
      | "cold"
      | "spam"
      | "elsewhere"
      | "over"
      | "most"
      | "upto"
      | "under"
      | "at"
      | "bigger"
      | "ok"
      | "keep"
    );

type Words = Partial<Record<Class, string>>;

/** Places people sell or talk in that ScaleX makes nothing for: read, and never a reason for silence. */
const ELSEWHERE =
  "snapchat, threads, twitter, x, telegram, discord, reddit, twitch, mastodon, bluesky, etsy, ebay, amazon, viber, vinted";

/**
 * Words apart by commas, accents left out. "~" takes a Hungarian noun's
 * endings. English and Hungarian are the languages in use; the other five hold
 * what was read before and take no new words.
 */
const LANGUAGES: readonly Words[] = [
  {
    no: "no, never",
    nil: "nothing, none, nowhere",
    not: "not",
    off: "avoid, avoiding, stop, stay off, stay away from, keep off, keep us off, keep away from, forbidden, banned, off limits, is not for us, are not for us, is not allowed, are not allowed, is forbidden, are forbidden, is banned, are banned",
    we: "we, i",
    say: "want, want to, do, doing, be, is, go, use, using, run, running, start, open, make, give, giving, offer, offering, send, sending, allow, allowed, should, must, may, can, will, would, d, ll, get, put, accept, go for",
    keep: "keep, stay",
    link: "the, a, an, any, ever, please, pls, again, at all, on, in, to, of, for, from, with, our, my, us, for us, it, that, s, cent, penny, whatsoever, anywhere, business, full stop, period",
    and: "and, or, nor",
    more: "more",
    bigger: "higher, bigger, greater",
    ok: "fine, ok, okay, are",
    new: "new, other, any other",
    place:
      "platform, platforms, channel, channels, network, networks, page, pages, account, accounts, profile, profiles",
    social:
      "social media, social network, social networks, social networking, social platforms, social channels, socials",
    discount:
      "discount, discounts, discounting, sale, sales, promotion, promotions, promo, promos, markdown, markdowns, price cut, price cuts, price reduction, price reductions, reductions, coupon, coupons, voucher, vouchers",
    ads: "ad, ads, advert, adverts, advertisement, advertisements, advertising, paid ads, paid ad, paid advertising",
    adsDo: "advertise",
    pay: "pay, paid, paying, spend, spend money",
    buy: "buy, buying",
    post: "posts",
    postDo: "post, posting, publish, publishing, upload, uploading",
    price: "price, prices",
    raise: "raise, raising, increase, increases, increasing, hike, hikes",
    lower: "lower, lowering, cut, cutting, reduce, reducing, drop, dropping",
    cold: "cold email, cold emails, cold emailing, cold call, cold calls, cold calling, cold outreach, cold message, cold messages, unsolicited email, unsolicited emails, unsolicited message, unsolicited messages",
    spam: "spam, spamming",
    over: "more than, higher than, bigger than, greater than, deeper than, larger than, over, above, beyond, past, exceed, exceeding",
    most: "max, maximum, at most, at the most, at the very most, limit, limited to, cap, capped at, ceiling, tops, the most",
    upto: "up to",
    under: "under, below, less than",
  },
  {
    no: "ne, soha, sose, sosem, se, sem, nincs, nincsen, semmikepp, semmikeppen, soha tobbe",
    any: "semmilyen, semmifele",
    nil: "semmi, semmit",
    not: "nem",
    off: "tilos, keruljuk, keruld, keruljetek, kerulni, maradjunk tavol, maradj tavol",
    we: "mi",
    say: "akarok, akarunk, kell, kellenek, kerek, kerunk, szeretnek, szeretnenk, legyen, legyenek, legyunk, legyel, lenni, lehet, lehessen, mehet, menjunk, menjen, menj, menjetek, menni, hasznaljunk, hasznaljuk, hasznalj, hasznald, hasznalunk, hasznalni, csinaljunk, csinalj, csinalunk, adjunk, adj, adjatok, adunk, adok, adni, adhatsz, inditsunk, indits, nyissunk, nyiss, kuldj, kuldjunk, kuldjetek, kuldunk, kuldeni, futtass, futtassunk, futtatunk",
    keep: "maradjon, maradjunk, tartsunk, tarts, tartsuk, tartsd",
    link: "a, az, egy, is, mar, kerem, legy szives, nekunk, nalunk, fent, ra, re, n, on, en, ot, et, at, t, os, es, as, ban, ben, ba, be, rol, hoz, hez, nek, nak, val, vel, unk, nk",
    and: "es, vagy, meg, valamint",
    more: "tobb, tobbet, tobbe",
    bigger: "nagyobb, nagyobbat, magasabb, magasabbat",
    ok: "rendben, oke",
    new: "uj, ujabb, mas, masik, egyeb",
    place: "platform~, csatorna~, felulet~, oldal~, fiok~",
    social:
      "kozossegi media~, kozossegi oldal~, kozossegi halo~, kozossegi halozat~, kozossegi felulet~, kozossegi platform~, kozossegi csatorna~",
    discount:
      "kedvezmeny~, akcio~, akciozzunk, akciozz, akciozunk, akciozni, learazas~, learazzunk, arleszallitas~, arengedmeny~, engedmeny~, arcsokkentes~, kupon~",
    ads: "hirdetes~, reklam~, fizetett hirdetes~, fizetett reklam~",
    adsDo:
      "hirdess, hirdessunk, hirdessetek, hirdetunk, hirdetek, hirdetni, hirdessen, reklamozz, reklamozzunk, reklamozunk, reklamozni",
    pay: "fizess, fizessunk, fizetunk, fizetek, fizetni, kolts, koltsunk, koltunk, koltok, kolteni",
    post: "poszt~, bejegyzes~",
    postDo:
      "posztolj, posztoljunk, posztoljatok, posztolunk, posztolok, posztolni, posztoljon, posztoljanak, tegyel ki, tegyunk ki, tegyetek ki, tegyen ki, tegyenek ki, teszunk ki, kitenni, tegyel ki semmit, tegyunk ki semmit, tegyetek ki semmit, tegyen ki semmit, tegyenek ki semmit",
    price: "ar~",
    raise: "emelj, emeljunk, emeljetek, emeld, emeljuk, emelunk, emelni, emeles~",
    lower: "csokkents, csokkentsunk, csokkentsd, csokkentsuk, csokkentunk, csokkenteni",
    rise: "aremeles~",
    cold: "hideg email~, hideg e mail~, hideghivas~, hideg hivas~, hideg megkereses~, keretlen uzenet~, keretlen email~, keretlen level~",
    spam: "spam~, spamelj, spameljunk, spamelni",
    over: "tobb mint, tobbet mint, nagyobb mint, nagyobbat mint, magasabb mint, felett, folott, fole, feletti, folotti, meghalado, meghaladja, haladja meg",
    most: "max, maximum, maximalisan, maximalis, legfeljebb, plafon, plafonja, hatar, felso hatar, korlat",
    upto: "ig",
    under: "alatt, alatti, ala",
    at: "nal, nel",
  },
  {
    no: "nie, niemals, kein, keine, keinen, keinem, keiner, keinerlei, gar keine",
    nil: "nichts, nirgends",
    not: "nicht",
    off: "finger weg von",
    we: "wir, ich",
    say: "wollen, will, mochte, mochten, sein, ist, machen, werden, wird, gehen, geben, gewahren, schalten, darf, sollen",
    link: "auf, bei, im, in, zu, der, die, das, den, dem, mit, fur, von, unser, unsere, wieder, ein, eine, einen, bitte, uberhaupt",
    and: "oder, und, noch",
    more: "mehr",
    new: "neue, neuen, andere, anderen",
    place: "plattform, plattformen, kanal, kanale, netzwerke, seite, konto",
    social: "social media, soziale medien, sozialen medien, soziale netzwerke, sozialen netzwerke",
    discount: "rabatt, rabatte, rabatten, nachlass, nachlasse",
    ads: "werbung, anzeigen, bezahlte werbung, bezahlte anzeigen",
    adsDo: "werben",
    over: "mehr als, hoher als, grosser als, uber",
    most: "max, maximal, maximum, hochstens, maximaler, maximale, obergrenze, limit, grenze, schluss",
    upto: "bis, bis zu, nur bis",
    under: "unter",
  },
  {
    no: "nunca, jamas, ningun, ninguna, sin, ni",
    nil: "nada",
    not: "no",
    we: "nosotros, yo",
    say: "quiero, queremos, estar, hacer, poner, usar, es, dar, damos, hacemos, ser",
    link: "en, el, la, los, las, un, una, de, del, al, para, con, nuestro",
    and: "o, y",
    more: "mas",
    place: "canal, cuenta, pagina",
    social: "redes sociales, redes, medios sociales",
    discount: "descuento, descuentos, rebaja, rebajas",
    ads: "anuncios, anuncio, publicidad",
    over: "mas de, mas del, mas que, superior a, superiores a, por encima de, por encima del",
    most: "maximo, como maximo, limite, tope",
    upto: "hasta, hasta el",
  },
  {
    no: "jamais, aucun, aucune, sans, ni",
    nil: "rien",
    not: "pas, ne, non",
    we: "nous, on, je",
    say: "veux, veut, voulons, etre, aller, faire, mettre, utiliser, est, c, donner",
    link: "sur, de, d, des, du, le, la, les, l, un, une, avec, en, a, notre",
    and: "ou, et",
    more: "plus",
    place: "chaine, compte, page",
    social: "reseaux sociaux, reseau social, medias sociaux",
    discount: "remise, remises, reduction, reductions, rabais",
    ads: "publicite, publicites, pub, annonces",
    over: "plus de, au dela de, au dela des, superieure a, superieur a, au dessus de",
    most: "max, maximum, au plus, plafond, limite, maximale",
    upto: "jusqu a, jusqu",
  },
  {
    no: "никогда, нет, никакой, никаких, никакие, никакого, никакую, без, ни",
    nil: "ничего",
    not: "не",
    we: "мы, я",
    say: "хочу, хотим, быть, делать, давать, должна, это, даем, делаем",
    link: "в, на, с, для, у, нас, наш, наша",
    and: "или, и",
    more: "больше",
    place: "канал, канала, страница",
    social: "соцсетей, соцсети, социальных сетей, социальные сети",
    discount: "скидка, скидки, скидку, скидок, скидкой",
    ads: "реклама, рекламы, рекламу",
    over: "более, выше, больше чем, свыше",
    most: "максимум, максимальная, предел, потолок, лимит",
    upto: "до",
  },
  {
    no: "从不, 绝不, 永不, 不要, 不做, 不用, 不打, 不想, 别, 不",
    we: "我们, 我",
    say: "搞, 用, 去, 打, 投, 发, 是, 要, 想",
    link: "在, 做, 上, 上面, 里, 的, 再, 任何, 们",
    and: "和, 或, 或者",
    place: "频道, 账号",
    social: "社交媒体, 社交平台, 社交网络, 社媒",
    discount: "折扣, 优惠, 打折, 降价, 促销",
    ads: "广告, 付费广告",
    over: "超过, 高于, 大于, 多于",
    most: "最多, 最高, 上限, 封顶, 最高折扣, 至多",
  },
];

const fold = (text: string): string =>
  text.normalize("NFKC").toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/\p{M}/gu, "");

/** What a Hungarian noun may carry and stay the same word: its own, a case, both. */
const ENDINGS =
  "(?:ja|je|a|e)?(?:[aeiou]?(?:t|k|m|d|s|i|nk|nket|nkat|ket|kat))?(?:[aeiou]?(?:t|ra|re|rol|ba|be|ban|ben|bol|n|nak|nek|val|vel|al|el|nal|nel|hoz|hez|ert|ig))?";

interface Lexicon {
  /** Whole words and phrases to their class. */
  exact: ReadonlyMap<string, Class>;
  /** Nouns with their endings. */
  ending: readonly (readonly [RegExp, Class])[];
  /** Chinese, longest first: it isn't written in words. */
  han: readonly string[];
}

const LEXICONS: readonly Lexicon[] = LANGUAGES.map((words) => {
  const listed = (Object.entries({ elsewhere: ELSEWHERE, ...words }) as [Class, string][]).flatMap(
    ([c, list]) => list.split(", ").map((w) => [fold(w), c] as const),
  );
  const exact = new Map(listed.filter(([w]) => !w.endsWith("~")));
  return {
    exact,
    ending: listed
      .filter(([w]) => w.endsWith("~"))
      .map(([w, c]) => [new RegExp(`^${w.slice(0, -1)}${ENDINGS}$`, "u"), c] as const),
    han: [...exact.keys()]
      .filter((w) => /\p{Script=Han}/u.test(w))
      .sort((a, b) => b.length - a.length),
  };
});

/* ── the words of one rule, each with its class ── */

interface Token {
  /** "name": a platform; "#": the percentage; ",": one part ends and another begins. */
  is: Class | "name" | "#" | ",";
  /** The platform's code, for a name. */
  code?: string;
}

const FIGURE =
  /(\d{1,3}(?:[.,]\d+)?)\s*-?\s*(?:%|per\s?cent|prozent|por\s?ciento|pour\s?cent|szazalek|процент\p{L}{0,2}|个百分点)(?:\s*off(?!\p{L}))?/gu;
const NOT =
  /(?<!\p{L})(?:(?:do|does|wo|ca|should|must|would|could)n'?t|cannot|(is|are)n'?t)(?!\p{L})/gu;

/** The text in plain words, its marks as words of their own; null with a sign in it nobody reads. */
function plain(typed: string): { words: string[]; figures: number[] } | null {
  const figures: number[] = [];
  const said = fold(marked(namesSpelledOut(typed.trim())))
    .replace(/[’‘`´]/g, "'")
    .replace(/^["“”„«»'\s]+|["“”„«»'\s]+$/gu, "")
    .replace(FIGURE, (_, n: string) => {
      figures.push(Number(n.replace(",", ".")));
      return " # ";
    })
    .replace(NOT, (_, be: string | undefined) => ` ${be ?? ""} not `)
    .replace(/(?<!\p{L})max\./gu, "max ")
    .replace(/[.!]+$/u, "")
    .replace(/[.;!\n]+|\s[-–—]+\s|[–—、，。；！]/gu, " , ")
    .replace(/,/g, " , ")
    .replace(/[&/+]/g, " & ")
    .replace(/[:：'-]|\?(?=.)/gu, " ")
    .trim();
  // What is asked isn't ruled, and a sign, a bracket or another number says more than is read here.
  if (said === "" || /[^\p{L}\s#,&]/u.test(said.replace(/[\ue000-\ue0ef]/gu, ""))) return null;
  return { words: said.split(/\s+/u), figures };
}

const LONGEST = 5;

/** The words in one language; null when it doesn't know every one of them. */
function readIn(lexicon: Lexicon, words: readonly string[]): Token[] | null {
  const out: Token[] = [];
  for (let i = 0; i < words.length;) {
    const word = words[i]!;
    if (isMark(word)) {
      out.push({ is: "name", code: codeOf(word) });
      i += 1;
      continue;
    }
    if (word === "," || word === "#") {
      out.push({ is: word });
      i += 1;
      continue;
    }
    if (word === "&") {
      out.push({ is: "and" });
      i += 1;
      continue;
    }
    if (/\p{Script=Han}/u.test(word)) {
      for (let rest = word; rest !== "";) {
        const known = lexicon.han.find((w) => rest.startsWith(w));
        if (known === undefined) return null;
        out.push({ is: lexicon.exact.get(known)! });
        rest = rest.slice(known.length);
      }
      i += 1;
      continue;
    }
    let taken = 0;
    for (let n = Math.min(LONGEST, words.length - i); n > 0 && taken === 0; n--) {
      const phrase = words.slice(i, i + n).join(" ");
      const is = lexicon.exact.get(phrase) ?? lexicon.ending.find(([re]) => re.test(phrase))?.[1];
      if (is === undefined) continue;
      out.push({ is });
      taken = n;
    }
    if (taken === 0) return null;
    i += taken;
  }
  return out;
}

/* ── a ceiling ── */

const NO: ReadonlySet<Token["is"]> = new Set(["no", "any", "nil", "not"]);

/** "Max 20% off", "never more than 20%": one figure, one thing said of it, and nothing else. */
function ceilingOf(tokens: readonly Token[], percent: number): Rule | null {
  const quiet = new Set<Token["is"]>(["link", "we", "say", "keep", "discount"]);
  const shape = tokens
    .filter((t) => !quiet.has(t.is))
    .map((t) => (NO.has(t.is) ? "no" : t.is === "bigger" ? "more" : t.is))
    .join(" ")
    .replace(/(?:^|(?<!no) ),(?! no)/g, "")
    .trim()
    // "20%-nál több", "több 20%-nál": more than the figure.
    .replace(/# at((?: no)*) more/g, "#$1 over")
    .replace(/more # at/g, "# over")
    .replace(/no(?: no)+/g, "no");
  if (/^(?:no over #|no # over|# no over|# over no|over # no)$/.test(shape))
    return { kind: "ceiling", percent, inclusive: true };
  // "15% at most, never more" says the ceiling twice.
  const most = shape.replace(/(?: ,| and)?(?: no more| more no)$/, "").replace(/ ok(?= |$)/g, "");
  if (/^(?:(?:most|upto) #|# (?:most|upto)|most # upto)$/.test(most))
    return { kind: "ceiling", percent, inclusive: true };
  // "Discounts under 20%" alone can be what they never want; "keep them under 20%" can't.
  if (/^(?:under #|# under)$/.test(shape) && tokens.some((t) => t.is === "keep"))
    return { kind: "ceiling", percent, inclusive: false };
  return null;
}

/* ── a ban ── */

type Place = { code: string } | "social" | "fresh";
/** What a clause names, in its order: a thing done, or a place. */
type Named =
  | { what: Exclude<Banned, "there" | "fresh">; /** "hirdessünk", "advertise". */ verb?: true }
  | { place: Place; fresh?: true };

type Step = Named | "no" | "not" | "off" | "we" | "say" | "link" | "and" | "," | "more";

/** The names out of the words: "new platforms" and "raise prices" are one each. Null where a word is left over. */
function stepsOf(tokens: readonly Token[]): Step[] | null {
  const out: Step[] = [];
  const has = (c: Class | "name") => tokens.some((t) => t.is === c);
  // "Raise prices" is one thing, its two words side by side.
  const [moved, ...twice] = tokens.flatMap((t, i) =>
    t.is === "raise" || t.is === "lower" ? [i] : [],
  );
  const [price, ...prices] = tokens.flatMap((t, i) => (t.is === "price" ? [i] : []));
  if ((moved === undefined) !== (price === undefined) || twice.length + prices.length > 0)
    return null;
  if (moved !== undefined && price !== undefined) {
    const between = tokens.slice(Math.min(moved, price) + 1, Math.max(moved, price));
    if (!between.every((t) => t.is === "link" || NO.has(t.is))) return null;
    // "Never raise prices or ads": what of the ads?
    if (moved < price && tokens.slice(price + 1).some((t) => t.is === "and" || t.is === ","))
      return null;
  }
  let fresh = false;
  for (const [i, t] of tokens.entries()) {
    const place = (p: Place) => {
      out.push({ place: p, ...(fresh ? { fresh: true as const } : {}) });
      fresh = false;
    };
    switch (t.is) {
      case "price":
        break;
      case "keep":
        out.push("say");
        break;
      case "link":
      case "no":
      case "not":
      case "off":
      case "we":
      case "say":
      case "and":
      case "more":
        out.push(t.is);
        break;
      case ",":
        out.push(",");
        break;
      case "any": {
        // "Semmilyen oldalra ne posztolj" says its one "no" twice.
        const rest = tokens.slice(i + 1);
        const end = rest.findIndex((r) => r.is === "," || r.is === "and");
        const again = (end < 0 ? rest : rest.slice(0, end)).some(
          (r) => r.is === "no" || r.is === "not",
        );
        out.push(again ? "link" : "no");
        break;
      }
      case "nil":
        // "No TikTok, no nothing" goes further than TikTok.
        if (out.some(named)) return null;
        out.push("no");
        break;
      case "new":
        fresh = true;
        break;
      case "name":
        place({ code: t.code! });
        break;
      case "elsewhere":
        place({ code: "elsewhere" });
        break;
      case "social":
        place("social");
        break;
      case "place":
        // "A TikTok channel" is TikTok; "new platforms" are any; "platforms" alone, or
        // "no more accounts", can be the ones they have.
        if (fresh) {
          out.push({ place: "fresh" });
          fresh = false;
        } else if (!["name", "social"].includes(tokens[i - 1]?.is ?? "") || has("more"))
          return null;
        break;
      case "discount":
      case "rise":
      case "cold":
      case "spam":
      case "ads":
      case "post":
        out.push({ what: t.is });
        break;
      case "adsDo":
        out.push({ what: "ads", verb: true });
        break;
      case "postDo":
        out.push({ what: "post", verb: true });
        break;
      case "raise":
        out.push({ what: "rise" });
        break;
      case "lower":
        out.push({ what: "discount" });
        break;
      case "buy":
        if (!has("ads")) return null;
        break;
      case "pay":
        // "Never pay Google" is no ads there; "never pay" is nobody knows what.
        if (has("ads") || has("adsDo")) break;
        if (!has("name")) return null;
        out.push({ what: "ads" });
        break;
      default:
        return null;
    }
  }
  return fresh ? null : out;
}

const named = (s: Step | undefined): s is Named => typeof s === "object";
const sort = (s: Named) => ("place" in s ? "place" : s.what);

const denies = (s: Step) => s === "no" || s === "not" || s === "off";

/** One clause: a "no" and what it is about. Null unless nothing in it can be meant another way. */
function clauseBans(steps: readonly Step[]): { bans: Ban[]; loose: boolean } | null {
  const no = steps.findIndex(denies);
  const names = steps.flatMap((s, i) => (named(s) ? [i] : []));
  const [first, last] = [names[0], names.at(-1)];
  if (no < 0 || first === undefined || last === undefined) return null;
  // "Never avoid TikTok" says the opposite.
  if (steps.includes("off") && steps.filter(denies).length > 1) return null;
  // "No TikTok, we use Instagram"; "No, use TikTok".
  const wants = (s: Step) => s === "say" || s === "we";
  if (steps.slice(first).includes("we")) return null;
  if (no < first && steps.slice(no, first).includes(",") && steps.slice(no, first).some(wants))
    return null;

  const all = names.map((i) => steps[i] as Named);
  let loose = false;
  if (first < no) {
    // "We want Facebook, not …": something wanted stands before the "no".
    if (steps.slice(0, first).some((s) => wants(s) || s === "more")) return null;
    if (no < last) {
      // "Instagram not Facebook" wants one of them; "Facebookon ne hirdessünk" is one ban.
      const sides = [names.filter((i) => i < no), names.filter((i) => i > no)].map(
        (side) => new Set(side.map((i) => sort(steps[i] as Named))),
      );
      const [a, b] = sides.map((side) => (side.size === 1 ? [...side][0] : undefined));
      if (a === undefined || b === undefined || a === b) return null;
      if (a !== "place" && b !== "place") return null;
      if (steps.slice(first, last).includes(",")) return null;
      // "Instagram not ads" is a choice; "Instagramon nem hirdetünk" is a ban.
      const does = steps.slice(no, last + 1).some((s) => s === "say" || (named(s) && "verb" in s));
      if (steps[no] === "not" && !does) return null;
      // "Ads never TikTok" may be more than its ads.
      loose = b === "place";
    }
  }
  for (const [k, i] of names.entries()) {
    const next = names[k + 1];
    if (next === undefined) break;
    const between = steps.slice(i + 1, next);
    const again = between.some(denies);
    const list = between.includes("and") || between.includes(",");
    const same = sort(steps[i] as Named) === sort(steps[next] as Named);
    if (between.includes("more") || (between.includes("say") && !(again && first < no)))
      return null;
    // "No TikTok, Instagram": a list only when an "and" or an "or" closes it.
    if (between.includes(",") && !again && !steps.slice(i + 1).includes("and")) return null;
    // "No Facebook on Instagram"; "no FB IG TikTok" is a list.
    if (same && !list && !again && next !== i + 1) return null;
    if (same) continue;
    // "No ads no Facebook", "no ads or Facebook": is it the ads there, or both?
    const aPlace = "place" in all[k]! || "place" in all[k + 1]!;
    if (aPlace ? list || (again && no < first) : !list && !again) return null;
  }
  // "No TikTok posts on Instagram."
  const runs = all.filter((n, i) => i === 0 || "place" in n !== "place" in all[i - 1]!).length;
  if (runs > 2) return null;

  const places = all.filter((n) => "place" in n);
  const things = [...new Set(all.flatMap((n) => ("what" in n ? [n.what] : [])))];
  if (places.length === 0)
    return { bans: things.map((what) => ({ what, where: null })), loose: false };
  // On a platform there are posts and ads; "no Facebook discounts" is a question.
  if (things.some((w) => w !== "ads" && w !== "post")) return null;
  const fresh = places.filter((p) => p.place === "fresh" || p.fresh);
  if (things.length > 0) {
    if (fresh.length > 0) return null;
    return {
      bans: things.map((what) => ({ what, where: whereOf(places) })),
      // "No Facebook ads or posts": posts there, or posts at all.
      loose: loose || things.length > 1,
    };
  }
  const old = places.filter((p) => !fresh.includes(p));
  // "No new Facebook or Instagram accounts": is the second one new too?
  if (fresh.length > 0 && places.lastIndexOf(old.at(-1)!) > places.indexOf(fresh[0]!)) return null;
  return {
    bans: [
      ...(old.length > 0 ? [{ what: "there" as const, where: whereOf(old) }] : []),
      ...fresh.map((p): Ban => ({
        what: "fresh",
        where: p.place === "fresh" ? null : whereOf([p]),
      })),
    ],
    loose: false,
  };
}

const whereOf = (places: readonly { place: Place }[]): readonly string[] | "social" =>
  places.some((p) => p.place === "social")
    ? "social"
    : places.flatMap((p) => (typeof p.place === "object" ? [p.place.code] : []));

/** "No TikTok, no Facebook": each part by itself when each has its own "no"; a bare "never" joins what it follows. */
function bansOf(tokens: readonly Token[]): Rule | null {
  const steps = stepsOf(tokens);
  if (steps === null) return null;
  const parts: Step[][] = [[]];
  for (const s of steps) {
    if (s === ",") parts.push([]);
    else parts.at(-1)!.push(s);
  }
  const clauses: Step[][] = [];
  for (const part of parts) {
    if (part.some(named) || clauses.length === 0) clauses.push(part);
    else clauses.at(-1)!.push(...part);
  }
  const alone = clauses.every((c) => c.some(named) && c.some(denies));
  const read = (alone ? clauses : [steps]).map(clauseBans);
  if (read.some((r) => r === null)) return null;
  const bans = read.flatMap((r) => r!.bans);
  // "No Facebook ads, no posts": posts there, or posts at all.
  const things = bans.filter((b) => b.what === "ads" || b.what === "post");
  const placed = things.filter((b) => b.where !== null).length;
  return placed > 0 && placed < things.length
    ? null
    : { kind: "bans", bans, loose: read.some((r) => r!.loose) };
}

/**
 * Pure: the platforms a text keeps the business's own posts off; "social" is
 * all of them (TASKS-TEDI 198). A note may hold more than the rule, so each of
 * its sentences is read too. `bare` is for an answer where a name alone says it
 * ("what won't you try again?" "TikTok"). What isn't read whole rules out nothing.
 */
export function postsKeptOff(typed: string, bare = false): string[] {
  const sentences = [typed, ...typed.split(/(?<=[.!])\s+|[\n;]/u)];
  const off = sentences.flatMap((said) => {
    const rule = readRule(said);
    if (rule?.kind !== "bans") return [];
    return rule.bans
      .filter((b) => b.what === "post" || b.what === "there")
      .flatMap((b) => (b.where === null || b.where === "social" ? ["social"] : b.where));
  });
  const alone = !bare
    ? []
    : typed.split(/[,.;!?\n]/u).flatMap((part) => {
        const words = marked(namesSpelledOut(part)).split(/\s+/u).filter(Boolean);
        return words.every((w) => isMark(w) || /^(?:and|or|és|vagy|&)$/iu.test(w))
          ? words.filter(isMark).map(codeOf)
          : [];
      });
  return [...new Set([...off, ...alone])];
}

/** Pure: what a rule says, when every word of it was read and it says one plain thing; else null. */
export function readRule(typed: string): Rule | null {
  const text = plain(typed);
  if (text === null || text.figures.length > 1) return null;
  for (const lexicon of LEXICONS) {
    const tokens = readIn(lexicon, text.words);
    if (tokens === null) continue;
    const [percent] = text.figures;
    return percent === undefined ? bansOf(tokens) : ceilingOf(tokens, percent);
  }
  return null;
}
