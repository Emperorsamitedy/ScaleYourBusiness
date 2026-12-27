// "Nothing is invented", for the figures that hurt most when they are: a
// percentage, an amount of money and how many are left. A viewer reads each as
// a promise, so one in a hook's public words must be in a source that hook
// cites. Pure, in the seven languages a brief is written in.
//
// Only these three forms are read, and only in digits: a time, an age or "five
// minutes" says nothing a business can be held to, and "one left" in words is
// how a scene is told. A battery's percentage is a scene too.

type Kind = "percent" | "money" | "stock";

interface Claim {
  kind: Kind;
  value: number;
  /** The currencies its sign or word can mean; empty when it isn't money. */
  money: readonly string[];
  /** As written, for the reason. */
  text: string;
}

/** 4,900 · 4 900 · 4.900 · 12,50 · 12.5 */
const NUM = String.raw`(?:\d{1,3}(?:[ \u00a0\u202f.,'’]\d{3})+(?!\d)(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)`;
// Chinese runs its words together, so only a Latin or Cyrillic letter joins on.
const LETTER = String.raw`\p{Script=Latin}\p{Script=Cyrillic}`;
const START = String.raw`(?<![\d${LETTER}])(?<!\d[.,])`;
const END = String.raw`(?![\d${LETTER}])`;
const ZH_DIGITS = "一二三四五六七八九十";
const ZH_NUM = `(?:${NUM}|[两${ZH_DIGITS}]+)`;

/** "10 ezer Ft", "5k €", "3万元": the word between a figure and its currency, and how many it makes. */
const THOUSAND = String.raw`thousand|ezer|tausend|tsd|mille|mil|тыс|тысяч\p{L}*`;
const MILLION = String.raw`millions?|millió|millionen|mio|mill[oó]n(?:es)?|млн|миллион\p{L}*`;
const TIMES: readonly { is: RegExp; by: number }[] = [
  { is: new RegExp(`^(?:k|e|千|${THOUSAND})$`, "iu"), by: 1_000 },
  { is: new RegExp(`^(?:m|百万|${MILLION})$`, "iu"), by: 1_000_000 },
  { is: /^万$/u, by: 10_000 },
  { is: /^百$/u, by: 100 },
];

const DOLLARS = ["USD", "CAD", "AUD", "NZD", "SGD", "HKD"];
/**
 * The signs and codes of money, which stand on either side of a figure and
 * keep their case ("Ft" is a forint, "ft" is a foot), and its words, which
 * only follow one: "Euro 2026" is a year. A word's endings are named where
 * another word starts the same: "5 рубашек" is five shirts, "3 European
 * cities" are cities.
 */
const MONEY: readonly { sign: string; word?: string; means: readonly string[] }[] = [
  { sign: "€|EUR", word: String.raw`eur|euros?|euró(?!p)\p{L}*|евро|欧元`, means: ["EUR"] },
  {
    sign: String.raw`(?:US|CA?|AU?|NZ|S|HK)?\$`,
    word: String.raw`doll?[aáàó]r\p{L}*|dólar\p{L}*|bucks?|доллар\p{L}*|美元`,
    means: DOLLARS,
  },
  { sign: "£", word: "quid|英镑", means: ["GBP"] },
  { sign: "Ft", word: String.raw`forint\p{L}*|форинт\p{L}*|福林`, means: ["HUF"] },
  { sign: "₽", word: "руб(?:л(?:ь|я|ей|ю|ям|ями|ях|ём|ем|е|и))?", means: ["RUB"] },
  { sign: "[¥￥]|人民币", means: ["CNY", "JPY"] },
  { sign: "zł|Kč", means: ["PLN", "CZK"] },
  ...[...DOLLARS, "GBP", "HUF", "RUB", "CNY", "JPY", "PLN", "CZK", "CHF", "RON", "SEK"]
    .concat(["NOK", "DKK"])
    .map((c) => ({ sign: c, means: [c] })),
];
/** A figure before its currency: 4 900 Ft · 4.900,- Ft · 10 ezer Ft · 2 millones de euros. */
const BEFORE_CURRENCY = String.raw`${START}(?<n>${NUM})(?:[.,][-–—])?(?:\s?(?<x>[kKmMeE]|${THOUSAND}|${MILLION})\.?(?:\s(?:de\s|d['’]))?)?[\s-]?`;
const AFTER_SIGN = String.raw`\s?(?<n1>${NUM})(?:(?<x1>[kKmM]|\s?(?:${THOUSAND}|${MILLION}|百万|[万千]))${END})?`;
/** Money said in a way its word alone doesn't settle. */
const MONEY_PHRASES: readonly { is: string; means: readonly string[] }[] = [
  // "Pounds" is a weight too: only where it is paid, saved or taken off.
  {
    is: String.raw`${START}(?:for|costs?|save|saves|pay|paid|charge|spend|spent|worth)\s+(?<n>${NUM})\s+pounds?${END}(?!\s+of(?!\p{L}))`,
    means: ["GBP"],
  },
  { is: String.raw`${START}(?<n>${NUM})\s+pounds?\s+off${END}`, means: ["GBP"] },
  // 元 only follows a figure (单元3 is "unit 3"), and 3元素 are elements.
  {
    is: `(?<![\\d百千万${ZH_DIGITS}])(?<n>${ZH_NUM})\\s?(?<x>百万|[百千万])?\\s?(?:元(?![素旦件气复化])|块钱)`,
    means: ["CNY", "JPY"],
  },
  // 块 is a piece too (3块蛋糕): a price when it opens one, or ends the line on two digits.
  {
    is: String.raw`${START}(?<n>${NUM})\s?块(?=[起就包]|一[个件份杯只盒])`,
    means: ["CNY", "JPY"],
  },
  { is: String.raw`(?<!成)${START}(?<n>\d{2,})\s?块(?=$|[\s\p{P}])`, means: ["CNY", "JPY"] },
];

const PERCENT = [
  String.raw`${START}(${NUM})\s?(?:[%％]|(?:percent|per cent|százalék\p{L}*|Prozent|por ciento|pour[ -]?cent|процент\p{L}*)${END})`,
  `百分之(${ZH_NUM})`,
  // 8折 is 80% of the price. In characters it is also a fold (三折), unless 打 or an offer says so.
  `打\\s?(${ZH_NUM})\\s?折`,
  `(${ZH_NUM})\\s?折(?=优惠|起|促销)`,
  `${START}(${NUM})\\s?折(?![叠伞页扇痕])`,
];
/** "Only 3 left", and its like. Up to two words may stand between ("only 3 blue mugs left"). */
const FEW = String.raw`(?:\s+\p{L}+){0,2}`;
/** The same in English, where "left" also means went: "at 5 she left", "only 2 of us left". */
const FEW_EN = String.raw`(?:\s+(?!(?:I|you|he|she|it|we|they|us|them|who|people|everyone|everybody|ha[ds]|have|percent|per)${END})\p{L}+){0,2}`;
/** "3 left" that ends what is said, or says where or when: not "3 left turns", not "3 left-handed". */
const LEFT_OVER = String.raw`(?=\s*(?:$|(?!-\p{L})[^\p{L}\p{N}\s]|(?:today|tonight|now|at this price|in (?:the )?(?:shop|store|size))${END}))`;
/** Hungarian "van" is "there is" and "I have": "csak 2 kezem van" is a person's, not the shelf's. */
const FEW_VAN = String.raw`(?:\s+(?!\p{L}*[aeoöőáúű]m\s)\p{L}+){0,2}`;
const STOCK = [
  String.raw`${START}(?:only|just)\s+(${NUM})${FEW_EN}\s+(?:left|remaining|in stock|available)${END}`,
  String.raw`${START}(${NUM})${FEW_EN}\s+(?:left|remaining)${END}${LEFT_OVER}`,
  String.raw`${START}(${NUM})${FEW}\s+in stock${END}`,
  String.raw`${START}last\s+(${NUM})\s+(?:pieces|items|units|spots|places)${END}`,
  String.raw`${START}(?:csak|még)\s+(${NUM})${FEW}\s+(?:maradt|elérhető|van készleten)${END}`,
  String.raw`${START}csak\s+(${NUM})${FEW_VAN}\s+van${END}`,
  String.raw`${START}utolsó\s+(${NUM})\s*(?:darab|db|hely)${END}`,
  String.raw`${START}(${NUM})\s*(?:darab|db)\s+(?:maradt|van|elérhető)${END}`,
  String.raw`${START}maradt\s+(?:még\s+|csak\s+)?(${NUM})\s*(?:darab|db|hely)${END}`,
  String.raw`${START}nur\s+noch\s+(${NUM})${FEW}`,
  String.raw`${START}(?:nur\s+)?(${NUM})${FEW}\s+(?:übrig|auf Lager|vorrätig)${END}`,
  String.raw`${START}(?:nur|noch)\s+(${NUM})${FEW}\s+(?:da|verfügbar)${END}`,
  String.raw`${START}letzten?\s+(${NUM})\s+(?:Stück|Exemplare|Plätze)${END}`,
  String.raw`${START}(?:s[oó]lo\s+)?quedan?\s+(?:s[oó]lo\s+)?(${NUM})${FEW}`,
  String.raw`${START}últim[oa]s\s+(${NUM})\s+(?:unidades|piezas|plazas)${END}`,
  String.raw`${START}(?:reste|plus)\s+que\s+(${NUM})${FEW}`,
  String.raw`${START}(?:il\s+(?:en\s+|n['’]en\s+)?reste|restent)\s+(?:encore\s+|seulement\s+)?(${NUM})${FEW}`,
  String.raw`${START}reste\s+(${NUM})\s+(?:pièces|exemplaires|places|unités|articles)${END}`,
  String.raw`${START}(${NUM})\s+derni(?:ers|ères)\s+(?:pièces|exemplaires|places)${END}`,
  String.raw`${START}(?:остал(?:ось|ся|ась|ись)|в наличии)\s+(?:всего\s+|только\s+)?(${NUM})${FEW}`,
  String.raw`${START}(${NUM})${FEW}\s+осталось${END}`,
  String.raw`${START}(?:всего|только)\s+(${NUM})\s+(?:шт|штук\p{L}*)${END}`,
  String.raw`${START}последни[ех]\s+(${NUM})\s+(?:шт|мест)\p{L}*`,
  `(?:[仅只还]?剩(?:下|余)?|库存[仅只]?[有剩]?|最后)\\s?(${ZH_NUM})\\s?[件个只份套台条瓶位席]`,
];
/** "Only 5 minutes left" is time, and "3 km left" is a road: neither is stock. */
const TIME = new RegExp(
  String.raw`(?<!\p{L})(?:${[
    "secs?|seconds?|mins?|minutes?|hours?|days?|weeks?|months?|nights?|km|kilomet(?:er|re)s?|miles?",
    "(?:másod)?perc(?:e|et|ig|nyi)?|ór(?:a|át|áig|ányi)|nap(?:ot|ig|nyi|ja)?|h[eé]t(?:et|ig)?|hónap(?:ig)?|éjszaka",
    "sek|sekunden?|minuten?|stunden?|tag(?:en?)?|wochen?|monat(?:en?)?|nacht|nächten?",
    "segs?|segundos?|minutos?|horas?|días?|semanas?|mes(?:es)?|noches?|kilómetros?",
    "secondes?|heures?|jours?|semaines?|mois|nuits?|kilomètres?",
    String.raw`сек|секунд\p{L}?|мин|минут\p{L}?|час(?:а|ов)?|дн|день|дня|дней|недел\p{L}*|месяц\p{L}*|ноч(?:ь|и|ей)|км`,
  ].join("|")})(?!\p{L})|个(?:小时|月|星期|礼拜|钟头)`,
  "iu",
);
/** What still belongs to the count just read: "5-10 minutes", 3个小时. */
const UNIT_AFTER = /^(?:\s?[-–]\s?\d+\s?)?\p{L}*/u;
/** Right after, or right before: "2% battery", "az akku 2%". */
const BATTERY_AFTER =
  /^(?:-?\p{L}{1,3})?\s?(?:(?:of|az?|de|d['’])\s?)?(?:battery(?!\p{L})|akku|töltött|bater[ií]a(?!\p{L})|batterie(?!\p{L})|заряд|батаре)/iu;
const BATTERY_BEFORE =
  /(?:battery|akku|bater[ií]a|batterie|заряд|电量|电池)[^\d.!?。！？]{0,10}$/iu;

const every = (sources: readonly string[]) => sources.map((s) => new RegExp(s, "giu"));
const PERCENTS = every(PERCENT);
const STOCKS = every(STOCK);
const MONIES = [
  ...MONEY.flatMap(({ sign, word, means }) => [
    {
      means,
      // One pattern, so the sign of "12 € 3 mugs" is used up by the 12.
      is: new RegExp(`${BEFORE_CURRENCY}(?:${sign})${END}|${START}(?:${sign})${AFTER_SIGN}`, "gu"),
    },
    ...(word ? [{ means, is: new RegExp(`${BEFORE_CURRENCY}(?:${word})${END}`, "giu") }] : []),
  ]),
  ...MONEY_PHRASES.map(({ is, means }) => ({ means, is: new RegExp(is, "giu") })),
];

function valueOf(written: string): number {
  if (/^[两一二三四五六七八九十]/.test(written)) {
    const digit = (c: string) => (c === "两" ? 2 : ZH_DIGITS.indexOf(c) + 1);
    const [tens, ones] = written.includes("十") ? written.split("十") : ["", written];
    const ten = written.includes("十") ? (tens ? digit(tens) : 1) * 10 : 0;
    return ten + (ones ? digit(ones) : 0);
  }
  const cents = /[.,](\d{1,2})$/.exec(written);
  const whole = (cents ? written.slice(0, cents.index) : written).replace(/\D/g, "");
  return Number(cents ? `${whole}.${cents[1]}` : whole);
}

/** The figure one match states: "10 ezer" is 10 000, and 8折 is 20% off. */
function figureOf(m: RegExpExecArray): number {
  const n = valueOf(m.groups?.["n"] ?? m.groups?.["n1"] ?? m[1]!);
  if (m[0].endsWith("折")) return Math.round((n < 10 ? 100 - n * 10 : 100 - n) * 100) / 100;
  const many = m.groups?.["x"] ?? m.groups?.["x1"];
  const by = many ? (TIMES.find((t) => t.is.test(many.trim()))?.by ?? 1) : 1;
  return Math.round(n * by * 100) / 100;
}

/** Pure: every percentage, amount and stock count a text states. */
export function claimsIn(text: string): Claim[] {
  const out: Claim[] = [];
  const add = (kind: Kind, re: RegExp, money: readonly string[] = []) => {
    for (const m of text.matchAll(re)) {
      const after = text.slice(m.index + m[0].length);
      if (
        kind === "percent" &&
        (BATTERY_AFTER.test(after) || BATTERY_BEFORE.test(text.slice(0, m.index)))
      )
        continue;
      if (kind === "stock" && TIME.test(`${m[0]}${UNIT_AFTER.exec(after)![0]}`)) continue;
      out.push({ kind, money, value: figureOf(m), text: m[0].trim() });
    }
  };
  for (const re of PERCENTS) add("percent", re);
  for (const m of MONIES) add("money", m.is, m.means);
  for (const re of STOCKS) add("stock", re);
  return out;
}

/** Pure: what a text states that none of these sources does, as it was written. */
export function unsupportedClaims(text: string, sources: readonly string[]): string[] {
  const known = sources.flatMap(claimsIn);
  const missing = claimsIn(text).filter(
    (c) =>
      !known.some(
        (k) =>
          k.kind === c.kind &&
          k.value === c.value &&
          (c.kind !== "money" || k.money.some((m) => c.money.includes(m))),
      ),
  );
  const said = [...new Set(missing.map((c) => c.text))];
  // One count can fit two of the forms: the longer reading is enough.
  return said.filter((t) => !said.some((o) => o !== t && o.includes(t)));
}
