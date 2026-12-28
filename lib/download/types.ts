// What a download is, whatever file it becomes (TASKS-TEDI 129).
//
// A route builds one DownloadDoc from what the owner has; lib/download/xlsx
// and lib/download/pdf turn that same doc into a file. Every cell says what
// it is: money is integer minor units with its currency (rule 1), and a gap
// is said in words, never a zero or an empty box (rule 5).

import type { AppLocale } from "@/lib/i18n/locales";

export type Cell =
  | { kind: "text"; text: string }
  | { kind: "money"; amount_minor: number; currency: string }
  | { kind: "number"; value: number; decimals?: number }
  /** 12.5 means 12.5 %. */
  | { kind: "percent"; value: number; decimals?: number }
  | { kind: "date"; iso: string }
  /** Unknown, skipped or not asked yet, said in words: never zero, never empty. */
  | { kind: "gap"; text: string };

export interface Column {
  key: string;
  label: string;
  align?: "left" | "right";
  /** Relative to the other columns. */
  width?: number;
}

export interface Section {
  title?: string;
  note?: string;
  columns: Column[];
  rows: Cell[][];
  total?: Cell[];
}

export interface DownloadDoc {
  title: string;
  business: string;
  period?: string;
  /** ISO date-time. */
  made_on: string;
  locale: AppLocale;
  facts?: { label: string; value: Cell }[];
  sections: Section[];
  foot?: string;
  /** Without extension. */
  filename: string;
}
