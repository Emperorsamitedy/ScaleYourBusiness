// The cash forecast as a document (TASKS-TEDI 129): the weeks of /cash, the
// bills in them, and what all of it is built on (rule 25), with the note
// that it is a planning aid (rule 26). Amounts in whole units, as the screen
// says them: an estimate has no cents.

import { shortDate } from "../charts/model";
import { minorUnitExponent, roundMinorTo } from "../core/money";
import type { Money } from "../core/money";
import { dateCell, gapCell, moneyCell, textCell } from "../download/cells";
import type { DownloadDoc, Section } from "../download/types";
import { capitalised, fileName } from "../download/doc-text";
import type { AppLocale } from "../i18n/locales";
import type { Tr } from "../i18n/tr";
import { outUncounted, type CashReady } from "./model";

/** Pure: an amount in whole major units, in integers. */
const whole = (minor: number, currency: string): Money => ({
  amount_minor: roundMinorTo(Math.round(minor), 10 ** minorUnitExponent(currency)),
  currency,
});

export function cashDoc(args: {
  f: CashReady;
  business: string;
  now: Date;
  locale: AppLocale;
  /** The "cash", "cash.plain" and "exports" catalogues. */
  words: { cash: Tr; plain: Tr; tr: Tr };
}): DownloadDoc {
  const { f, locale } = args;
  const { cash, plain, tr } = args.words;
  const amount = (minor: number) => moneyCell(whole(minor, f.currency));
  // No cost at all is listed: what goes out is not known, and not a zero (rule 5).
  const none = outUncounted(f);
  const out = (minor: number) =>
    none === null ? amount(minor) : gapCell(capitalised(none, locale));
  const right = { align: "right" as const, width: 1.2 };
  const bills = f.weeks.flatMap((w) => w.due);
  /** Whole sentences, each on a line of its own; none, no list. */
  const sentences = (title: string, list: readonly string[]): Section[] =>
    list.length === 0
      ? []
      : [
          {
            title,
            columns: [{ key: "what", label: tr("cash.what") }],
            rows: list.map((x) => [textCell(capitalised(x, locale))]),
          },
        ];
  const sections: Section[] = [
    {
      title: cash("weeks.label"),
      note: tr("cash.slowGood"),
      columns: [
        { key: "week", label: tr("cash.week"), width: 1.2 },
        { key: "in_slow", label: tr("cash.inSlow"), ...right },
        { key: "in_good", label: tr("cash.inGood"), ...right },
        { key: "out_slow", label: tr("cash.outSlow"), ...right },
        { key: "out_good", label: tr("cash.outGood"), ...right },
        { key: "left_slow", label: tr("cash.leftSlow"), ...right },
        { key: "left_good", label: tr("cash.leftGood"), ...right },
      ],
      rows: f.weeks.map((w) => {
        const dated = w.fixed_out + w.debt_out;
        return [
          dateCell(w.start),
          amount(w.money_in.low),
          amount(w.money_in.high),
          out(dated + w.variable_out.low),
          out(dated + w.variable_out.high),
          amount(w.balance.low),
          amount(w.balance.high),
        ];
      }),
    },
    ...(bills.length > 0
      ? [
          {
            title: tr("cash.bills"),
            columns: [
              { key: "day", label: tr("cash.day"), width: 1 },
              { key: "bill", label: tr("cash.bill"), width: 3 },
              { key: "amount", label: tr("money.amount"), ...right },
            ],
            rows: bills.map((d) => [
              // A cost counted week by week has no day of its own: its week is said.
              d.cadence === "weekly"
                ? textCell(cash("view.weekOf", { day: shortDate(d.on, locale) }))
                : dateCell(d.on),
              textCell(
                d.set_aside
                  ? plain(d.cadence === "annual" ? "twelfth" : "part", { item: d.label })
                  : d.label,
              ),
              amount(d.amount_minor),
            ]),
          },
        ]
      : []),
    {
      title: tr("cash.built"),
      columns: [
        { key: "what", label: tr("cash.what"), width: 1.4 },
        { key: "figure", label: tr("cash.figure"), width: 2 },
        { key: "from", label: tr("money.from"), width: 2.4 },
      ],
      rows: f.sources.map((x) => [
        textCell(capitalised(x.label, locale)),
        textCell(capitalised(x.value, locale)),
        textCell(capitalised(x.source, locale)),
      ]),
    },
    ...sentences(plain("built.assumed"), f.assumptions),
    ...sentences(cash("sources.leftOut"), f.left_out),
  ];
  return {
    title: tr("cash.title"),
    business: args.business,
    made_on: args.now.toISOString(),
    locale,
    facts: [
      {
        label: tr("cash.start"),
        value: moneyCell({ amount_minor: f.start.amount_minor, currency: f.currency }),
      },
      ...(f.start.on ? [{ label: tr("cash.startOn"), value: dateCell(f.start.on) }] : []),
      ...(f.line.kind === "buffer"
        ? [
            {
              label: tr("cash.keep"),
              value: moneyCell({ amount_minor: f.line.amount_minor, currency: f.currency }),
            },
          ]
        : []),
    ],
    sections,
    foot: cash("planningNote"),
    filename: fileName("cash-flow", args.now),
  };
}
