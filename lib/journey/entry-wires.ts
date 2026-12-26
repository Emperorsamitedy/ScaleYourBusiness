// The free check's answers the interview can take (ux-spec §7.0): pure,
// so the route that remembers a result and the tests read no database.

import type { SavedEntry } from "../entry/one-number";
import { minorUnitExponent } from "../core/money";

/** The cookie the result's button leaves for an hour (app/api/entry/keep). */
export const ENTRY_COOKIE = "syb_entry";
export const ENTRY_COOKIE_SECONDS = 60 * 60;
/**
 * The website typed into the check, for the same hour (app/api/entry/save).
 * Never an answer: the owner confirms what is read there (/intake/recon).
 */
export const ENTRY_SITE_COOKIE = "syb_entry_site";

const TOKEN = /^[A-Za-z0-9_-]{8,40}$/;

export function isEntryToken(token: string | undefined | null): token is string {
  return typeof token === "string" && TOKEN.test(token);
}

export interface EntryWire {
  questionId: string;
  wire: string | number | { amount_major: string; currency: string };
  /** Said beside the recorded fact: where this figure came from. */
  note?: string;
}

/** The provenance of last month's sales, on the fact itself. */
export const TAKINGS_NOTE = "free check: last month's sales, without VAT";

/** Minor units as the exact decimal the interview's money wire takes ("3000000.50"). */
function majorOf(minor: number, currency: string): string {
  const exp = minorUnitExponent(currency);
  const s = String(minor).padStart(exp + 1, "0");
  return exp === 0 ? s : `${s.slice(0, -exp)}.${s.slice(-exp)}`;
}

/**
 * Pure: the interview questions the check answered, as the interview's own
 * wire values, in the order they are written: the sales are asked for only
 * once money is said to be coming in. The trade's own figures are not here:
 * the interview has no question of the same meaning.
 */
export function entryWires(entry: Pick<SavedEntry, "v" | "answers">): EntryWire[] {
  const a = entry.answers;
  const out: EntryWire[] = [];
  if (a.sector) out.push({ questionId: "1.2", wire: a.sector });
  if (a.country) {
    // legal.country is free text the owner types; its English name reads back
    // through lib/core/country like any other answer.
    const name = new Intl.DisplayNames(["en"], { type: "region" }).of(a.country) ?? a.country;
    out.push({ questionId: "1.1b", wire: name });
  }
  if (Number.isInteger(a.employees) && a.employees >= 1) {
    out.push({ questionId: "1.6", wire: a.employees });
  }
  if ("takings_minor" in a && a.takings_minor !== null && a.takings_minor > 0) {
    out.push({ questionId: "4.1", wire: "yes" });
    out.push({
      questionId: "4.1a",
      wire: { amount_major: majorOf(a.takings_minor, a.currency), currency: a.currency },
      note: TAKINGS_NOTE,
    });
  }
  return out;
}

/** Pure: whether last month's sales come along: given, and not zero. */
export const carriesSales = (entry: Pick<SavedEntry, "v" | "answers">): boolean =>
  entryWires(entry).some((w) => w.questionId === "4.1a");
