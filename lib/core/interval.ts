// How often something happens, as a person writes it: "twice a year", "every
// 6 weeks", "minden pénteken", "раз в месяц", "每周两次". Read by plain code in
// the app's seven languages, never by a model.
//
// It is strict on purpose: every word has to be one it knows, in an order it
// knows. Anything else is refused with the real reason, so the question can be
// asked again in those terms and no figure is made up:
//   range      "two or three times a year", "at least once a week"
//   condition  "when stock runs low", "only in summer", "every day but Sunday"
//   unreadable neither: "often", "twice", "biweekly" (twice a week, or every two?)

export type IntervalUnit = "day" | "week" | "month" | "year";

/** `times` in every `every` units: twice a year is 2 in every 1 year. */
export interface Interval {
  times: number;
  every: number;
  unit: IntervalUnit;
  /** Said with "about" or "usually": an estimate. */
  approx: boolean;
}
export type IntervalReading =
  { ok: true; interval: Interval } | { ok: false; reason: "range" | "condition" | "unreadable" };

const PER_YEAR: Readonly<Record<IntervalUnit, number>> = { day: 365, week: 52, month: 12, year: 1 };

/** How many times in a year that is. */
export const timesPerYear = (i: Pick<Interval, "times" | "every" | "unit">): number =>
  (i.times * PER_YEAR[i.unit]) / i.every;

type Token =
  | { is: "n"; n: number }
  /** "once", "twice": a count by itself. */
  | { is: "count"; n: number }
  /** "times"; alone it is one only where the language says it so ("раз в год"). */
  | { is: "times"; alone: boolean }
  | { is: "every" }
  /** "every other", "every second". */
  | { is: "other" }
  | { is: "unit"; every: number; unit: IntervalUnit }
  /** "weekly"; `each`: a number before it multiplies it ("6 hetente", "6-wöchentlich"). */
  | { is: "adverb"; every: number; unit: IntervalUnit; each: boolean }
  /** `plural`: says "every" by itself ("Fridays", "freitags"). */
  | { is: "weekday"; day: number; plural: boolean }
  /** `per`: a unit after it is once in each ("per month", "a month", "pro Monat", "al mes", "в месяц"). */
  | { is: "skip"; per?: true }
  | { is: "and" | "or" | "approx" | "range" | "condition" };

const WORDS = new Map<string, Token>();
const put = (token: Token, words: string): void => {
  for (const w of words.split(" ").filter(Boolean)) WORDS.set(w, token);
};
const numbers = (...lists: string[]): void => {
  for (const list of lists) {
    list.split(" ").forEach((w, i) => {
      for (const form of w.split("/")) put({ is: "n", n: i + 1 }, form);
    });
  }
};

numbers(
  "one two three four five six seven eight nine ten eleven twelve",
  "ein/eine/einen/einem/einer zwei drei vier fünf sechs sieben acht neun zehn elf zwölf",
  "un/una/uno dos tres cuatro cinco seis siete ocho nueve diez once doce",
  "un/une deux trois quatre cinq six sept huit neuf dix onze douze",
  "egy két/kettő három négy öt hat hét nyolc kilenc tíz tizenegy tizenkét/tizenkettő",
  "один/одна/одну/одно два/две/двух три/трёх/трех четыре пять шесть семь восемь девять десять одиннадцать двенадцать",
);
put({ is: "n", n: 15 }, "fifteen fünfzehn quince quinze tizenöt пятнадцать");
put({ is: "n", n: 14 }, "fourteen vierzehn catorce quatorze tizennégy четырнадцать");

put({ is: "count", n: 1 }, "once einmal egyszer однажды");
put({ is: "count", n: 2 }, "twice zweimal kétszer дважды");
put({ is: "count", n: 3 }, "thrice dreimal háromszor трижды");
put({ is: "count", n: 4 }, "viermal négyszer");
put({ is: "count", n: 5 }, "fünfmal ötször");
put({ is: "count", n: 6 }, "sechsmal hatszor");
put(
  { is: "times", alone: false },
  "time times mal vez veces fois alkalom alkalommal раза 次 回 趟",
);
put({ is: "times", alone: true }, "раз");
put({ is: "every" }, "every each jede jeden jedes jeder alle cada todos todas tous toutes chaque");
put({ is: "every" }, "minden каждый каждую каждое каждые 每");
put(
  { is: "other" },
  "other second zweite zweiten zweites zweiter második másod второй вторую второе",
);

const units: [IntervalUnit, number, string][] = [
  ["day", 1, "day days tag tage tagen día días dia dias jour jours nap napon napban"],
  ["day", 1, "день дня дней 天 日"],
  ["week", 1, "week weeks wk wks woche wochen semana semanas semaine semaines"],
  ["week", 1, "héten неделя неделю недели недель неделе 周 星期 礼拜"],
  ["month", 1, "month months monat monate monaten monats mes meses mois hónap hónapban hónapon"],
  ["month", 1, "месяц месяца месяцев месяце 月"],
  ["year", 1, "year years yr yrs jahr jahre jahren jahres año años an ans année années év évben"],
  ["year", 1, "год года году лет 年"],
  ["month", 3, "quarter quarters quartal quartale trimestre trimestres negyedév negyedévben"],
  ["month", 3, "квартал квартала кварталов 季度 季"],
  ["month", 6, "half-year semestre semestres félév félévben полгода полугодие 半年"],
  ["week", 2, "fortnight fortnights"],
];
for (const [unit, every, words] of units) put({ is: "unit", every, unit }, words);

const adverbs: [IntervalUnit, number, string][] = [
  ["day", 1, "daily diario diaria diariamente quotidien quotidienne quotidiennement ежедневно"],
  ["week", 1, "weekly semanal semanalmente hebdomadaire еженедельно"],
  ["month", 1, "monthly mensual mensualmente mensuel mensuelle mensuellement ежемесячно"],
  ["month", 3, "quarterly trimestral trimestralmente trimestriel trimestrielle ежеквартально"],
  ["month", 6, "half-yearly semestral semestralmente semestriel semestrielle"],
  ["year", 1, "yearly annually anual anualmente annuel annuelle annuellement ежегодно"],
  ["week", 2, "fortnightly vierzehntägig 隔周"],
  ["day", 15, "quincenal quincenalmente"],
  ["month", 2, "bimestral 隔月"],
  ["day", 2, "隔天 隔日"],
  // Hungarian's own "-ly"; a number before one is an amount ("6 heti" is six weeks' worth).
  ["day", 1, "napi"],
  ["week", 1, "heti"],
  ["month", 1, "havi"],
  ["year", 1, "évi"],
];
for (const [unit, every, words] of adverbs) put({ is: "adverb", every, unit, each: false }, words);
const each: [IntervalUnit, number, string][] = [
  ["day", 1, "täglich tägig naponta naponként"],
  ["week", 1, "wöchentlich wöchig hetente hetenként"],
  ["month", 1, "monatlich havonta havonként"],
  ["month", 3, "vierteljährlich quartalsweise negyedévente negyedévenként"],
  ["month", 6, "halbjährlich félévente félévenként"],
  ["year", 1, "jährlich évente évenként"],
];
for (const [unit, every, words] of each) put({ is: "adverb", every, unit, each: true }, words);

const weekdays: [singular: string, plural: string][] = [
  [
    "monday montag lunes lundi hétfőn hétfő понедельник 周一 星期一 礼拜一",
    "mondays montags lundis hétfőnként понедельникам",
  ],
  [
    "tuesday dienstag martes mardi kedden kedd вторник 周二 星期二 礼拜二",
    "tuesdays dienstags mardis keddenként вторникам",
  ],
  [
    "wednesday mittwoch miércoles mercredi szerdán szerda среда среду 周三 星期三 礼拜三",
    "wednesdays mittwochs mercredis szerdánként средам",
  ],
  [
    "thursday donnerstag jueves jeudi csütörtökön csütörtök четверг 周四 星期四 礼拜四",
    "thursdays donnerstags jeudis csütörtökönként четвергам",
  ],
  [
    "friday freitag viernes vendredi pénteken péntek пятница пятницу 周五 星期五 礼拜五",
    "fridays freitags vendredis péntekenként пятницам",
  ],
  [
    "saturday samstag sábado samedi szombaton szombat суббота субботу 周六 星期六 礼拜六",
    "saturdays samstags sábados samedis szombatonként субботам",
  ],
  [
    "sunday sonntag domingo dimanche vasárnap воскресенье 周日 周天 星期日 星期天 礼拜天",
    "sundays sonntags domingos dimanches vasárnaponként воскресеньям",
  ],
];
weekdays.forEach(([one, many], day) => {
  put({ is: "weekday", day, plural: false }, one);
  put({ is: "weekday", day, plural: true }, many);
});

put({ is: "and" }, "and und y e et és и 和 &");
put({ is: "or" }, "or oder o ou vagy или 或 或者 - bis to till до 到 至 à");
put({ is: "range" }, "between zwischen entre között между least most max min maximum minimum");
put(
  { is: "range" },
  "mindestens höchstens maximal wenigstens über unter more less fewer than mehr",
);
put({ is: "range" }, "menos máximo mínimo plus moins maximum legalább legfeljebb több kevesebb");
put({ is: "range" }, "более менее минимум максимум больше меньше 至少 最多 不到 以上 超过");
put({ is: "condition" }, "if when whenever depends depending needed need except unless only after");
put(
  { is: "condition" },
  "until before during but wenn falls sobald je nachdem bedarf außer nur nach",
);
put(
  { is: "condition" },
  "während abhängig si cuando según depende necesario salvo excepto solo sólo",
);
put(
  { is: "condition" },
  "después durante quand lorsque selon dépend besoin sauf seulement après pendant",
);
put({ is: "condition" }, "ha amikor amint függ függően szükség kivéve csak után közben если когда");
put(
  { is: "condition" },
  "зависит зависимости необходимости кроме только после пока 如果 当 看 视 取决于",
);
put(
  { is: "condition" },
  "需要 除了 除 只 仅 之后 以后 summer winter sommer verano été nyáron летом 夏天",
);
put(
  { is: "approx" },
  "about around roughly approximately approx circa ca usually normally typically",
);
put({ is: "approx" }, "etwa ungefähr rund meistens normalerweise aproximadamente unos unas");
put(
  { is: "approx" },
  "normalmente environ normalement généralement körülbelül kb nagyjából általában",
);
put({ is: "approx" }, "примерно около приблизительно обычно 大约 大概 左右 差不多 一般 通常 ~");
put({ is: "skip" }, "the in on of it we i do im am der die das den dem des la");
put({ is: "skip" }, "el los las le les l' de du en au az во на по 个 的 我们");
put({ is: "skip", per: true }, "per a pro par por al в");

/** Said in several words, or in one this language writes its own way. */
const PHRASES: readonly [RegExp, string][] = [
  [/à peu près|más o menos|plus ou moins|more or less|mehr oder weniger|többé-kevésbé/g, " about "],
  [/\b(?:half an?|half) year\b|halbe[ns]? jahr|medio año|fél év(?:ben)?/g, " half-year "],
  // "un mois sur deux": every other month.
  [/\b(?:un|une) (\S+) sur deux\b/g, " cada second $1 "],
  // "cada once meses": Spanish eleven, never the English "once".
  [/\bonce (?=veces|días|semanas|meses|años)/g, "11 "],
  [/(\d)\s*[x×](?=[\s/]|$)/g, "$1 times "],
  [/\//g, " per "],
];
const HU_NUMBERS = "két három négy öt hat hét nyolc kilenc tíz".split(" ");
const DE_NUMBERS = "zwei drei vier fünf sechs sieben acht neun zehn".split(" ");
const DE_COUNTS = new RegExp(`^(${DE_NUMBERS.join("|")}|\\d+)mal$`);

const CHINESE = "一二三四五六七八九";
/** 二, 两, 十, 十二, 二十: null when it is two figures side by side (两三次: two or three). */
function chineseNumber(said: string): number | null {
  const one = (c: string) => (c === "两" ? 2 : CHINESE.indexOf(c) + 1);
  if (said.length === 1) return said === "十" ? 10 : one(said);
  const m = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(said);
  return m ? (m[1] ? one(m[1]) * 10 : 10) + (m[2] ? one(m[2]) : 0) : null;
}
// 每周五 is every Friday; 每周五次 is five times a week.
const CHINESE_WORD = new RegExp(
  [
    "(?:周|星期|礼拜)[一二三四五六日天](?![次回趟个])",
    ...[
      "星期|礼拜|季度|半年|隔周|隔天|隔日|隔月|或者|取决于|至少|最多|不到|以上|超过|如果|需要|除了",
    ],
    ...["之后|以后|夏天|大约|大概|左右|差不多|一般|通常|我们|[一二两三四五六七八九十]+"],
    "\\p{Script=Han}",
  ].join("|"),
  "gu",
);

function tokens(text: string): (Token | null)[] {
  let s = ` ${text.normalize("NFKC").toLowerCase()} `.replace(/[‐-―−]/g, "-").replace(/’/g, "'");
  for (const [said, as] of PHRASES) s = s.replace(said, as);
  s = s.replace(/(\d)\s*-\s*(?=\d)/g, "$1 - ").replace(CHINESE_WORD, " $& ");
  const words = s.split(/\s+/).flatMap((w) => {
    // A full stop ends a sentence or an ordinal ("minden 6. héten"); a comma between figures stays.
    const bare = w.replace(/^[("'„“«]+|[.,;:!?)"'”“»。，！？]+$/g, "");
    if (bare === "") return [];
    const joined = /^(\d+)-(\p{L}+)$/u.exec(bare);
    return joined ? [joined[1]!, joined[2]!] : [bare];
  });
  return words.flatMap((w, i): (Token | null)[] => {
    if (/^\d{1,3}$/.test(w)) return [{ is: "n", n: Number(w) }];
    if (/^[一二两三四五六七八九十]+$/.test(w)) {
      const n = chineseNumber(w);
      return n === null ? [{ is: "range" }] : [{ is: "n", n }];
    }
    // Hungarian "hét" is seven before what it counts, and a week otherwise.
    if (w === "hét") {
      const next = WORDS.get(words[i + 1] ?? "")?.is;
      return next === "unit" || next === "adverb" || next === "times"
        ? [{ is: "n", n: 7 }]
        : [{ is: "unit", every: 1, unit: "week" }];
    }
    const known = WORDS.get(w);
    if (known) return [known];
    const times = DE_COUNTS.exec(w)?.[1];
    if (times) return [{ is: "count", n: Number(times) || DE_NUMBERS.indexOf(times) + 2 }];
    // "kéthetente", "zweiwöchentlich": the number is written onto the word.
    for (const list of [HU_NUMBERS, DE_NUMBERS]) {
      const at = list.findIndex((n) => w.startsWith(n));
      const rest = at < 0 ? undefined : WORDS.get(w.slice(list[at]!.length));
      if (rest?.is === "adverb" && rest.each) return [{ is: "n", n: at + 2 }, rest];
    }
    return [null];
  });
}

const no = (reason: "range" | "condition" | "unreadable"): IntervalReading => ({
  ok: false,
  reason,
});

/** Read how often something happens; what it can't say for certain is refused, with the reason. */
export function readInterval(text: string): IntervalReading {
  const all = tokens(text);
  const has = (is: Token["is"]) => all.some((t) => t?.is === is);
  // A condition is the thing to ask about, whatever else stands beside it.
  if (has("condition")) return no("condition");
  const said = all.filter((t) => t === null || (t.is !== "skip" && t.is !== "approx"));
  // "per month", "a month": once in each, and nothing else beside it.
  const [per, unit] = all;
  if (all.length === 2 && per?.is === "skip" && per.per && unit?.is === "unit") {
    return { ok: true, interval: { times: 1, every: unit.every, unit: unit.unit, approx: false } };
  }
  // "2 a 3 veces": between two figures, a word this small is "to".
  const figures = all.filter(
    (t, i) => t?.is === "n" && all[i + 1]?.is === "skip" && all[i + 2]?.is === "n",
  );
  if (has("range") || has("or") || figures.length > 0) return no("range");
  if (said.length === 0 || said.includes(null)) return no("unreadable");
  const found = shapeOf(said as Token[]);
  return found && found.times > 0 && found.every > 0
    ? { ok: true, interval: { ...found, approx: has("approx") } }
    : no("unreadable");
}

/** Said around a length of time and adding nothing to it: "within 2 years", "18 hónapon belül". */
const SPAN_WORDS =
  /(?<!\p{L})(?:within|next|time|innerhalb|binnen|von|nächsten?|dentro|próximos?|próximas?|plazo|prochaine?s?|délai|dans|ici|belül|múlva|следующие|ближайшие|течение|через|за|срок)(?!\p{L})|以内|之内|内/giu;
/** More than any goal is given, so a typing mistake isn't read as one. */
const SPAN_YEARS = 10;

/**
 * A number that counts no length: in Chinese "3月" and "3日" are March and the
 * third (a length is "3个月", "3天"); "3. Monat" and "3. hónap" are the third one.
 */
const NAMES_A_TIME = /[\d一二两三四五六七八九十]\s*[月日]|\d\.\s*\p{L}/u;

/**
 * Pure: how long, as a person writes it: "18 months", "two years", "90 Tage",
 * "一年". One number of one unit and nothing else: a range, an "about" or a day
 * of the year ("by Easter") is null, so the question is asked and no date made up.
 */
export function readSpan(text: string): { n: number; unit: IntervalUnit } | null {
  if (NAMES_A_TIME.test(text.normalize("NFKC"))) return null;
  const all = tokens(text.replace(SPAN_WORDS, " "));
  const [first, second, ...rest] = all.filter((t) => t?.is !== "skip");
  const unit = first?.is === "unit" ? first : second?.is === "unit" ? second : null;
  if (unit === null || rest.length > 0 || (unit === first && second !== undefined)) return null;
  // "a year" is one; "year" by itself may be any of them.
  const one = unit.every > 1 || all.some((t) => t?.is === "skip" && t.per === true);
  const n = first?.is === "n" ? first.n : first === unit && one ? 1 : null;
  if (n === null || n <= 0) return null;
  const span = { n: n * unit.every, unit: unit.unit };
  return span.n / PER_YEAR[span.unit] <= SPAN_YEARS ? span : null;
}

/** The orders it knows, over the words that carry meaning. */
function shapeOf(said: readonly Token[]): Omit<Interval, "approx"> | null {
  const rest = [...said];
  const take = <K extends Token["is"]>(is: K): Extract<Token, { is: K }> | null =>
    rest[0]?.is === is ? (rest.shift() as Extract<Token, { is: K }>) : null;

  // "Mondays and Thursdays", "every second Friday".
  const days = said.filter((t) => t.is === "weekday");
  if (days.length > 0) {
    const every = take("every") !== null;
    const other = take("other") !== null;
    const listed = rest.every((t) => t.is === "weekday" || t.is === "and" || t.is === "every");
    if (!listed || !(every || days.every((d) => d.plural)) || (other && days.length > 1))
      return null;
    return { times: new Set(days.map((d) => d.day)).size, every: other ? 2 : 1, unit: "week" };
  }

  /** "twice", "3 times", "раз". */
  const count = (): number | null => {
    const word = take("count");
    if (word) return word.n;
    if (rest[0]?.is === "n" && rest[1]?.is === "times") {
      const { n } = take("n")!;
      take("times");
      return n;
    }
    return rest[0]?.is === "times" && rest[0].alone && take("times") ? 1 : null;
  };
  let times = count();
  const every = take("every") !== null;
  const other = every && take("other") !== null;
  const n = other ? { n: 2 } : take("n");
  const unit = take("unit");
  const adverb = unit ? null : take("adverb");
  const of = unit ?? adverb;
  if (!of) return null;
  times ??= count();
  // "6 weeks" alone is how long, not how often; a number goes with few adverbs.
  if (rest.length > 0 || (unit && !every && times === null)) return null;
  if (adverb && (every || (n && !adverb.each))) return null;
  return { times: times ?? 1, every: (n?.n ?? 1) * of.every, unit: of.unit };
}
