// The free check, "See where your business stands" (TASKS-TEDI 7, D62 as
// amended 2026-12-26). Pure: no database, no network, no clock, no model.
//
// Two results from figures the visitor typed:
//   · their sales per person a month beside Eurostat's figure for their
//     kind of business, size and country (lib/ideas/sector's comparison, so
//     /benchmarks says the same after a sign-up)
//   · one sum of their own trade, with every figure it rests on (rule 6)
// "I don't know" is null, zero is zero, and a blank field is neither: it is
// an error on that field (rule 5). What each trade is asked is data
// (specs/entry-v2.json, rule 4).
//
// Server only: it reads the Eurostat snapshot, about a megabyte. A client
// component takes its types and never its values (check.test.ts).

import benchmarkMap from "../../specs/benchmark-map-v1.json";
import entryFile from "../../specs/entry-v2.json";
import type { Reading } from "../benchmarks/compare";
import { pickCell, teurToMinor } from "../benchmarks/compare";
import { geoFor, isMapped, sizeClassesFor, typeEntry } from "../benchmarks/map";
import { SNAPSHOT, cellIndex, isValue } from "../benchmarks/snapshot";
import { parseAmount } from "../competitors/extract";
import { ratioBp, scaleMinorBy } from "../core/money";
import { sectorLines } from "../ideas/sector";
import { readBoxFigure } from "../intake/amount-input";

export type SumKind = "missed_value" | "share_of_sales" | "weeks_of_stock" | "days_waiting";

export interface OpsQuestion {
  id: string;
  kind: "count" | "money";
  min?: number;
  max?: number;
}
interface Group {
  types: string[];
  questions: OpsQuestion[];
  result: SumKind;
  measure: string;
}

const SPEC = entryFile as unknown as {
  people: { min: number; max: number };
  max_amount_major: number;
  groups: Record<string, Group | string>;
  countries_outside_eu: string[];
  currency_by_country: Record<string, string>;
  country_by_language: Record<string, string>;
};

/** The bank's business types (benchmark-map-v1.json), the first question's options. */
export const BUSINESS_TYPES = Object.keys(
  (benchmarkMap as { business_types: Record<string, unknown> }).business_types,
);

/** The EU (Eurostat writes Greece "EL") and the nearby markets ScaleX already serves. */
export const COUNTRIES = [
  ...(benchmarkMap as { countries: { eu27: string[] } }).countries.eu27.map((c) =>
    c === "EL" ? "GR" : c,
  ),
  ...SPEC.countries_outside_eu,
];

export const PEOPLE = SPEC.people;

/** Pure: the money a country's amounts are typed in. */
export const currencyOfCountry = (iso: string): string => SPEC.currency_by_country[iso] ?? "EUR";

/** Pure: the country the form opens on in this language, or none. */
export const countryOfLanguage = (locale: string): string => SPEC.country_by_language[locale] ?? "";

/** Pure: what a kind of business is asked for, and what it makes. */
export function groupOf(sector: string): Group & { id: string } {
  for (const [id, g] of Object.entries(SPEC.groups)) {
    if (typeof g !== "string" && g.types.includes(sector)) return { id, ...g };
  }
  return { id: "services", ...(SPEC.groups.services as Group) };
}

export interface CheckAnswers {
  v: 2;
  /** A business type from the bank's vocabulary. */
  sector: string;
  /** ISO alpha-2. */
  country: string;
  /** Everyone who works there, the owner included. */
  employees: number;
  currency: string;
  /** Last month's sales, without VAT; null is "I don't know". */
  takings_minor: number | null;
  /** Whether there is a website. Its address is never an answer. */
  site: "given" | "none" | "not_said";
  /** The trade's own figures by question id: a count, or minor units of `currency`; null is "I don't know". */
  ops: Record<string, number | null>;
}

/** Why an answer can't be used, by field: left empty, or not readable as what the field asks. */
export type FieldFault = "blank" | "unreadable";

export class CheckError extends Error {
  constructor(readonly fields: Record<string, FieldFault>) {
    super(`answers to look at: ${Object.keys(fields).join(", ")}`);
    this.name = "CheckError";
  }
}

/** Pure: a typed amount in minor units of `currency`. Zero is an amount; anything unclear is null. */
export function typedAmount(raw: string, currency: string): number | null {
  const read = readBoxFigure(raw, currency, "en");
  // "1.200" is twelve hundred here: nobody's month, stock or price has three decimals.
  const decimal =
    read.kind === "value" ? read.decimal : read.kind === "ambiguous" ? read.grouped : null;
  if (decimal === null) return null;
  if (decimal === "0") return 0;
  const minor = parseAmount(decimal, currency, true);
  const max = parseAmount(String(SPEC.max_amount_major), currency, true)!;
  return minor !== null && minor <= max ? minor : null;
}

/** Pure: a typed whole number inside its limits, or null. */
function typedCount(raw: unknown, min: number, max: number): number | null {
  const s = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^\d{1,6}$/.test(s)) return null;
  const n = Number(s);
  return n >= min && n <= max ? n : null;
}

const isBlank = (v: unknown) => v === undefined || (typeof v === "string" && v.trim() === "");

/**
 * Pure: the answers as sent, checked. Amounts and counts arrive as they were
 * typed; null is a ticked "I don't know". Every field at fault is named at once.
 */
export function checkAnswers(raw: unknown): CheckAnswers {
  const a = (raw !== null && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const faults: Record<string, FieldFault> = {};
  const listed = (k: string, list: readonly string[]): string => {
    const v = typeof a[k] === "string" ? (a[k] as string) : "";
    if (!list.includes(v)) faults[k] = v === "" ? "blank" : "unreadable";
    return v;
  };
  const sector = listed("sector", BUSINESS_TYPES);
  const country = listed("country", COUNTRIES);
  const currency = currencyOfCountry(country);
  const employees = typedCount(a.employees, PEOPLE.min, PEOPLE.max);
  if (employees === null) faults.employees = isBlank(a.employees) ? "blank" : "unreadable";

  const figure = (k: string, v: unknown, q: Omit<OpsQuestion, "id">): number | null => {
    if (v === null) return null;
    const n =
      q.kind === "count"
        ? typedCount(v, q.min ?? 0, q.max ?? 1000)
        : typeof v === "string"
          ? typedAmount(v, currency)
          : null;
    if (n === null) faults[k] = isBlank(v) ? "blank" : "unreadable";
    return n;
  };
  const takings = figure("takings", a.takings, { kind: "money" });
  const given = (a.ops !== null && typeof a.ops === "object" ? a.ops : {}) as Record<
    string,
    unknown
  >;
  const ops: Record<string, number | null> = {};
  for (const q of groupOf(sector).questions) ops[q.id] = figure(q.id, given[q.id], q);
  if (Object.keys(faults).length > 0) throw new CheckError(faults);
  return {
    v: 2,
    sector,
    country,
    employees: employees!,
    currency,
    takings_minor: takings,
    site: a.site === "given" || a.site === "none" ? a.site : "not_said",
    ops,
  };
}

/** Eurostat's cell as it was read: codes, year and value, so a later snapshot never changes a result. */
export interface CheckBench {
  geo: string;
  nace: string;
  size: string;
  year: number;
  /** Eurostat's flag ("e": estimated), when there is one. */
  flag: string | null;
  /** Net turnover per person employed in the year, in thousands of euro, as published. */
  teur: number;
  /** The same a month, in minor units of the answers' currency at that year's average rate. */
  month_minor: number;
}

export type PerPerson =
  | { status: "compared"; own_minor: number; bench: CheckBench; reading: Reading }
  /** Last month's sales aren't known: Eurostat's figure on its own. */
  | { status: "bench_only"; bench: CheckBench }
  | { status: "none"; why: "outside_eu" | "no_group" | "unpublished" };

/** Pure: sales per person a month beside Eurostat's, both sides a twelfth of the year's. */
export function perPerson(a: CheckAnswers): PerPerson {
  const type = typeEntry(a.sector);
  if (!isMapped(type)) return { status: "none", why: "no_group" };
  const geo = geoFor(a.country);
  if (geo.status !== "eu") return { status: "none", why: "outside_eu" };
  const month = (minor: number) => scaleMinorBy(minor, 1, 12);
  const line = sectorLines({
    typeCode: a.sector,
    iso: a.country,
    team: a.employees,
    currency: a.currency,
    at_plan: a.takings_minor === null ? null : { revenue_minor: a.takings_minor, margin_bp: null },
  }).per_person;
  const sizes = sizeClassesFor(a.employees, null).codes;
  const pick = pickCell(SNAPSHOT, geo.geo, type, sizes, "NETTUR_EMP_TEUR");
  const year = pick && teurToMinor(SNAPSHOT, pick.value.value, a.currency, pick.cell.year);
  if (!pick || !year) return { status: "none", why: "unpublished" };
  const cell = cellIndex(SNAPSHOT)(pick.cell.geo, pick.cell.nace, pick.cell.size);
  const figure = cell?.values.NETTUR_EMP_TEUR;
  const bench: CheckBench = {
    geo: pick.cell.geo,
    nace: pick.cell.nace,
    size: pick.cell.size,
    year: pick.cell.year,
    flag: (isValue(figure) && figure.flag) || null,
    teur: pick.value.value,
    month_minor: month(year.minor),
  };
  if (!line) return { status: "bench_only", bench };
  return { status: "compared", own_minor: month(line.own), bench, reading: line.reading };
}

/** The one sum, with every figure it rests on. */
export type CheckSum =
  | {
      kind: "missed_value";
      status: "shown";
      missed: number;
      price_minor: number;
      week_minor: number;
      month_minor: number;
    }
  | {
      kind: "share_of_sales";
      status: "shown";
      bought_minor: number;
      takings_minor: number;
      /** Basis points of last month's sales. */
      share_bp: number;
      /** What one percent of last month's sales is. */
      point_minor: number;
    }
  | {
      kind: "weeks_of_stock";
      status: "shown";
      stock_minor: number;
      bought_minor: number;
      /** Tenths of a week. */
      tenths: number;
    }
  | {
      kind: "days_waiting";
      status: "shown";
      unpaid_minor: number;
      takings_minor: number;
      /** Tenths of a day. */
      tenths: number;
    }
  /** The figure the sum is about is zero: none, by the visitor's own count. */
  | { kind: SumKind; status: "none"; field: string }
  /** What isn't known, and what is zero but would be divided by; each names its record. */
  | { kind: SumKind; status: "no_figure"; unknown: string[]; zero: string[] };

/** A year in weeks over a year in months, and the days a month counts as. */
export const WEEKS = 52;
export const MONTHS = 12;
export const MONTH_DAYS = 30;

/** Pure: the one sum of this trade. */
export function oneSum(a: CheckAnswers): CheckSum {
  const { result: kind, questions } = groupOf(a.sector);
  const [top, other] = questions as [OpsQuestion, OpsQuestion | undefined];
  const first = a.ops[top.id] ?? null;
  if (first === 0) return { kind, status: "none", field: top.id };
  // What the first figure is set against: the trade's second figure, or last month's sales.
  const againstId = other?.id ?? "takings";
  const against = other ? (a.ops[other.id] ?? null) : a.takings_minor;
  const unknown = [...(first === null ? [top.id] : []), ...(against === null ? [againstId] : [])];
  const zero = against === 0 && kind !== "missed_value" ? [againstId] : [];
  if (first === null || against === null || zero.length > 0) {
    return { kind, status: "no_figure", unknown, zero };
  }
  switch (kind) {
    case "missed_value": {
      const week = first * against;
      return {
        kind,
        status: "shown",
        missed: first,
        price_minor: against,
        week_minor: week,
        month_minor: scaleMinorBy(week, WEEKS, MONTHS),
      };
    }
    case "share_of_sales":
      return {
        kind,
        status: "shown",
        bought_minor: first,
        takings_minor: against,
        share_bp: ratioBp(first, against),
        point_minor: scaleMinorBy(against, 1, 100),
      };
    case "weeks_of_stock":
      return {
        kind,
        status: "shown",
        stock_minor: first,
        bought_minor: against,
        tenths: scaleMinorBy(first, WEEKS * 10, against * MONTHS),
      };
    case "days_waiting":
      return {
        kind,
        status: "shown",
        unpaid_minor: first,
        takings_minor: against,
        tenths: scaleMinorBy(first, MONTH_DAYS * 10, against),
      };
  }
}

export interface CheckResult {
  v: 2;
  currency: string;
  employees: number;
  per_person: PerPerson;
  sum: CheckSum;
  /** The entry.measure sentence under the sum: how ScaleX would measure it. */
  measure: string;
}

/** Pure: the whole result for these answers. */
export function workOut(a: CheckAnswers): CheckResult {
  return {
    v: 2,
    currency: a.currency,
    employees: a.employees,
    per_person: perPerson(a),
    sum: oneSum(a),
    measure: groupOf(a.sector).measure,
  };
}
