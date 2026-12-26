// Reading a date the way a person writes it (TASKS-TEDI 43): "today",
// "dec 23", "december 23", "2026.12.23", "2026 december", "3 weeks ago",
// "2026. december 23-án". Pure plain code, for the browser and the server.
//
//   · A date is kept as precisely as it was said: "2026 december" is
//     "2026-12", "2019" is "2019". No day is ever made up.
//   · Month names, "today" and "ago" are understood in all seven languages,
//     whatever the screen's language.
//   · Where the order of the figures is a matter of habit ("03/04/2026"),
//     the person's language decides, and the other readings are given too, so
//     the screen can show what was read and offer the others.
//   · "03/21" can be March 2021 or 21 March: both are given, the month first
//     when the second figure is no month.
//   · A date with no year ("dec 23") is the latest one that has happened:
//     these questions ask when something began.
//   · "Today" is the day the caller passes: the person's own, never the server's.

import { isoDate, isoPartialDate } from "../core/iso";
import type { AppLocale } from "../i18n/locales";
import { plainWords } from "./said-words";

export type DatePrecision = "month" | "day";

export type TypedDate =
  | { kind: "empty" }
  /** What was read, and what else the same figures could mean, likeliest first. */
  | { kind: "value"; date: string; others: string[] }
  /** A month or a year, for a question that asks for the day. */
  | { kind: "needs_day"; date: string }
  | { kind: "unreadable" };

export interface DateContext {
  /** The person's (or the business's) own day, "YYYY-MM-DD". */
  today: string;
  locale: AppLocale;
  precision?: DatePrecision | undefined;
}

/* ── the words ── */

const MONTH_WORDS: readonly (readonly string[])[] = [
  "january jan januar jänner enero ene janvier janv január январь января янв",
  "february feb februar febrero février févr fév február febr февраль февраля фев февр",
  "march mar märz mrz marzo mars március márc март марта мар",
  "april apr abril abr avril avr április ápr апрель апреля апр",
  "may mai mayo május máj май мая",
  "june jun juni junio juin június jún июнь июня июн",
  "july jul juli julio juillet juil július júl июль июля июл",
  "august aug agosto ago août aout augusztus авг август августа",
  "september sep sept septiembre setiembre septembre szeptember szept сентябрь сентября сен сент",
  "october oct oktober okt octubre octobre október октябрь октября окт",
  "november nov noviembre novembre ноябрь ноября ноя нояб",
  "december dec dezember dez diciembre dic décembre déc декабрь декабря дек",
].map((line) => line.split(" ").map(plainWords));

const MONTH_OF = new Map(MONTH_WORDS.flatMap((ws, i) => ws.map((w) => [w, i + 1] as const)));
/** Hungarian case endings on a month: "decemberben", "márciusban", "májusi", "júniustól". */
const HU_MONTH = /^(\p{L}{4,}?)(ban|ben|tol|ig|i|a|e|aban|eben|atol|etol)$/u;
/** "в декабре": the prepositional case Russian puts after "in". */
const RU_IN_MONTH: Readonly<Record<string, number>> = Object.fromEntries(
  [
    ...["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре"],
    ...["октябре", "ноябре", "декабре"],
  ].map((w, i) => [plainWords(w), i + 1]),
);

function monthOf(word: string): number | null {
  const direct = MONTH_OF.get(word) ?? RU_IN_MONTH[word];
  if (direct !== undefined) return direct;
  const m = HU_MONTH.exec(word);
  return m ? (MONTH_OF.get(m[1] ?? "") ?? null) : null;
}

/** Words that carry nothing: "of", "de", "den", "года", and the tails of "23rd" and "23-án". */
const FILLER = new Set(
  [
    ...["the", "of", "on", "in", "since", "from", "st", "nd", "rd", "th"],
    ...["am", "im", "den", "der", "dem", "seit", "vom"],
    ...["de", "del", "el", "en", "desde", "o", "a"],
    ...["le", "du", "depuis", "er", "e"],
    ...["az", "ota", "an", "jen", "jan", "ai", "ei", "i", "ja", "je", "ban", "ben", "tol"],
    ...["г", "года", "год", "году", "в", "с", "го"],
  ].map(plainWords),
);

type Unit = "day" | "week" | "month" | "year";
interface Shift {
  unit: Unit;
  by: number;
}

const RELATIVE = new Map<string, Shift>();
const relative = (unit: Unit, by: number, ...words: string[]): void => {
  for (const w of words) RELATIVE.set(plainWords(w), { unit, by });
};
relative("day", 0, "today", "heute", "hoy", "aujourd'hui", "ma", "a mai nap", "сегодня");
relative("day", 0, "今天", "今日");
relative("day", -1, "yesterday", "gestern", "ayer", "hier", "tegnap", "вчера", "昨天", "昨日");
relative("day", -2, "day before yesterday", "the day before yesterday", "vorgestern", "anteayer");
relative("day", -2, "antes de ayer", "avant-hier", "tegnapelőtt", "позавчера", "前天");
relative("day", 1, "tomorrow", "morgen", "mañana", "demain", "holnap", "завтра", "明天");
relative("month", 0, "this month", "diesen monat", "dieser monat", "in diesem monat", "este mes");
relative("month", 0, "ce mois", "ce mois-ci", "ebben a hónapban", "ez a hónap", "в этом месяце");
relative("month", 0, "этот месяц", "本月", "这个月");
relative("month", -1, "last month", "letzten monat", "letzter monat", "im letzten monat");
relative("month", -1, "vorigen monat", "el mes pasado", "mes pasado", "le mois dernier");
relative("month", -1, "mois dernier", "múlt hónapban", "a múlt hónapban", "múlt hónap");
relative("month", -1, "előző hónapban", "в прошлом месяце", "прошлый месяц", "上个月", "上月");
relative("year", 0, "this year", "dieses jahr", "in diesem jahr", "este año", "cette année");
relative("year", 0, "idén", "ebben az évben", "в этом году", "今年");
relative("year", -1, "last year", "letztes jahr", "im letzten jahr", "voriges jahr");
relative("year", -1, "el año pasado", "año pasado", "l'année dernière", "l'an dernier");
relative("year", -1, "tavaly", "múlt évben", "előző évben", "в прошлом году", "去年");

const UNIT_OF: Readonly<Record<Unit, string>> = {
  day: "days? tag(?:en)? dias? jours? napp?al nap(?:ja)? день дня дней 天",
  week: "weeks? wochen? semanas? semaines? het(?:tel)? hete недел(?:я|ю|и|ь) 周 个?星期",
  month: "months? monat(?:en|e)? mes(?:es)? mois honap(?:pal|ja)? месяц(?:а|ев)? 个月",
  year: "years? jahr(?:en|e)? anos? ans? annees? evv?el? eve год(?:а)? лет 年",
};
const COUNT_WORDS: readonly string[] = [
  "a an one einem einer ein un une una egy один одну 一",
  "two zwei dos deux ket ketto два две 两 二",
  "three drei tres trois harom три 三",
  "four vier cuatro quatre negy четыре 四",
  "five funf cinco cinq ot пять 五",
  "six sechs seis hat шесть 六",
  "seven sieben siete sept het семь 七",
  "eight acht ocho huit nyolc восемь 八",
  "nine neun nueve neuf kilenc девять 九",
  "ten zehn diez dix tiz десять 十",
];
const AGO = [
  /^(.+?) ago$/,
  /^vor (.+)$/,
  /^hace (.+)$/,
  /^il y a (.+)$/,
  /^(.+?) ezelott$/,
  /^(.+?) назад$/,
  /^(.+?)前$/,
  // "két hete", "3 éve": Hungarian says "ago" with the ending alone.
  /^(.+ (?:napja|hete|honapja|eve))$/,
];

/** "3 weeks ago", "vor zwei Monaten", "hace un año", "két hete": how far back, or null. */
function agoOf(words: string): Shift | null {
  for (const re of AGO) {
    const span = re.exec(words)?.[1];
    if (span === undefined) continue;
    // "неделю назад" and "год назад" leave the "one" out.
    const m = /^(\d{1,3}|[^\d\s]+)?\s*(.+)$/.exec(span);
    for (const [count, rest] of [
      [m?.[1] ?? "", m?.[2] ?? ""],
      [span.slice(0, 1), span.slice(1)],
      ["1", span],
    ] as const) {
      const n = /^\d+$/.test(count)
        ? Number(count)
        : COUNT_WORDS.findIndex((w) => w.split(" ").includes(count)) + 1;
      if (n < 1) continue;
      for (const unit of Object.keys(UNIT_OF) as Unit[]) {
        const pattern = UNIT_OF[unit].split(" ").map(plainPattern).join("|");
        if (new RegExp(`^(?:${pattern})$`, "u").test(rest.trim())) return { unit, by: -n };
      }
    }
  }
  return null;
}
/** The unit patterns are written without accents, except Cyrillic's й, which plainWords also strips. */
const plainPattern = (p: string): string => p.normalize("NFD").replace(/\p{M}/gu, "");

/* ── the calendar ── */

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** A real date as precisely as given, or null ("30 February", month 13). */
function real(year: number, month?: number, day?: number): string | null {
  if (year < 1800 || year > 2200) return null;
  const parts = [pad(year, 4), ...(month === undefined ? [] : [pad(month)])];
  if (month !== undefined && day !== undefined) parts.push(pad(day));
  try {
    return isoPartialDate(parts.join("-"));
  } catch {
    return null;
  }
}

function shifted(today: string, { unit, by }: Shift): string {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  if (unit === "year") return pad(y + by, 4);
  if (unit === "month") {
    const at = new Date(Date.UTC(y, m - 1 + by, 1));
    return at.toISOString().slice(0, 7);
  }
  const days = unit === "week" ? by * 7 : by;
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whether a date, month or year has begun by today. */
const begun = (date: string, today: string): boolean => date <= today.slice(0, date.length);

/** The latest such day that has happened: "dec 23" on the 25th is this year's, on the 2nd last year's. */
function latestDay(today: string, month: number, day: number): string | null {
  const year = Number(today.slice(0, 4));
  // Eight years back always holds a 29 February.
  for (let y = year; y >= year - 8; y--) {
    const date = real(y, month, day);
    if (date !== null && begun(date, today)) return date;
  }
  return null;
}

/** "26" → 2026, "98" → 1998: a two-figure year is the latest one that isn't years ahead. */
function fullYear(yy: number, today: string): number {
  const year = Number(today.slice(0, 4));
  const at = Math.floor(year / 100) * 100 + yy;
  return at > year + 1 ? at - 100 : at;
}

/* ── the reader ── */

const NUMERIC_ORDER: Readonly<Record<AppLocale, { yearLast: Order[]; short: Order[] }>> = (() => {
  const dayFirst = { yearLast: ["DMY", "MDY"], short: ["DMY", "YMD", "MDY"] } as {
    yearLast: Order[];
    short: Order[];
  };
  return {
    en: dayFirst,
    "de-DE": dayFirst,
    "es-ES": dayFirst,
    "fr-FR": dayFirst,
    "ru-RU": dayFirst,
    // Year first at home; a year at the end is the day-first habit from abroad.
    "hu-HU": { yearLast: ["DMY", "MDY"], short: ["YMD", "DMY", "MDY"] },
    "zh-Hans": { yearLast: ["MDY", "DMY"], short: ["YMD", "MDY", "DMY"] },
  };
})();
type Order = "DMY" | "MDY" | "YMD";
const MONTH_FIRST: ReadonlySet<AppLocale> = new Set(["hu-HU", "zh-Hans"]);

/** Each thing the words can mean, likeliest first; only real dates. */
function readings(words: string, ctx: DateContext): string[] {
  const { today, locale } = ctx;
  const out: (string | null)[] = [];

  const shift = RELATIVE.get(words) ?? agoOf(words);
  if (shift) return [shifted(today, shift)];

  // "2026年12月23日" is the same date with its separators written as words.
  const text = words
    .replace(/([一二三四五六七八九十]{1,2})月/g, (whole, n: string) => {
      const at = "一 二 三 四 五 六 七 八 九 十 十一 十二".split(" ").indexOf(n) + 1;
      return at > 0 ? `${at}月` : whole;
    })
    .replace(/(\d{1,2})月(?:份)?/g, " $1月 ")
    .replace(/(\d{1,2})[日号]/g, " $1 ")
    .replace(/(\d{2,4})年/g, " $1 ")
    // "Dec '23": the apostrophe marks a year.
    .replace(/'(\d{2})(?!\d)/g, (_, yy: string) => ` ${fullYear(Number(yy), today)} `)
    // "december23", "23rd", "23-án": letters and figures part.
    .replace(/(\p{L})(\d)/gu, "$1 $2")
    .replace(/(\d)(\p{L})/gu, "$1 $2");

  let month: number | null = null;
  let monthAt = -1;
  const nums: string[] = [];
  for (const token of text.split(/[\s.,/\\()–-]+/)) {
    if (token === "" || token === "月") {
      // "12月": the figure before it is the month.
      if (token === "月") {
        if (month !== null || nums.length === 0) return [];
        month = Number(nums.pop());
        monthAt = nums.length;
      }
      continue;
    }
    if (/^\d+$/.test(token)) {
      nums.push(token);
      continue;
    }
    const named = monthOf(token);
    if (named !== null) {
      if (month !== null) return [];
      month = named;
      monthAt = nums.length;
      continue;
    }
    if (!FILLER.has(token)) return [];
  }

  const long = nums.map((n) => n.length === 4);
  const n = nums.map(Number);
  if (nums.some((x) => x.length === 3 || (x.length > 4 && x.length !== 8))) return [];

  if (month !== null) {
    if (nums.length === 0) {
      const year = Number(today.slice(0, 4));
      const thisYear = real(year, month);
      out.push(thisYear && begun(thisYear, today) ? thisYear : real(year - 1, month));
    } else if (nums.length === 1) {
      const [x = 0] = n;
      if (long[0]) out.push(real(x, month));
      else {
        // "dec 23": the 23rd, or December 2023.
        const asYear = real(fullYear(x, today), month);
        out.push(latestDay(today, month, x));
        if (asYear && begun(asYear, today)) out.push(asYear);
      }
    } else if (nums.length === 2) {
      const [a = 0, b = 0] = n;
      if (long[0] && !long[1]) out.push(real(a, month, b));
      else if (long[1] && !long[0]) out.push(real(b, month, a));
      else if (!long[0] && !long[1]) {
        const dayThenYear = real(fullYear(b, today), month, a);
        const yearThenDay = real(fullYear(a, today), month, b);
        const yearFirst = MONTH_FIRST.has(locale) && monthAt === 1;
        out.push(...(yearFirst ? [yearThenDay, dayThenYear] : [dayThenYear]));
        if (!yearFirst && monthAt === 1) out.push(yearThenDay);
      }
    }
  } else if (nums.length === 1) {
    const [only = ""] = nums;
    if (only.length === 4) out.push(real(n[0] ?? 0));
    if (only.length === 8) {
      out.push(real(+only.slice(0, 4), +only.slice(4, 6), +only.slice(6, 8)));
    }
  } else if (nums.length === 2) {
    const [a = 0, b = 0] = n;
    if (long[0] && !long[1]) out.push(real(a, b));
    else if (long[1] && !long[0]) out.push(real(b, a));
    else if (!long[0] && !long[1]) {
      const dayMonth = latestDay(today, b, a);
      const monthDay = latestDay(today, a, b);
      const days = MONTH_FIRST.has(locale) ? [monthDay, dayMonth] : [dayMonth, monthDay];
      // "03/21": March 2021 as much as the 21st of March.
      const asMonth = real(fullYear(b, today), a);
      const month = asMonth && begun(asMonth, today) ? [asMonth] : [];
      out.push(...(b > 12 ? [...month, ...days] : [...days, ...month]));
    }
  } else if (nums.length === 3) {
    const [a = 0, b = 0, c = 0] = n;
    const as = (order: Order, year: (x: number) => number): string | null =>
      order === "DMY"
        ? real(year(c), b, a)
        : order === "MDY"
          ? real(year(c), a, b)
          : real(year(a), b, c);
    const same = (x: number): number => x;
    if (long[0] && !long[1] && !long[2]) out.push(as("YMD", same));
    else if (long[2] && !long[0] && !long[1]) {
      out.push(...NUMERIC_ORDER[locale].yearLast.map((o) => as(o, same)));
    } else if (!long.some(Boolean)) {
      const all = NUMERIC_ORDER[locale].short.map((o) => as(o, (x) => fullYear(x, today)));
      const likely = all.filter((d) => d !== null && begun(d, today));
      out.push(...(likely.length > 0 ? likely : all));
    }
  }
  return [...new Set(out.filter((d): d is string => d !== null))];
}

/** Pure: a typed date as precisely as it was said, or that it can't be read. */
export function readTypedDate(raw: string, ctx: DateContext): TypedDate {
  const words = plainWords(raw);
  if (words === "") return raw.trim() === "" ? { kind: "empty" } : { kind: "unreadable" };
  const found = readings(words, ctx);
  const usable = ctx.precision === "day" ? found.filter((d) => d.length === 10) : found;
  const [date, ...others] = usable;
  if (date !== undefined) return { kind: "value", date, others };
  return found[0] === undefined ? { kind: "unreadable" } : { kind: "needs_day", date: found[0] };
}

/** The person's own day, from the clock of the device they are typing on. */
export function localToday(now: Date = new Date()): string {
  return isoDate(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
}

/** The day it is in a business's own time zone; the UTC day when the zone isn't known. */
export function todayInZone(zone: string | null, now: Date = new Date()): string {
  const day = (timeZone: string): string =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  try {
    return isoDate(day(zone ?? "UTC"));
  } catch {
    return isoDate(now.toISOString().slice(0, 10));
  }
}
