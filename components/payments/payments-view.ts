// The payments screen's pure helpers — P6-05. Grouping by stage, the words
// for a stage and for a file's "why not", a refusal code into words, and an
// amount as typed into exact minor units (rule 1). No React, so the tests
// hold them without a browser.

import type { PaymentRow } from "../../app/api/payments/route";
import type { Money } from "../../lib/core/money";
import { format, parseMoneyMinor } from "../../lib/core/money";
import type { Tr } from "../../lib/i18n/tr";

export interface PaymentGroups {
  ready: PaymentRow[];
  waiting: PaymentRow[];
  closed: PaymentRow[];
}

/** Pure: ready for the bank, waiting for a decision, and the rest (paid, declined, lapsed). */
export function groupPayments(rows: readonly PaymentRow[]): PaymentGroups {
  const out: PaymentGroups = { ready: [], waiting: [], closed: [] };
  for (const r of rows) {
    if (r.stage === "ready") out.ready.push(r);
    else if (r.stage === "waiting" || r.stage === "blocked" || r.stage === "changes") {
      out.waiting.push(r);
    } else out.closed.push(r);
  }
  // Ready ones in the order they're due.
  out.ready.sort((a, b) => a.execution_date.localeCompare(b.execution_date));
  return out;
}

/** Pure: the stage in words. */
export function stageWord(row: Pick<PaymentRow, "stage">, tr: Tr): string {
  return tr(`stage.${row.stage}`);
}

/** Pure: whether the row can go in a SEPA file, or why not, in words. */
export function fileWord(row: Pick<PaymentRow, "file_bar">, tr: Tr): string {
  return row.file_bar === null ? tr("file.yes") : tr(`file.bar.${row.file_bar}`);
}

const REFUSALS = new Set([
  "iban_empty",
  "iban_format",
  "iban_country",
  "iban_length",
  "iban_checksum",
  "bic",
  "name",
  "amount",
  "currency",
  "reference",
  "date",
  "date_past",
  "date_far",
  "pays_kind",
  "supplier",
  "cost_item",
  "purchase_order",
  "not_found",
  "not_ready",
  "no_session",
  "none_ready",
  "no_payer",
  "none_for_file",
  // Export batches (the owner's decision of 2026-11-09).
  "all_in_file",
  "taken",
  "no_such_file",
  "file_erased",
]);

/** Pure: a refusal from the server in the reader's words; its own text when it has no code. */
export function refusalWords(body: { error?: unknown; code?: unknown }, tr: Tr): string {
  if (typeof body.code === "string" && REFUSALS.has(body.code)) return tr(`refusal.${body.code}`);
  return typeof body.error === "string" ? body.error : tr("error.generic");
}

/** Pure: an amount as typed ("1 234,50", "61.00") → exact minor units, or null. */
export function amountToMinor(raw: string, currency: string): number | null {
  const c = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) return null;
  const minor = parseMoneyMinor(raw, c);
  return minor !== null && minor > 0 ? minor : null;
}

/** Pure: Money in the reader's locale. */
export function moneyText(m: Money, locale: string): string {
  try {
    return format(m, locale);
  } catch {
    return `${m.amount_minor} ${m.currency}`;
  }
}

/**
 * Pure: the ready payments a NEW file would hold — those in no downloaded
 * file yet; for SEPA, only those that can go in a SEPA file. A payment is in
 * one file at most (the owner's decision of 2026-11-09), so the same
 * payment is never offered in two new files.
 */
export function newFileRows(rows: readonly PaymentRow[], format: "sepa" | "steps"): PaymentRow[] {
  return rows.filter(
    (r) => r.stage === "ready" && r.in_file === null && (format === "steps" || r.file_bar === null),
  );
}

/** Pure: the sum of the payments a new SEPA file would hold, in minor units (rule 1: integers only). */
export function fileTotalMinor(rows: readonly PaymentRow[]): number {
  return newFileRows(rows, "sepa")
    .filter((r) => r.amount.currency === "EUR")
    .reduce((sum, r) => sum + r.amount.amount_minor, 0);
}

/** Pure: which downloaded file a payment is already in, in words, or that it is in none. */
export function inFileWord(
  row: Pick<PaymentRow, "in_file">,
  tr: Tr,
  date: (iso: string) => string,
): string {
  if (row.in_file === null) return tr("exported.no");
  return tr(`exported.${row.in_file.format}`, { date: date(row.in_file.made_on) });
}

/* ── With context (2026-11-30, the owner: screens that open empty "look fake") ──
   Before anything is prepared, the screen lists the bills the owner's own
   costs list says are coming, each one ready to prepare. The days follow the
   cash forecast's own rule (lib/cash/model): a monthly cost on the 1st, a
   quarterly one on the 1st of January, April, July and October; a yearly
   cost with no date is set aside, not listed. Nothing is paid from here. */

export interface DueBill {
  id: string;
  label: string | null;
  amount: Money;
  /** The day it falls due, YYYY-MM-DD. */
  on: string;
  cadence: "monthly" | "quarterly";
}

const QUARTER_STARTS = new Set([1, 4, 7, 10]);

/** Pure: the next 1st of a month on or after a day, in a month the test accepts. */
function nextFirst(today: string, ok: (month: number) => boolean): string {
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  if (Number(today.slice(8, 10)) !== 1) m += 1;
  for (let i = 0; i < 13; i++) {
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (ok(m)) return `${y}-${String(m).padStart(2, "0")}-01`;
    m += 1;
  }
  return today;
}

/** Pure: the next time each monthly or quarterly cost falls due, soonest first. */
export function dueBills(
  costs: readonly {
    id: string;
    label: string | null;
    amount: Money | null;
    cadence?: string | null;
  }[],
  today: string,
): DueBill[] {
  const out: DueBill[] = [];
  for (const c of costs) {
    if (!c.amount || (c.cadence !== "monthly" && c.cadence !== "quarterly")) continue;
    out.push({
      id: c.id,
      label: c.label,
      amount: c.amount,
      cadence: c.cadence,
      on: nextFirst(today, c.cadence === "monthly" ? () => true : (m) => QUARTER_STARTS.has(m)),
    });
  }
  return out.sort(
    (a, b) => a.on.localeCompare(b.on) || b.amount.amount_minor - a.amount.amount_minor,
  );
}

/** Pure: the costs with an amount whose own words for how often put no day on them, largest first. */
export function undatedBills<
  C extends { label: string | null; amount: Money | null; cadence_words?: string },
>(costs: readonly C[]): (C & { amount: Money; cadence_words: string })[] {
  return costs
    .filter(
      (c): c is C & { amount: Money; cadence_words: string } =>
        c.amount !== null && c.cadence_words !== undefined,
    )
    .sort((a, b) => b.amount.amount_minor - a.amount.amount_minor);
}

/** Pure: the soonest day's bills in one currency: the head's figure. Null when there are none. */
export function soonest(
  bills: readonly DueBill[],
): { on: string; total: Money; count: number } | null {
  const first = bills[0];
  if (!first) return null;
  const same = bills.filter(
    (b) => b.on === first.on && b.amount.currency === first.amount.currency,
  );
  return {
    on: first.on,
    count: same.length,
    total: {
      amount_minor: same.reduce((n, b) => n + b.amount.amount_minor, 0),
      currency: first.amount.currency,
    },
  };
}
