// What a download says, in the reader's language (TASKS-TEDI 129): each cell
// in words, the few words the file itself needs, and the checks both kinds
// of file share. Pure.
//
// The file's own words live here and not in messages/*.json because
// lib/download/xlsx builds its file in one go, without waiting for a
// catalogue; words.test.ts holds every language to every word.

import { intlNumber, partialDate, presentMoney } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";
import type { Cell, DownloadDoc, Section } from "./types";

interface FileWords {
  /** "Made on {day}". */
  made: (day: string) => string;
  /** "Page 1 of 3". */
  page: (n: number, of: number) => string;
  /** A table with no rows. */
  empty: string;
}

export const FILE_WORDS: Readonly<Record<AppLocale, FileWords>> = {
  en: {
    made: (d) => `Made on ${d}`,
    page: (n, of) => `Page ${n} of ${of}`,
    empty: "Nothing here yet",
  },
  "hu-HU": {
    made: (d) => `Készült: ${d}`,
    page: (n, of) => `${n}/${of}. oldal`,
    empty: "Itt még nincs semmi",
  },
  "de-DE": {
    made: (d) => `Erstellt am ${d}`,
    page: (n, of) => `Seite ${n} von ${of}`,
    empty: "Noch keine Einträge",
  },
  "es-ES": {
    made: (d) => `Creado el ${d}`,
    page: (n, of) => `Página ${n} de ${of}`,
    empty: "Aún no hay nada",
  },
  "fr-FR": {
    made: (d) => `Créé le ${d}`,
    page: (n, of) => `Page ${n} sur ${of}`,
    empty: "Rien pour le moment",
  },
  "ru-RU": {
    made: (d) => `Создано ${d}`,
    page: (n, of) => `Страница ${n} из ${of}`,
    empty: "Пока ничего нет",
  },
  "zh-Hans": {
    made: (d) => `制作日期：${d}`,
    page: (n, of) => `第 ${n} 页，共 ${of} 页`,
    empty: "暂无内容",
  },
};

export class DownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadError";
  }
}

/** The digits a number is written with after its mark: 12.5 → 1, 3 → 0. */
function writtenDecimals(value: number): number {
  const m = /^-?\d+(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!m) return 0;
  return Math.max(0, (m[1]?.length ?? 0) - Number(m[2] ?? "0"));
}

/** The decimals a figure is shown with: as asked, or as written, two at most. */
export function decimalsOf(cell: { value: number; decimals?: number }): number {
  const d = cell.decimals ?? Math.min(2, writtenDecimals(cell.value));
  if (!Number.isInteger(d) || d < 0 || d > 10) {
    throw new DownloadError(`decimals must be a whole number from 0 to 10, got ${d}`);
  }
  return d;
}

/** Any cell in words, as the reader's language writes it. */
export function cellWords(cell: Cell, locale: AppLocale): string {
  switch (cell.kind) {
    case "text":
    case "gap":
      return cell.text;
    case "money":
      return presentMoney(cell, locale);
    case "number":
      return intlNumber(cell.value, decimalsOf(cell), locale);
    case "percent": {
      const d = decimalsOf(cell);
      return new Intl.NumberFormat(intlTag(locale), {
        style: "percent",
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      }).format(cell.value / 100);
    }
    case "date":
      return partialDate(dayPart(cell.iso), locale, true);
  }
}

/** "2026-11-06T10:00:00Z" → "2026-11-06"; "2026-11" and "2026" stay as they are. */
export function dayPart(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}T/.test(iso) ? iso.slice(0, 10) : iso;
}

const FIGURES: ReadonlySet<Cell["kind"]> = new Set(["money", "number", "percent"]);

export function isFigure(cell: Cell): boolean {
  return FIGURES.has(cell.kind);
}

/** The column's side: as asked, else right when what it holds is figures. */
export function columnAlign(section: Section, i: number): "left" | "right" {
  const asked = section.columns[i]?.align;
  if (asked) return asked;
  const cells = section.rows.map((r) => r[i]).filter((c): c is Cell => c !== undefined);
  const said = cells.filter((c) => c.kind !== "gap");
  return said.length > 0 && said.every(isFigure) ? "right" : "left";
}

/** The line under the business's name: the period and the day the file was made. */
export function madeLine(doc: DownloadDoc): string {
  const made = FILE_WORDS[doc.locale].made(
    cellWords({ kind: "date", iso: doc.made_on }, doc.locale),
  );
  return doc.period ? `${doc.period} · ${made}` : made;
}

function checkCell(cell: Cell, where: string): void {
  if (cell.kind === "gap" && cell.text.trim() === "") {
    throw new DownloadError(`${where}: a gap must be said in words`);
  }
  if ((cell.kind === "number" || cell.kind === "percent") && !Number.isFinite(cell.value)) {
    throw new DownloadError(`${where}: ${cell.value} is not a figure`);
  }
  if (cell.kind === "money" && !Number.isSafeInteger(cell.amount_minor)) {
    throw new DownloadError(`${where}: money must be whole minor units`);
  }
}

/**
 * A row with a cell missing would leave an empty box nobody explained, so a
 * doc whose rows don't match its columns is refused, not quietly padded.
 */
export function checkDoc(doc: DownloadDoc): void {
  for (const f of doc.facts ?? []) checkCell(f.value, `fact "${f.label}"`);
  for (const [s, section] of doc.sections.entries()) {
    const where = `section ${s + 1}`;
    if (section.columns.length === 0) throw new DownloadError(`${where} has no columns`);
    const rows = section.total ? [...section.rows, section.total] : section.rows;
    for (const [r, row] of rows.entries()) {
      if (row.length !== section.columns.length) {
        throw new DownloadError(
          `${where}, row ${r + 1}: ${row.length} cells for ${section.columns.length} columns`,
        );
      }
      for (const cell of row) checkCell(cell, `${where}, row ${r + 1}`);
    }
  }
}
