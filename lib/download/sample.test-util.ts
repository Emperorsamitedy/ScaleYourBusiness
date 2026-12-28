// Tests only: a download to try, and short ways to write its cells.

import type { Cell, DownloadDoc } from "./types";

export const text = (t: string): Cell => ({ kind: "text", text: t });
export const cash = (amount_minor: number, currency: string): Cell => ({
  kind: "money",
  amount_minor,
  currency,
});
export const number = (value: number, decimals?: number): Cell => ({
  kind: "number",
  value,
  ...(decimals === undefined ? {} : { decimals }),
});
export const percent = (value: number): Cell => ({ kind: "percent", value });
export const date = (iso: string): Cell => ({ kind: "date", iso });
export const gap = (t: string): Cell => ({ kind: "gap", text: t });

export function sample(over: Partial<DownloadDoc> = {}): DownloadDoc {
  return {
    title: "Money in and out",
    business: "Kovács Pékség Kft.",
    period: "November 2026",
    made_on: "2026-12-28T09:30:00Z",
    locale: "en",
    filename: "money",
    sections: [
      {
        columns: [
          { key: "day", label: "Day" },
          { key: "what", label: "What for" },
          { key: "amount", label: "Amount" },
        ],
        rows: [
          [date("2026-11-03"), text("Counter sales"), cash(1_234_500, "HUF")],
          [date("2026-11-04"), text("Wedding cake"), gap("You skipped this")],
        ],
        total: [text("Total"), text(""), cash(1_234_500, "HUF")],
      },
    ],
    ...over,
  };
}
