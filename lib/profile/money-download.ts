// The money facts as a document an accountant can open (TASKS-TEDI 129):
// the rows of money-export.ts with columns in words. What the fact sheet
// says about a fact is what the file says: where it came from in its words,
// a figure that isn't known as such and never as a zero (rule 5), and an
// inferred one with what it was worked out from (rule 6).

import type { FsWords } from "../../components/profile/model";
import { gapKey, whereView } from "../../components/profile/model";
import { gapCell, dateCell, moneyCell, textCell } from "../download/cells";
import type { Cell, Column, DownloadDoc } from "../download/types";
import { capitalised, fileName } from "../download/doc-text";
import type { Tr } from "../i18n/tr";
import type { ExportPart, MoneyExportRow } from "./money-export";
import { noteWords } from "./note-words";

/** The figure, or what the fact sheet says when there is none. */
function amountCell(row: MoneyExportRow, fs: FsWords): Cell {
  if (row.money) return moneyCell(row.money);
  if (row.other !== null) return textCell(row.other);
  return gapCell(fs.tr(`plain.value.${gapKey({ status: row.status, source_kind: row.source })}`));
}

/** The rule or measurement behind a figure, and for a worked-out one what it uses. */
function howWords(how: string | null, row: MoneyExportRow, tr: Tr): string {
  const uses =
    row.source === "inferred" && row.derived_from.length > 0
      ? tr("money.uses", { list: row.derived_from.join(", ") })
      : null;
  return [how, uses].filter((x): x is string => x !== null && x !== "").join(" · ");
}

export function moneyDoc(args: {
  part: ExportPart;
  rows: readonly MoneyExportRow[];
  business: string;
  now: Date;
  /** The fact sheet's own words, and the locale. */
  fs: FsWords;
  /** The "exports" catalogue. */
  tr: Tr;
}): DownloadDoc {
  const { part, rows, fs, tr } = args;
  const history = part === "history";
  const columns: Column[] = [
    { key: "figure", label: tr("money.figure"), width: 2.4 },
    { key: "amount", label: tr("money.amount"), align: "right", width: 1.3 },
    { key: "from", label: tr("money.from"), width: 1.8 },
    { key: "since", label: tr("money.since"), width: 1 },
    ...(history ? [{ key: "until", label: tr("money.until"), width: 1 }] : []),
    { key: "how", label: tr("money.how"), width: 2.2 },
  ];
  return {
    title: tr(history ? "money.earlierTitle" : "money.title"),
    business: args.business,
    made_on: args.now.toISOString(),
    locale: fs.locale,
    filename: fileName(history ? "earlier-money-figures" : "money-facts", args.now),
    sections: [
      {
        columns,
        rows: rows.map((row) => {
          const where = whereView(
            {
              status: row.status,
              source_kind: row.source,
              source_detail: noteWords(row.source_detail),
              confidence: row.confidence,
              note: noteWords(row.note),
            },
            fs,
          );
          return [
            textCell(capitalised(row.label, fs.locale)),
            amountCell(row, fs),
            // Nobody has said or measured what was never asked.
            textCell(row.status === "unasked" ? "" : where.line),
            dateCell(row.observed_at),
            ...(history ? [row.superseded_at ? dateCell(row.superseded_at) : textCell("")] : []),
            textCell(howWords(where.how, row, tr)),
          ];
        }),
      },
    ],
  };
}
