// The free check's words that need the server: the form's options in the
// reader's language, and Eurostat's cell in words. Business types read
// their words from the bank (lib/bank), countries from Intl; no option's
// words are typed in here. What reaches the browser is text: the Eurostat
// snapshot stays on the server (check.test.ts).

import { loadFactWords } from "../bank/words";
import { countryWords } from "../benchmarks/compare";
import {
  ALL_SIZES,
  coversWords,
  groupWords,
  isMapped,
  parentGroup,
  sizeWords,
  typeEntry,
  unmappedWords,
} from "../benchmarks/map";
import { SNAPSHOT } from "../benchmarks/snapshot";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import type { CheckResult, OpsQuestion } from "./check";
import { BUSINESS_TYPES, COUNTRIES, countryOfLanguage, currencyOfCountry, groupOf } from "./check";

export async function entryOptions(locale: AppLocale) {
  const words = await loadFactWords(locale);
  const english = await loadFactWords("en");
  const name = (code: string) =>
    words.value("identity.business_type", code) ??
    english.value("identity.business_type", code) ??
    code;
  const collator = new Intl.Collator(locale);
  const regions = new Intl.DisplayNames([locale], { type: "region" });
  const unit = (currency: string) =>
    new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" })
      .formatToParts(0)
      .find((p) => p.type === "currency")?.value ?? currency;
  const questions: Record<string, Pick<OpsQuestion, "id" | "kind">[]> = {};
  for (const t of BUSINESS_TYPES) {
    questions[t] = groupOf(t).questions.map(({ id, kind }) => ({ id, kind }));
  }
  return {
    sectors: BUSINESS_TYPES.map((c) => ({ value: c, label: name(c) })).sort((a, b) =>
      collator.compare(a.label, b.label),
    ),
    countries: COUNTRIES.map((c) => ({
      value: c,
      label: regions.of(c) ?? c,
      unit: unit(currencyOfCountry(c)),
    })).sort((a, b) => collator.compare(a.label, b.label)),
    /** The figures each kind of business is asked for. */
    questions,
    country: countryOfLanguage(locale),
  };
}

/** What the comparison is with, or why there is none, in the reader's words. */
export interface BenchWords {
  /** "all restaurants, cafés and bars with up to 9 people in Hungary, 2024, Eurostat"; null when nothing is compared. */
  cell: string | null;
  /** What the group counts, and what to bear in mind about this cell. */
  notes: string[];
  /** Why there is no figure to compare with. */
  why: string | null;
}

/** Pure: a result's Eurostat side in words, from the codes it was stored with. */
export function benchWords(sector: string, result: CheckResult, locale: AppLocale): BenchWords {
  const w = { tr: trFor(locale, "benchmarksWords"), locale };
  const type = typeEntry(sector);
  const p = result.per_person;
  if (p.status === "none") {
    const why =
      p.why === "no_group" && type !== null && !isMapped(type)
        ? unmappedWords(sector, type.why, w)
        : trFor(
            locale,
            "entry",
          )(`person.none.${p.why === "outside_eu" ? "outsideEu" : "unpublished"}`);
    return { cell: null, notes: [], why };
  }
  const { nace, size, geo, year, flag } = p.bench;
  const own = isMapped(type) && type.nace === nace ? type : null;
  return {
    cell: w.tr("cell.words", {
      group: groupWords(nace, own?.group ?? parentGroup(nace), w),
      size: sizeWords(size, undefined, w),
      country: countryWords(SNAPSHOT, geo, w),
      year: String(year),
    }),
    notes: [
      ...(own ? [coversWords(nace, own.covers, w)] : []),
      ...(size === ALL_SIZES.code ? [w.tr("cell.everySize")] : []),
      ...(flag === "e" ? [trFor(locale, "entry")("person.estimated")] : []),
    ],
    why: null,
  };
}
