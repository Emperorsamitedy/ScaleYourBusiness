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

const DOLLARS = ["USD", "CAD", "AUD", "NZD", "SGD", "HKD"];
/** The signs, codes and words of money. A word that is also a weight or a book ("pounds", "livres") is not here. */
const MONEY: readonly { is: string; means: readonly string[] }[] = [
  { is: String.raw`€|[Ee][Uu][Rr](?:[OoÓó]\p{L}*)?|евро|欧元`, means: ["EUR"] },
  { is: String.raw`\$|[Dd]oll?[aáàó]r\p{L}*|[Dd]ólar\p{L}*|доллар\p{L}*|美元`, means: DOLLARS },
  { is: String.raw`£|英镑`, means: ["GBP"] },
  { is: String.raw`Ft|[Ff]orint\p{L}*|форинт\p{L}*|福林`, means: ["HUF"] },
  { is: String.raw`₽|руб\p{L}*`, means: ["RUB"] },
  { is: String.raw`[¥￥]|元|人民币`, means: ["CNY", "JPY"] },
  { is: String.raw`zł|Kč`, means: ["PLN", "CZK"] },
  ...[...DOLLARS, "GBP", "HUF", "RUB", "CNY", "JPY", "PLN", "CZK", "CHF", "RON", "SEK"]
    .concat(["NOK", "DKK"])
    .map((c) => ({ is: c, means: [c] })),
];

const PERCENT = [
  String.raw`${START}(${NUM})\s?(?:[%％]|(?:percent|per cent|százalék\p{L}*|Prozent|por ciento|pour[ -]?cent|процент\p{L}*)${END})`,
  `百分之(${ZH_NUM})`,
  `打\\s?(${ZH_NUM})\\s?折`,
];
/** "Only 3 left", and its like. Up to two words may stand between ("only 3 blue mugs left"). */
const FEW = String.raw`(?:\s+\p{L}+){0,2}`;
const STOCK = [
  String.raw`${START}(?:only|just)\s+(${NUM})${FEW}\s+(?:left|remaining|in stock|available)${END}`,
  String.raw`${START}(${NUM})${FEW}\s+left in stock${END}`,
  String.raw`${START}last\s+(${NUM})\s+(?:pieces|items|units|spots|places)${END}`,
  String.raw`${START}csak\s+(${NUM})${FEW}\s+(?:maradt|elérhető|van készleten)${END}`,
  String.raw`${START}utolsó\s+(${NUM})\s*(?:darab|db|hely)${END}`,
  String.raw`${START}(${NUM})\s*(?:darab|db)\s+maradt${END}`,
  String.raw`${START}nur\s+noch\s+(${NUM})${FEW}`,
  String.raw`${START}letzten?\s+(${NUM})\s+(?:Stück|Exemplare|Plätze)${END}`,
  String.raw`${START}(?:s[oó]lo\s+quedan?|quedan?\s+s[oó]lo)\s+(${NUM})${FEW}`,
  String.raw`${START}últim[oa]s\s+(${NUM})\s+(?:unidades|piezas|plazas)${END}`,
  String.raw`${START}(?:reste|plus)\s+que\s+(${NUM})${FEW}`,
  String.raw`${START}(${NUM})\s+derni(?:ers|ères)\s+(?:pièces|exemplaires|places)${END}`,
  String.raw`${START}остал(?:ось|ся|ась|ись)\s+(?:всего\s+|только\s+)?(${NUM})${FEW}`,
  String.raw`${START}(?:всего|только)\s+(${NUM})\s+(?:шт|штук\p{L}*)${END}`,
  String.raw`${START}последни[ех]\s+(${NUM})\s+(?:шт|мест)\p{L}*`,
  `(?:[仅只]剩(?:下|余)?|最后)\\s?(${ZH_NUM})\\s?[件个只份套台条瓶位席]`,
];
/** "Only 5 minutes left" is time, not stock. */
const TIME =
  /(?<!\p{L})(?:sec|min|hour|day|week|month|perc|óra|nap(?!\p{L})|hét|hónap|sek|stund|tag|woche|monat|seg|hora|día|semana|mes|heure|jour|semaine|mois|сек|мин|час|дн|день|недел|месяц)/iu;
/** Right after, or right before: "2% battery", "az akku 2%". */
const BATTERY_AFTER =
  /^(?:-?\p{L}{1,3})?\s?(?:(?:of|az?|de|d['’])\s?)?(?:battery(?!\p{L})|akku|töltött|bater[ií]a(?!\p{L})|batterie(?!\p{L})|заряд|батаре)/iu;
const BATTERY_BEFORE =
  /(?:battery|akku|bater[ií]a|batterie|заряд|电量|电池)[^\d.!?。！？]{0,10}$/iu;

const every = (sources: readonly string[], flags = "giu") =>
  sources.map((s) => new RegExp(s, flags));
const PERCENTS = every(PERCENT);
const STOCKS = every(STOCK);
// Case matters here: "Ft" is a forint, "ft" is a foot.
const MONIES = MONEY.map((m) => ({
  means: m.means,
  is: new RegExp(
    String.raw`${START}(?:(?:${m.is})\s?(${NUM})|(${NUM})[\s-]?(?:${m.is})${END})`,
    "gu",
  ),
}));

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
      if (kind === "stock" && TIME.test(`${m[0]}${after.slice(0, 12)}`)) continue;
      out.push({
        kind,
        money,
        value: valueOf(m.slice(1).find((g) => g !== undefined)!),
        text: m[0].trim(),
      });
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
