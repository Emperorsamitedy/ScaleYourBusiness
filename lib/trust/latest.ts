// What happened last, for the bell (TASKS-TEDI 178): the bell is a small
// History, so these are History's own lines (./history-download), said with
// History's own words. What still waits for the person is left out, because
// the bell lists that above them; so is a measurement, which History shows as
// it stands now and not as something that happened at a moment.

import type { LedgerItem, LedgerRow } from "../../components/trust/ledger";
import { filterRows, groupRows } from "../../components/trust/ledger";
import { splitSummary } from "../../components/proposals/card-model";
import type { Tr } from "../i18n/tr";

export interface LatestLine {
  key: string;
  /** What happened, as History says it: "You approved", "Report written". */
  what: string;
  /** What it was about; null where the words above say it all. */
  title: string | null;
  at: string;
  href: string | null;
}

/** How many the bell shows. */
export const LATEST = 3;

function wordsOf(item: LedgerItem, you: string, plain: Tr): string {
  const own = item.rows[0]!.actor === you;
  if (item.kind === "superseded") {
    if (item.rows.length > 1) return plain("kind.supersededMany", { count: item.rows.length });
    return plain(own ? "kind.supersededYou" : "kind.superseded");
  }
  if (item.kind === "ran") return plain(own ? "kind.ranYou" : "kind.ran");
  return plain(`kind.${item.kind}`);
}

/** Pure: the last few things that happened, the newest first. */
export function latestLines(
  rows: readonly LedgerRow[],
  /** "ledgerWords" for who did it, "history.plain" for what happened. */
  words: { ledger: Tr; plain: Tr },
  now: number,
): LatestLine[] {
  const you = words.ledger("actor.you");
  const happened = filterRows(rows, "everything").filter(
    (r) =>
      r.kind !== "measured" &&
      r.waiting !== true &&
      typeof r.percent !== "number" &&
      Number.isFinite(r.at) &&
      r.at <= now,
  );
  return groupRows(happened)
    .slice(0, LATEST)
    .map((item) => {
      const first = item.rows[0]!;
      return {
        key: item.key,
        what: wordsOf(item, you, words.plain),
        title: item.rows.length > 1 ? null : splitSummary(first.title).title,
        at: new Date(first.at).toISOString(),
        href: first.href ?? null,
      };
    });
}
