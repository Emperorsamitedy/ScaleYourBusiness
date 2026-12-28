// The monthly statement as a document (TASKS-TEDI 129): what ScaleX did in
// the month and what it proved to be worth, then what was found, as
// /statement says it. No figure yet is said, never printed as nothing.

import type { Grade } from "../core/grade";
import type { Money } from "../core/money";
import { gapCell, moneyCell, numberCell, textCell } from "../download/cells";
import type { Cell, DownloadDoc } from "../download/types";
import { capitalised } from "../download/doc-text";
import { monthYear } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import type { Tr } from "../i18n/tr";
import { headlineMoneyAllowed } from "./diagnosis-grade";
import type { Leak } from "./leaks";
import type { MonthlyStatement } from "./statement";

export type ShownLeak = Pick<
  Leak,
  "title" | "grade" | "status" | "currency" | "low_minor" | "high_minor" | "created_at"
>;

const ORDER: Record<Leak["status"], number> = {
  open: 0,
  in_progress: 1,
  accepted: 2,
  fixed_and_verified: 3,
};

/** Pure: what still needs doing first, then the oldest. */
export const byStanding = <T extends ShownLeak>(leaks: readonly T[]): T[] =>
  [...leaks].sort(
    (a, b) => ORDER[a.status] - ORDER[b.status] || a.created_at.localeCompare(b.created_at),
  );

/** §6.2: a leak's money shows only at grade A or B; below, the grade says why not. */
export function shownRange(
  l: ShownLeak,
): { currency: string; low_minor: number; high_minor: number } | null {
  return headlineMoneyAllowed(l.grade as Grade) &&
    l.currency !== null &&
    l.low_minor !== null &&
    l.high_minor !== null
    ? { currency: l.currency, low_minor: l.low_minor, high_minor: l.high_minor }
    : null;
}

/** The grades the statement words ("found.grade.<g>"); another prints as its letter. */
const GRADES = new Set(["A", "B", "C", "D"]);
export const gradeWords = (g: string, tr: Tr): string =>
  GRADES.has(g) ? tr(`found.grade.${g}`) : g;

export function statementDoc(args: {
  s: MonthlyStatement;
  leaks: readonly ShownLeak[];
  business: string;
  now: Date;
  locale: AppLocale;
  /** The "statement" and "exports" catalogues. */
  words: { statement: Tr; tr: Tr };
}): DownloadDoc {
  const { s, locale } = args;
  const { statement, tr } = args.words;
  const nothing = capitalised(statement("nothing"), locale);
  /** One line per currency, never added across two; with none, the words for it. */
  const lines = (label: string, list: readonly Money[]): Cell[][] =>
    list.length === 0
      ? [[textCell(label), gapCell(nothing)]]
      : list.map((m) => [textCell(label), moneyCell(m)]);
  const unproven = s.worth.not_yet_proven.inconclusive + s.worth.not_yet_proven.unmeasurable;
  const leaks = byStanding(args.leaks);
  return {
    title: statement("title"),
    business: args.business,
    period: capitalised(monthYear(`${s.month}-01`, locale), locale),
    made_on: args.now.toISOString(),
    locale,
    filename: `scalex-statement-${s.month}`,
    sections: [
      {
        title: statement("month.title"),
        note: statement("month.note"),
        columns: [
          { key: "what", label: tr("statement.what"), width: 3 },
          { key: "figure", label: tr("statement.figure"), align: "right", width: 1.4 },
        ],
        rows: [
          [textCell(statement("month.did")), numberCell(s.did.actions)],
          ...(s.did.undone > 0
            ? [[textCell(tr("statement.undone")), numberCell(s.did.undone)]]
            : []),
          ...lines(statement("month.worth"), s.worth.verified),
          ...lines(statement("month.losses"), s.worth.losses),
          [textCell(statement("month.waiting")), numberCell(unproven)],
          [
            textCell(statement("month.fee")),
            s.fee ? moneyCell(s.fee) : textCell(statement("month.feeNone")),
          ],
          ...(s.fee ? lines(statement("month.net"), s.worth.net_of_fee) : []),
          [textCell(tr("statement.queued")), numberCell(s.queued)],
        ],
      },
      {
        title: statement("found.title"),
        note: statement(leaks.length === 0 ? "found.none" : "found.sub"),
        columns: [
          { key: "problem", label: tr("statement.problem"), width: 3 },
          { key: "low", label: tr("statement.low"), align: "right", width: 1.2 },
          { key: "high", label: tr("statement.high"), align: "right", width: 1.2 },
          { key: "status", label: tr("statement.status"), width: 1.6 },
          { key: "sure", label: tr("statement.sure"), width: 1.4 },
        ],
        rows: leaks.map((l) => {
          const range = shownRange(l);
          const end = (minor: number | undefined): Cell =>
            range && minor !== undefined
              ? moneyCell({ amount_minor: minor, currency: range.currency })
              : gapCell(statement("found.noFigure"));
          return [
            textCell(l.title),
            end(range?.low_minor),
            end(range?.high_minor),
            textCell(statement(`found.status.${l.status}`)),
            textCell(gradeWords(l.grade, statement)),
          ];
        }),
      },
    ],
  };
}
