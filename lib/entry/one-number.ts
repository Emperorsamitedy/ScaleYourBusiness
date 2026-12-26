// The free check's saved results (v1 build spec §8.1 stage 1; TASKS-TEDI 7).
//
// A result is stored only when the visitor presses "Start with this filled
// in" or "Share" (app/api/entry/save), worked out again from the answers on
// the server. The row holds the answers and the result, never a person: no
// name, no email, no website address. Its token is the share link and the
// referral chain (§5.6).
//
// Two shapes are read back. v2 is today's (./check). v1 is the six-question
// check that ran until 2026-12-26: its rows are never worked out again, only
// shown as they were made, so its types stay and its sums are gone.

import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { entryLeads } from "../../db/schema";
import { isAppLocale } from "../i18n/locales";
import type { AppLocale } from "../i18n/locales";
import type { AnonymousComparison } from "../peers/benchmark";
import { precisionOf } from "../peers/cohort";
import type { CheckAnswers, CheckResult } from "./check";
import { checkAnswers, workOut } from "./check";

/** A v1 row's answers. */
export interface EntryAnswers {
  sector: string;
  /** ISO alpha-2. */
  country: string;
  revenue_band: string;
  employees: number;
  channel: string;
  operations: string;
}

export interface EntryLeak {
  id: string;
  /** Euro cents a month. */
  low_minor: number;
  high_minor: number;
  currency: "EUR";
  /** §8.2: always D — "your estimate". */
  grade: "D";
  /** The assumption it rested on: a share of monthly revenue, in basis points. */
  basis: { low_bp: number; high_bp: number; band: string };
  measure: string;
}

/** A v1 row's result. */
export interface EntryResult {
  leak: EntryLeak;
  comparison: AnonymousComparison;
  /** The visitor's own revenue per person, estimated from the band. */
  own_minor: number;
}

export type SavedEntry = { created_at: string } & (
  | { v: 1; answers: EntryAnswers; result: EntryResult }
  | { v: 2; answers: CheckAnswers; result: CheckResult }
);

/** A share token: unguessable, URL-safe, short. */
function newToken(): string {
  return randomBytes(12).toString("base64url");
}

/**
 * Work the answers out again and store them. `ref` is the share token the
 * visitor arrived from, if any. `token` is this result's own from an
 * earlier press: one result keeps one row and one link.
 */
export async function saveEntry(args: {
  answers: unknown;
  locale: string;
  ref?: string | null;
  token?: string | null;
}): Promise<{ token: string; result: CheckResult; answers: CheckAnswers }> {
  const answers = checkAnswers(args.answers);
  const result = workOut(answers);
  const had = args.token ? await entryByToken(args.token) : null;
  if (had?.v === 2 && sameAnswers(had.answers, answers)) {
    return { token: args.token!, result, answers };
  }
  const locale: AppLocale = isAppLocale(args.locale) ? args.locale : "en";
  let referredBy: string | null = null;
  if (args.ref) {
    const [from] = await db
      .select({ id: entryLeads.id })
      .from(entryLeads)
      .where(eq(entryLeads.token, args.ref))
      .limit(1);
    referredBy = from?.id ?? null;
  }
  const token = newToken();
  await db.insert(entryLeads).values({ token, answers, result, locale, referred_by: referredBy });
  return { token, result, answers };
}

/** Pure: whether two checked sets of answers say the same (the store may reorder keys). */
function sameAnswers(a: CheckAnswers, b: CheckAnswers): boolean {
  const flat = (x: CheckAnswers) =>
    JSON.stringify([
      [x.sector, x.country, x.employees, x.currency, x.takings_minor, x.site],
      Object.entries(x.ops).sort(([p], [q]) => p.localeCompare(q)),
    ]);
  return flat(a) === flat(b);
}

/** A saved result, as it was when it was made. */
export async function entryByToken(token: string): Promise<SavedEntry | null> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(token)) return null;
  const [row] = await db.select().from(entryLeads).where(eq(entryLeads.token, token)).limit(1);
  if (!row) return null;
  const created_at = row.created_at;
  if ((row.answers as { v?: unknown }).v === 2) {
    return {
      v: 2,
      answers: row.answers as CheckAnswers,
      result: row.result as CheckResult,
      created_at,
    };
  }
  const result = row.result as EntryResult;
  const c = result.comparison;
  // A result saved before D90 has no precision; it follows from what was saved.
  if (c.status === "served" && !(c as Partial<typeof c>).precision) {
    c.precision = precisionOf(c.cohort.businesses, c.cohort.widened);
  }
  return { v: 1, answers: row.answers as EntryAnswers, result, created_at };
}

/** §5.6: how far a shared result travelled — the leads that came from it, and theirs. */
export async function referralChain(token: string, maxDepth = 5): Promise<number> {
  const [root] = await db
    .select({ id: entryLeads.id })
    .from(entryLeads)
    .where(eq(entryLeads.token, token));
  if (!root) return 0;
  let frontier = [root.id];
  let total = 0;
  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
    const next: string[] = [];
    for (const id of frontier) {
      const rows = await db
        .select({ id: entryLeads.id })
        .from(entryLeads)
        .where(eq(entryLeads.referred_by, id));
      next.push(...rows.map((r) => r.id));
    }
    total += next.length;
    frontier = next;
  }
  return total;
}
