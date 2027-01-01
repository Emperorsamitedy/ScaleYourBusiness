// The history as a document (TASKS-TEDI 129): the lines of the record the
// screen shows (components/trust/ledger.ts), every one of the chosen tab,
// said as the screen says them. The reference code stays, last, for whoever
// has to find one line again.

import type { LedgerFilter, LedgerRow, LedgerWords } from "../../components/trust/ledger";
import {
  factRow,
  filterRows,
  proposalRows,
  reportRow,
  solutionRows,
} from "../../components/trust/ledger";
import { keyWords } from "../../components/report/figures";
import { loadFactWords } from "../bank/words";
import { dateCell, textCell } from "../download/cells";
import type { DownloadDoc } from "../download/types";
import { capitalised, fileName } from "../download/doc-text";
import { dayMonthYear } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import type { Tr } from "../i18n/tr";
import { proposalIn } from "../proposals/title-words";
import { reportLines } from "../report/runs";
import { solutionLines } from "../solutions/lines";
import { factChanges } from "./fact-changes";
import { buildTrustView } from "./scorecard";

/** Every line of the record, as the screen builds them from /api/trust and /history. */
export async function historyRows(
  profileId: string,
  now: Date,
  w: LedgerWords,
): Promise<LedgerRow[]> {
  const { locale } = w;
  const [view, facts, factWords, reports, solutions] = await Promise.all([
    buildTrustView(profileId, now),
    factChanges(profileId),
    loadFactWords(locale),
    reportLines(profileId, now),
    solutionLines(profileId),
  ]);
  const rows = view.history.flatMap(({ proposal, outcome }) => {
    const p = proposalIn(proposal, locale);
    const summary = (p.action as { summary?: unknown } | null)?.summary;
    return proposalRows(
      { ...p, action: { summary: typeof summary === "string" ? summary : "" } },
      outcome,
      now.getTime(),
      w,
    );
  });
  for (const f of facts) {
    const label = (locale === "en" ? null : factWords.label(f.key)) ?? keyWords(f.key, false);
    rows.push(factRow({ ...f, label }, w));
  }
  for (const r of reports) rows.push(reportRow(r, w));
  for (const s of solutions) rows.push(...solutionRows(s, w));
  return rows;
}

/** What happened, as the screen says it: "You approved", "Lex ran it". */
function whatWords(row: LedgerRow, you: string, plain: Tr): string {
  const own = row.actor === you;
  if (row.kind === "superseded") return plain(own ? "kind.supersededYou" : "kind.superseded");
  if (row.kind === "ran") return plain(own ? "kind.ranYou" : "kind.ran");
  return plain(`kind.${row.kind}`);
}

export function historyDoc(args: {
  rows: readonly LedgerRow[];
  filter: LedgerFilter;
  business: string;
  now: Date;
  locale: AppLocale;
  /** "exports", "history", "history.plain" and "ledgerWords". */
  words: { tr: Tr; history: Tr; plain: Tr; ledger: Tr };
}): DownloadDoc {
  const { filter, locale } = args;
  const { tr, history, plain, ledger } = args.words;
  const you = ledger("actor.you");
  const rows = filterRows(args.rows, filter);
  return {
    title: history("title"),
    business: args.business,
    ...(filter === "everything" ? {} : { period: plain(`tab.${filter}`) }),
    made_on: args.now.toISOString(),
    locale,
    filename: fileName(filter === "everything" ? "history" : `history-${filter}`, args.now),
    sections: [
      {
        columns: [
          { key: "when", label: tr("history.when"), width: 1.1 },
          { key: "what", label: tr("history.what"), width: 1.6 },
          { key: "about", label: tr("history.about"), width: 3 },
          { key: "detail", label: tr("history.detail"), width: 2.4 },
          { key: "by", label: tr("history.by"), width: 1 },
          { key: "reference", label: tr("history.reference"), width: 1.3 },
        ],
        rows: rows.map((r) => {
          const at = new Date(r.at).toISOString();
          // An approved change still to run: its day, since a file is read on another day.
          const note =
            typeof r.runsAt === "number"
              ? tr("history.runs", {
                  day: dayMonthYear(new Date(r.runsAt).toISOString().slice(0, 10), locale),
                })
              : r.note;
          return [
            dateCell(r.timed ? at : at.slice(0, 10)),
            textCell(whatWords(r, you, plain)),
            textCell(r.title),
            textCell([note, r.detail].filter((x) => x !== null && x !== "").join(" · ")),
            textCell(capitalised(r.actor, locale)),
            textCell(r.ref),
          ];
        }),
      },
    ],
  };
}
