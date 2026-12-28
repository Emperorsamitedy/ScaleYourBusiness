// A purchase order as an Excel file (TASKS-TEDI 129), beside its PDF
// (./pdf.ts), which is the document the supplier gets and stays as it is.
// The same order in the business's language: a line's price only where one
// was stated or measured (./priced), the rest for the supplier to confirm.

import { dateCell, gapCell, moneyCell, moneyOr, numberCell, textCell } from "../download/cells";
import type { Cell, DownloadDoc } from "../download/types";
import type { Words as RecipientWords } from "../i18n/recipient";
import type { Tr } from "../i18n/tr";
import type { PoDocStatus, PurchaseOrder } from "./po";
import { poTotals, pricedLine, statusWords } from "./po";

export function orderDoc(args: {
  po: PurchaseOrder;
  status: PoDocStatus;
  /** The order's own words ("emails.purchaseOrder"), in the business's language. */
  words: RecipientWords;
  /** The "exports" catalogue in the same language. */
  tr: Tr;
  now: Date;
}): DownloadDoc {
  const { po, words, tr } = args;
  const { t, locale } = words;
  const toConfirm = t("doc.toConfirm");
  const { totals, unpriced } = poTotals(po.lines);
  // One total under the column only when it is all of the order in one currency.
  const all = totals.length === 1 && unpriced === 0 ? (totals[0] ?? null) : null;
  const facts: { label: string; value: Cell }[] = [
    { label: t("doc.to"), value: textCell(po.supplier.name) },
    { label: tr("order.email"), value: textCell(po.supplier.email) },
    { label: tr("order.deliverTo"), value: textCell(po.delivery_address) },
    { label: tr("order.prepared"), value: dateCell(po.prepared_on) },
    { label: tr("order.status"), value: textCell(statusWords(args.status, words)) },
    ...(po.note ? [{ label: tr("order.note"), value: textCell(po.note) }] : []),
    ...(all
      ? []
      : [
          ...totals.map((m) => ({ label: tr("order.total"), value: moneyCell(m) })),
          ...(unpriced > 0
            ? [
                {
                  label: tr("order.unpriced"),
                  value: gapCell(tr("order.lines", { count: unpriced })),
                },
              ]
            : []),
        ]),
  ];
  return {
    title: t("doc.title", { number: po.number }),
    business: po.business,
    made_on: args.now.toISOString(),
    locale,
    facts,
    sections: [
      {
        columns: [
          { key: "item", label: t("doc.item"), width: 3 },
          { key: "quantity", label: t("doc.quantity"), align: "right", width: 1 },
          { key: "unit", label: t("doc.unit"), align: "right", width: 1.4 },
          { key: "total", label: t("doc.lineTotal"), align: "right", width: 1.4 },
        ],
        rows: po.lines.map((l) => {
          const p = pricedLine(l);
          return [
            textCell(l.name),
            numberCell(l.quantity),
            moneyOr(p?.unit ?? null, toConfirm),
            moneyOr(p?.total ?? null, toConfirm),
          ];
        }),
        ...(all
          ? { total: [textCell(tr("order.total")), textCell(""), textCell(""), moneyCell(all)] }
          : {}),
      },
    ],
    foot: t("doc.foot"),
    filename: po.number.replace(/[^A-Za-z0-9-]/g, "") || "purchase-order",
  };
}
