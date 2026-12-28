// The stock list as a document (TASKS-TEDI 129): how long each item lasts
// and what isn't selling, from the same reads as /stock. A count that wasn't
// measured, a cost not on file and a delivery time nobody gave are said in
// words, never as a zero or as ScaleX's own assumption (rules 5 and 25).

import { itemStatus, lastsWords } from "../../components/stock/stock-view";
import type { Money } from "../core/money";
import {
  dateCell,
  gapCell,
  moneyCell,
  moneyOr,
  numberCell,
  numberOr,
  textCell,
} from "../download/cells";
import type { Cell, Column, DownloadDoc, Section } from "../download/types";
import { fileName } from "../download/doc-text";
import { intlTag } from "../i18n/locales";
import type { AppLocale } from "../i18n/locales";
import type { Tr } from "../i18n/tr";
import type { CoverFlag } from "./cover";
import { COVER, coverFlag, soldRecently } from "./cover";
import type { CoverView } from "./cover-load";

export interface StockLine {
  key: string;
  name: string;
  source: string;
  as_of: string;
  on_hand: number;
  sold_recent: number | null;
  runs_out: { earliest: string; latest: string | null } | null;
  flag: CoverFlag;
  /** The delivery time the owner gave; null while ScaleX assumes one. */
  lead_days: number | null;
}

export interface SlowLine {
  key: string;
  name: string;
  slow: boolean;
  on_hand: number;
  sold_90: number | null;
  tied: Money | null;
  /** The cost behind it is the owner's own figure, not the shop's. */
  stated_cost: boolean;
}

/** Pure: the two lists, from the same read the screen makes. */
export function stockLines(view: CoverView): { items: StockLine[]; slow: SlowLine[] } {
  return {
    items: view.rows.map((r) => ({
      key: r.key,
      name: r.name,
      source: r.source,
      as_of: r.item.as_of,
      on_hand: r.item.on_hand,
      sold_recent: soldRecently(r.cover),
      runs_out: r.cover.runs_out,
      flag: coverFlag(r.cover),
      lead_days: r.cover.lead.basis === "stated" ? r.cover.lead.days : null,
    })),
    slow: view.stock.slow.map(({ item, assessment }) => ({
      key: `${item.connection_id}:${item.ref}`,
      name: item.name,
      slow: assessment.flag === "SLOW",
      on_hand: item.on_hand,
      sold_90: assessment.sold[90],
      tied:
        assessment.cash_tied_minor !== null && item.currency !== null
          ? { amount_minor: assessment.cash_tied_minor, currency: item.currency }
          : null,
      stated_cost: item.cost_basis === "stated",
    })),
  };
}

/** The money tied up in all of it, only when every item has a cost in one currency. */
function tiedTotal(slow: readonly SlowLine[]): Money | null {
  const known = slow.flatMap((s) => (s.tied ? [s.tied] : []));
  const currency = known[0]?.currency;
  if (known.length < 2 || known.length < slow.length || currency === undefined) return null;
  if (known.some((m) => m.currency !== currency)) return null;
  return { amount_minor: known.reduce((sum, m) => sum + m.amount_minor, 0), currency };
}

export function stockDoc(args: {
  items: readonly StockLine[];
  slow: readonly SlowLine[];
  today: string;
  business: string;
  now: Date;
  locale: AppLocale;
  /** The "stock" and "exports" catalogues. */
  words: { stock: Tr; tr: Tr };
}): DownloadDoc {
  const { slow, locale, today } = args;
  const { stock, tr } = args.words;
  const items = [...args.items].sort((a, b) => a.name.localeCompare(b.name, intlTag(locale)));
  const notKnown = stock("lasts.unknown");
  const slowKeys = new Set(slow.filter((s) => s.slow).map((s) => s.key));

  // What every line shares is said once, at the top.
  const counted = [...new Set(items.map((i) => i.as_of))];
  const sources = [...new Set(items.map((i) => i.source))];
  const facts: { label: string; value: Cell }[] = [
    ...(counted.length === 1
      ? [{ label: tr("stock.counted"), value: dateCell(counted[0] ?? "") }]
      : []),
    ...(sources.length === 1
      ? [{ label: tr("stock.source"), value: textCell(sources[0] ?? "") }]
      : []),
  ];
  const lastsColumns: Column[] = [
    { key: "item", label: stock("col.item"), width: 2.6 },
    { key: "on_hand", label: stock("lasts.colStock"), align: "right", width: 1 },
    {
      key: "sold",
      label: stock("lasts.colSold", { days: COVER.window_days }),
      align: "right",
      width: 1.1,
    },
    { key: "lasts", label: stock("lasts.colLasts"), width: 1.4 },
    { key: "delivery", label: tr("stock.delivery"), align: "right", width: 1.2 },
    { key: "status", label: stock("lasts.colStatus"), width: 1.4 },
    ...(counted.length > 1 ? [{ key: "counted", label: tr("stock.counted"), width: 1.1 }] : []),
    ...(sources.length > 1 ? [{ key: "source", label: tr("stock.source"), width: 1.1 }] : []),
  ];
  const sections: Section[] = [
    {
      title: stock("lasts.title"),
      columns: lastsColumns,
      rows: items.map((i) => {
        const lasts = lastsWords(i, today, { tr: stock, locale });
        return [
          textCell(i.name),
          numberCell(i.on_hand),
          numberOr(i.sold_recent, notKnown),
          lasts === notKnown ? gapCell(lasts) : textCell(lasts),
          numberOr(i.lead_days, tr("stock.deliveryNone")),
          textCell(stock(`status.${itemStatus(i, slowKeys)}`)),
          ...(counted.length > 1 ? [dateCell(i.as_of)] : []),
          ...(sources.length > 1 ? [textCell(i.source)] : []),
        ];
      }),
    },
  ];
  if (slow.length > 0) {
    const total = tiedTotal(slow);
    sections.push({
      title: stock("slow.emptyLabel"),
      ...(slow.some((s) => s.stated_cost && s.tied) ? { note: tr("stock.statedCost") } : {}),
      columns: [
        { key: "item", label: stock("col.item"), width: 2.6 },
        { key: "on_hand", label: stock("lasts.colStock"), align: "right", width: 1 },
        {
          key: "sold",
          label: stock("lasts.colSold", { days: 90 }),
          align: "right",
          width: 1.2,
        },
        { key: "tied", label: stock("col.cashTied"), align: "right", width: 1.4 },
      ],
      rows: slow.map((s) => [
        textCell(s.name),
        numberCell(s.on_hand),
        numberOr(s.sold_90, notKnown),
        moneyOr(s.tied, notKnown),
      ]),
      ...(total
        ? { total: [textCell(tr("total")), textCell(""), textCell(""), moneyCell(total)] }
        : {}),
    });
  }
  return {
    title: tr("stock.title"),
    business: args.business,
    made_on: args.now.toISOString(),
    locale,
    ...(facts.length > 0 ? { facts } : {}),
    sections,
    filename: fileName("stock", args.now),
  };
}
