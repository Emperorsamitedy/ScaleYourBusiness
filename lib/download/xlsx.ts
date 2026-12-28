// A download as an Excel file (TASKS-TEDI 129), written by hand: a zip of
// XML parts, no package. One sheet per section when there are several,
// otherwise one; more than FACTS_ABOVE facts get a first sheet of their own,
// so the frozen heading never fills a small screen.
//
// What a cell is stays what it is: money is a number written from the
// integer's own digits (lib/core/money toDecimalString, never a float) in
// its currency's format, a date is a real date, 12.5 % is 0.125 shown as a
// percent, and a gap is grey words. Text is an inline string, so a value
// starting with = + - @ is never a formula, and quotePrefix keeps it text
// when someone edits the cell.

import { currencyRow, displayDecimals } from "../core/currency-table";
import { money, toDecimalString } from "../core/money";
import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";
import { LOOK, markPng } from "./brand";
import type { Cell, DownloadDoc, Section } from "./types";
import {
  cellWords,
  checkDoc,
  columnAlign,
  dayPart,
  decimalsOf,
  FILE_WORDS,
  isFigure,
  madeLine,
} from "./words";
import type { ZipEntry } from "./zip";
import { zip } from "./zip";

/** More facts than this get their own first sheet. */
const FACTS_ABOVE = 6;
/** Excel's own limit on a cell's text. */
const MAX_TEXT = 32_767;
const WIDTH = { min: 11, max: 48, sheet: 72 } as const;
/** Wider than this many characters prints on its side. */
const PORTRAIT_CHARS = 100;

/* ── text ── */

/** Pure: text an XML part may hold: escaped, without the characters XML forbids. */
export function xmlText(s: string): string {
  let out = "";
  for (const ch of s.replace(/\r\n?/g, "\n")) {
    const cp = ch.codePointAt(0)!;
    const control = cp < 0x20 && cp !== 0x09 && cp !== 0x0a;
    if (control || (cp >= 0xd800 && cp <= 0xdfff) || cp === 0xfffe || cp === 0xffff) continue;
    out +=
      ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === '"' ? "&quot;" : ch;
  }
  return out;
}

/** Excel reads "_x0041_" in a string as "A": the underscore is written so it stays as typed. */
function cellText(s: string): string {
  const cut = s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s;
  return xmlText(cut.replace(/_(?=x[0-9a-fA-F]{4}_)/g, "_x005F_"));
}

/** Pure: a name Excel takes for a sheet: no []:*?/\, 31 characters at most, unlike every other. */
export function sheetName(wanted: string, taken: ReadonlySet<string>, fallback: string): string {
  const clean = (s: string) =>
    s
      .replace(/[[\]:*?/\\\p{Cc}]/gu, " ")
      .replace(/\s+/g, " ")
      .replace(/^[' ]+|[' ]+$/g, "");
  const fit = (s: string, max: number) => {
    let out = "";
    for (const ch of s) {
      if (out.length + ch.length > max) break;
      out += ch;
    }
    return out.replace(/[' ]+$/, "");
  };
  let base = fit(clean(wanted) || clean(fallback) || "ScaleX", 31);
  // Excel keeps this one name for itself.
  if (base.toLowerCase() === "history") base = `ScaleX ${base}`;
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    const end = ` (${n})`;
    name = `${fit(base, 31 - end.length)}${end}`;
  }
  return name;
}

/** Pure: 0 → A, 26 → AA. */
export function columnName(i: number): string {
  let out = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  }
  return out;
}

/** Roughly how many digits wide a line of text is: a Chinese character takes two. */
function lineWidth(s: string): number {
  let n = 0;
  for (const ch of s)
    n += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/.test(ch) ? 2 : 1;
  return n;
}

const textWidth = (s: string) => Math.max(...s.split("\n").map(lineWidth));

/** The lines `s` takes in a space `width` characters wide. */
const linesIn = (s: string, width: number) =>
  s.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(lineWidth(line) / width)), 0);

/* ── number formats ── */

const zeros = (decimals: number) => (decimals > 0 ? `.${"0".repeat(decimals)}` : "");

/**
 * Pure: a currency's own format: its symbol where the reader's language
 * puts it (or where the currency itself does: "4 990 Ft" whoever reads it),
 * and the decimals the currency table shows, none for HUF and JPY.
 */
export function moneyFormat(currency: string, locale: AppLocale): string {
  const row = currencyRow(currency);
  const number = `#,##0${zeros(displayDecimals(currency))}`;
  let symbol = row.symbol;
  let before = row.symbol_position === "before";
  let space = before ? "" : "\u00a0";
  if (row.presentation === "reader" && locale !== "en") {
    const parts = new Intl.NumberFormat(intlTag(locale), {
      style: "currency",
      currency,
    }).formatToParts(1);
    const at = parts.findIndex((p) => p.type === "currency");
    symbol = parts[at]?.value ?? symbol;
    before = at < parts.findIndex((p) => p.type === "integer");
    const beside = parts[before ? at + 1 : at - 1];
    space = beside?.type === "literal" ? "\u00a0" : "";
  }
  const sign = `[$${symbol}]`;
  const gap = space ? `"${space}"` : "";
  return before ? `${sign}${gap}${number}` : `${number}${gap}${sign}`;
}

/** Each language's own way to write a day in figures (English with its short month). */
const DATE_FORMAT: Readonly<Record<AppLocale, string>> = {
  en: "[$-809]d\\ mmm\\ yyyy",
  "hu-HU": "yyyy\\.\\ mm\\.\\ dd\\.",
  "de-DE": "dd\\.mm\\.yyyy",
  "es-ES": "dd\\/mm\\/yyyy",
  "fr-FR": "dd\\/mm\\/yyyy",
  "ru-RU": "dd\\.mm\\.yyyy",
  "zh-Hans": 'yyyy"年"m"月"d"日"',
};

/**
 * Pure: a day as Excel counts days, or null when it isn't one whole real
 * day (a month alone, words, or a day before Excel's calendar is right).
 */
export function dateSerial(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayPart(iso));
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (new Date(ms).toISOString().slice(0, 10) !== m[0]) return null; // 31 February
  const serial = Math.round(ms / 86_400_000) + 25_569;
  return serial >= 61 ? serial : null;
}

/** Pure: 12.5 → "0.125", by moving the mark, so 14.3 is 0.143 and not 0.14300000000000002. */
export function percentValue(value: number): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
  if (!m) return String(value / 100);
  const digits = `${(m[2] ?? "").padStart(3, "0")}`;
  const whole = digits.slice(0, -2);
  const fraction = `${digits.slice(-2)}${m[3] ?? ""}`.replace(/0+$/, "");
  const out = `${whole.replace(/^0+(?=\d)/, "")}${fraction ? `.${fraction}` : ""}`;
  return out === "0" ? "0" : `${m[1]}${out}`;
}

/* ── styles ── */

interface Style {
  size?: number;
  bold?: boolean;
  color?: string;
  fill?: string;
  /** Lines under and over the cell: a hair, or the ink's. */
  under?: "soft" | "ink";
  over?: "ink";
  format?: string;
  align?: "left" | "right" | undefined;
  valign?: "center" | "bottom";
  wrap?: boolean;
  indent?: number;
  /** Text that must never be read as a formula, even when edited. */
  quoted?: boolean;
}

/** Every look used, each written once; a cell names its number. */
class Styles {
  private readonly fonts = [this.font({})];
  private readonly fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
  ];
  private readonly borders = [this.border({})];
  private readonly formats: string[] = [];
  private readonly xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private readonly known = new Map<string, number>();

  private font(s: Style): string {
    return `<font>${s.bold ? "<b/>" : ""}<sz val="${s.size ?? 10}"/><color rgb="FF${
      s.color ?? LOOK.ink
    }"/><name val="Arial"/><family val="2"/></font>`;
  }

  private border(s: Style): string {
    const line = (side: string, kind: "soft" | "ink" | undefined) =>
      kind
        ? `<${side} style="thin"><color rgb="FF${kind === "ink" ? LOOK.ink : LOOK.ruleSoft}"/></${side}>`
        : `<${side}/>`;
    return `<border><left/><right/>${line("top", s.over)}${line("bottom", s.under)}<diagonal/></border>`;
  }

  private static index(list: string[], xml: string): number {
    const at = list.indexOf(xml);
    return at >= 0 ? at : list.push(xml) - 1;
  }

  of(s: Style): number {
    const key = JSON.stringify(s);
    const before = this.known.get(key);
    if (before !== undefined) return before;
    const font = Styles.index(this.fonts, this.font(s));
    const fill = s.fill
      ? Styles.index(
          this.fills,
          `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill}"/><bgColor indexed="64"/></patternFill></fill>`,
        )
      : 0;
    const border = Styles.index(this.borders, this.border(s));
    // A file's own formats are numbered from 164.
    const format = s.format ? 164 + Styles.index(this.formats, s.format) : 0;
    const align = [
      s.align ? `horizontal="${s.align}"` : "",
      `vertical="${s.valign ?? "top"}"`,
      s.wrap ? 'wrapText="1"' : "",
      s.indent ? `indent="${s.indent}"` : "",
    ]
      .filter(Boolean)
      .join(" ");
    const xf =
      `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"` +
      `${s.quoted ? ' quotePrefix="1"' : ""}${format ? ' applyNumberFormat="1"' : ""} applyFont="1"` +
      `${fill ? ' applyFill="1"' : ""}${border ? ' applyBorder="1"' : ""} applyAlignment="1">` +
      `<alignment ${align}/></xf>`;
    const at = this.xfs.push(xf) - 1;
    this.known.set(key, at);
    return at;
  }

  xml(): string {
    const list = (tag: string, items: readonly string[]) =>
      `<${tag} count="${items.length}">${items.join("")}</${tag}>`;
    const formats = this.formats.map(
      (f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xmlText(f)}"/>`,
    );
    return (
      `${XML}<styleSheet xmlns="${MAIN}">` +
      (formats.length > 0 ? list("numFmts", formats) : "") +
      list("fonts", this.fonts) +
      list("fills", this.fills) +
      list("borders", this.borders) +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      list("cellXfs", this.xfs) +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      "</styleSheet>"
    );
  }
}

/* ── the parts ── */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006";
const TYPE = "application/vnd.openxmlformats-officedocument";

interface Sheet {
  name: string;
  xml: string;
  /** The heading's row, repeated on each printed page; none without a table. */
  head: number | null;
  /** The table's cells, for the filter; none without rows. */
  filter: string | null;
}

function writeCell(ref: string, cell: Cell, base: Style, styles: Styles, locale: AppLocale) {
  const value = (v: string, format: string) =>
    `<c r="${ref}" s="${styles.of({ ...base, format })}"><v>${v}</v></c>`;
  switch (cell.kind) {
    case "money": {
      const exact = toDecimalString(money(cell.amount_minor, cell.currency));
      return value(
        exact.includes(".") ? exact.replace(/\.?0+$/, "") : exact,
        moneyFormat(cell.currency, locale),
      );
    }
    case "number":
      return value(String(cell.value === 0 ? 0 : cell.value), `#,##0${zeros(decimalsOf(cell))}`);
    case "percent":
      return value(percentValue(cell.value), `0${zeros(decimalsOf(cell))}%`);
    case "date": {
      const serial = dateSerial(cell.iso);
      if (serial !== null) return value(String(serial), DATE_FORMAT[locale]);
      return writeText(ref, cellWords(cell, locale), { ...base, wrap: true }, styles);
    }
    case "gap":
      return writeText(ref, cell.text, { ...base, color: LOOK.gap, wrap: true }, styles);
    case "text":
      return writeText(ref, cell.text, { ...base, wrap: true }, styles);
  }
}

function writeText(ref: string, text: string, style: Style, styles: Styles): string {
  const s = styles.of(/^[=+\-@\t\r]/.test(text) ? { ...style, quoted: true } : style);
  if (text === "") return `<c r="${ref}" s="${s}"/>`;
  return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${cellText(text)}</t></is></c>`;
}

/** The columns' widths, from what they hold, in characters. */
function fitWidths(
  section: Section | null,
  facts: readonly { label: string; value: Cell }[],
  locale: AppLocale,
): number[] {
  const widths: number[] = (section?.columns ?? []).map((c, i) => {
    // The heading is bold and carries the filter's arrow.
    let widest = Math.max(...c.label.split(/\s+/).map(lineWidth)) * 1.15 + 5;
    widest = Math.max(widest, Math.min(30, lineWidth(c.label) * 1.15 + 5));
    for (const row of section?.total ? [...section.rows, section.total] : (section?.rows ?? [])) {
      const cell = row[i];
      if (cell) widest = Math.max(widest, textWidth(cellWords(cell, locale)) * 1.1 + 3.5);
    }
    return widest;
  });
  if (facts.length > 0) {
    while (widths.length < 2) widths.push(0);
    for (const f of facts) {
      widths[0] = Math.max(widths[0] ?? 0, lineWidth(f.label) + 2);
      const w = textWidth(cellWords(f.value, locale)) * 1.1 + 2;
      if (isFigure(f.value) || f.value.kind === "date") widths[1] = Math.max(widths[1] ?? 0, w);
    }
  }
  const fitted = widths.map((w) => Math.min(WIDTH.max, Math.max(WIDTH.min, Math.ceil(w))));
  // A small table is spread out, so the title above it has room.
  const all = fitted.reduce((a, b) => a + b, 0);
  return all >= WIDTH.sheet ? fitted : fitted.map((w) => Math.round((w * WIDTH.sheet) / all));
}

function buildSheet(
  doc: DownloadDoc,
  name: string,
  section: Section | null,
  facts: readonly { label: string; value: Cell }[],
  styles: Styles,
): Sheet {
  const { locale } = doc;
  const widths = fitWidths(section, facts, locale);
  const cols = widths.length;
  const wide = widths.reduce((a, b) => a + b, 0);
  const rows: string[] = [];
  const merges: string[] = [];
  let at = 0;

  const row = (cells: string, height?: number) => {
    rows.push(`<row r="${at}"${height ? ` ht="${height}" customHeight="1"` : ""}>${cells}</row>`);
  };
  /** Words across the whole table, from column `from`, as tall as they need. */
  const across = (cell: Cell, style: Style, from = 0, before = ""): void => {
    const last = cols - 1;
    const size = style.size ?? 10;
    const width = widths.slice(from).reduce((a, b) => a + b, 0) * (10 / size) * 0.95;
    const lines = linesIn(cellWords(cell, locale), width);
    let cells = before + writeCell(`${columnName(from)}${at}`, cell, style, styles, locale);
    if (last > from) {
      const rest = styles.of(style);
      for (let c = from + 1; c <= last; c++) cells += `<c r="${columnName(c)}${at}" s="${rest}"/>`;
      merges.push(`${columnName(from)}${at}:${columnName(last)}${at}`);
    }
    // Excel's own limit on a row's height is 409 points.
    row(cells, Math.min(409, Math.ceil(lines * size * 1.3 + 4)));
  };
  const space = (height: number) => {
    at++;
    row("", height);
  };
  const words = (text: string): Cell => ({ kind: "text", text });

  // The band: the mark's picture sits before the name (indented to leave it room).
  at++;
  const band = styles.of({ fill: LOOK.dark });
  row(
    writeText(
      "A1",
      "ScaleX",
      {
        size: 14,
        bold: true,
        color: LOOK.greenOnDark,
        fill: LOOK.dark,
        align: "left",
        valign: "center",
        indent: 4,
      },
      styles,
    ) +
      widths
        .slice(1)
        .map((_, i) => `<c r="${columnName(i + 1)}1" s="${band}"/>`)
        .join(""),
    BAND_POINTS,
  );
  space(8);
  at++;
  across(words(doc.title), { size: 16, bold: true });
  at++;
  across(words(doc.business), { size: 11, bold: true });
  at++;
  across(words(madeLine(doc)), { color: LOOK.ink2 });

  if (facts.length > 0) {
    space(8);
    for (const f of facts) {
      at++;
      const label = writeText(
        `A${at}`,
        f.label,
        { color: LOOK.ink2, under: "soft", wrap: true },
        styles,
      );
      across(f.value, { bold: true, align: "left", under: "soft" }, 1, label);
    }
  }

  let head: number | null = null;
  let filter: string | null = null;
  if (section) {
    space(8);
    if (section.title && section.title !== doc.title) {
      at++;
      across(words(section.title), { size: 12, bold: true });
    }
    if (section.note) {
      at++;
      across(words(section.note), { color: LOOK.ink2 });
    }
    const sides = section.columns.map((_, i) => columnAlign(section, i));
    // Figures and their heading keep clear of the filter's arrow and the next column.
    const inset = (i: number): Style => (sides[i] === "right" ? { indent: 2 } : {});
    at++;
    head = at;
    const lines = Math.max(
      ...section.columns.map((c, i) => linesIn(c.label, Math.max(4, (widths[i]! - 4) / 1.15))),
    );
    row(
      section.columns
        .map((c, i) =>
          writeText(
            `${columnName(i)}${at}`,
            c.label,
            {
              bold: true,
              fill: LOOK.inset,
              under: "ink",
              align: sides[i],
              valign: "bottom",
              wrap: true,
              ...inset(i),
            },
            styles,
          ),
        )
        .join(""),
      Math.min(409, lines * 13 + 7),
    );
    if (section.rows.length === 0) {
      at++;
      across({ kind: "gap", text: FILE_WORDS[locale].empty }, { under: "soft" });
    }
    const line = (cells: readonly Cell[], style: Style) => {
      at++;
      const tall = Math.max(
        ...cells.map((cell, i) =>
          isFigure(cell) ? 1 : linesIn(cellWords(cell, locale), widths[i]! * 0.88),
        ),
      );
      row(
        cells
          .map((cell, i) =>
            writeCell(
              `${columnName(i)}${at}`,
              cell,
              {
                ...style,
                align: sides[i],
                ...(tall === 1 ? { valign: "center" as const } : {}),
                ...inset(i),
              },
              styles,
              locale,
            ),
          )
          .join(""),
        Math.min(409, tall * 13 + 5),
      );
    };
    for (const cells of section.rows) line(cells, { under: "soft" });
    if (section.rows.length > 0) filter = `A${head}:${columnName(section.columns.length - 1)}${at}`;
    if (section.total) line(section.total, { bold: true, over: "ink", under: "ink" });
  }
  if (doc.foot) {
    space(8);
    at++;
    across(words(doc.foot), { size: 9, color: LOOK.ink2 });
  }

  const pane =
    head === null
      ? ""
      : `<pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/>` +
        `<selection pane="bottomLeft" activeCell="A${head + 1}" sqref="A${head + 1}"/>`;
  // "&" starts a code in a printed foot; doubled, it is itself.
  const foot = [...doc.business].slice(0, 80).join("").replace(/&/g, "&&");
  const xml =
    `${XML}<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE_REL}">` +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    `<dimension ref="A1:${columnName(cols - 1)}${at}"/>` +
    `<sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    `<cols>${widths
      .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
      .join("")}</cols>` +
    `<sheetData>${rows.join("")}</sheetData>` +
    (filter ? `<autoFilter ref="${filter}"/>` : "") +
    (merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges
          .map((m) => `<mergeCell ref="${m}"/>`)
          .join("")}</mergeCells>`
      : "") +
    '<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.7" header="0.3" footer="0.35"/>' +
    `<pageSetup paperSize="9" orientation="${wide > PORTRAIT_CHARS ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/>` +
    `<headerFooter><oddFooter>${xmlText(`&L${foot}&RScaleX · &P / &N`)}</oddFooter></headerFooter>` +
    '<drawing r:id="rId1"/></worksheet>';
  return { name, xml, head, filter };
}

/* The band is 30 points tall; the mark, 18 points square, sits in its middle. */
const BAND_POINTS = 30;
const EMU = 12_700;
const MARK_POINTS = 18;

function drawingXml(): string {
  const offset = ((BAND_POINTS - MARK_POINTS) / 2) * EMU;
  const side = MARK_POINTS * EMU;
  return (
    `${XML}<xdr:wsDr xmlns:xdr="${DRAWING}/spreadsheetDrawing" xmlns:a="${DRAWING}/main">` +
    `<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${offset}</xdr:colOff>` +
    `<xdr:row>0</xdr:row><xdr:rowOff>${offset}</xdr:rowOff></xdr:from><xdr:ext cx="${side}" cy="${side}"/>` +
    '<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="ScaleX" descr="ScaleX"/>' +
    '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>' +
    `<xdr:blipFill><a:blip xmlns:r="${OFFICE_REL}" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    `<xdr:spPr><a:xfrm><a:off x="${offset}" y="${offset}"/><a:ext cx="${side}" cy="${side}"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>'
  );
}

const relationships = (items: readonly [id: string, type: string, target: string][]) =>
  `${XML}<Relationships xmlns="${PACKAGE}/relationships">${items
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`)
    .join("")}</Relationships>`;

/** Pure: the doc as an .xlsx. The same doc gives the same bytes. */
export function toXlsx(doc: DownloadDoc): Uint8Array {
  checkDoc(doc);
  const styles = new Styles();
  const taken = new Set<string>();
  const sheets: Sheet[] = [];
  const add = (
    wanted: string,
    section: Section | null,
    facts: readonly { label: string; value: Cell }[],
  ) => {
    const name = sheetName(wanted, taken, doc.title);
    taken.add(name.toLowerCase());
    sheets.push(buildSheet(doc, name, section, facts, styles));
  };
  const facts = doc.facts ?? [];
  const apart = doc.sections.length === 0 || facts.length > FACTS_ABOVE;
  if (apart) add(doc.title, null, facts);
  for (const [i, s] of doc.sections.entries()) {
    add(s.title ?? doc.title, s, !apart && i === 0 ? facts : []);
  }

  const quoted = (name: string) => `'${name.replace(/'/g, "''")}'`;
  const absolute = (range: string) => range.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2");
  const names = sheets.flatMap((s, i) => [
    ...(s.filter
      ? [
          `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xmlText(
            `${quoted(s.name)}!${absolute(s.filter)}`,
          )}</definedName>`,
        ]
      : []),
    ...(s.head !== null
      ? [
          `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${xmlText(
            `${quoted(s.name)}!$${s.head}:$${s.head}`,
          )}</definedName>`,
        ]
      : []),
  ]);
  const made = new Date(doc.made_on);
  const when = Number.isNaN(made.getTime()) ? null : made;
  const stamp = when ? `${when.toISOString().slice(0, 19)}Z` : null;

  const part = (name: string, xml: string): ZipEntry => ({ name, data: Buffer.from(xml, "utf8") });
  const entries: ZipEntry[] = [
    part(
      "[Content_Types].xml",
      `${XML}<Types xmlns="${PACKAGE}/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${TYPE}.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="${TYPE}.spreadsheetml.styles+xml"/>` +
        sheets
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${TYPE}.spreadsheetml.worksheet+xml"/>` +
              `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="${TYPE}.drawing+xml"/>`,
          )
          .join("") +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        `<Override PartName="/docProps/app.xml" ContentType="${TYPE}.extended-properties+xml"/></Types>`,
    ),
    part(
      "_rels/.rels",
      relationships([
        ["rId1", `${OFFICE_REL}/officeDocument`, "xl/workbook.xml"],
        ["rId2", `${PACKAGE}/relationships/metadata/core-properties`, "docProps/core.xml"],
        ["rId3", `${OFFICE_REL}/extended-properties`, "docProps/app.xml"],
      ]),
    ),
    part(
      "docProps/core.xml",
      `${XML}<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"` +
        ' xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        `<dc:title>${xmlText(doc.title)}</dc:title><dc:creator>ScaleX</dc:creator>` +
        (stamp
          ? `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created>` +
            `<dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>`
          : "") +
        "</cp:coreProperties>",
    ),
    part(
      "docProps/app.xml",
      `${XML}<Properties xmlns="${OFFICE_REL.replace("relationships", "extended-properties")}"><Application>ScaleX</Application></Properties>`,
    ),
    part(
      "xl/workbook.xml",
      `${XML}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE_REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>` +
        sheets
          .map((s, i) => `<sheet name="${xmlText(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
          .join("") +
        `</sheets>${names.length > 0 ? `<definedNames>${names.join("")}</definedNames>` : ""}</workbook>`,
    ),
    part(
      "xl/_rels/workbook.xml.rels",
      relationships([
        ...sheets.map((_, i): [string, string, string] => [
          `rId${i + 1}`,
          `${OFFICE_REL}/worksheet`,
          `worksheets/sheet${i + 1}.xml`,
        ]),
        [`rId${sheets.length + 1}`, `${OFFICE_REL}/styles`, "styles.xml"],
      ]),
    ),
    part("xl/styles.xml", styles.xml()),
    ...sheets.flatMap((s, i) => [
      part(`xl/worksheets/sheet${i + 1}.xml`, s.xml),
      part(
        `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
        relationships([["rId1", `${OFFICE_REL}/drawing`, `../drawings/drawing${i + 1}.xml`]]),
      ),
      part(`xl/drawings/drawing${i + 1}.xml`, drawingXml()),
      part(
        `xl/drawings/_rels/drawing${i + 1}.xml.rels`,
        relationships([["rId1", `${OFFICE_REL}/image`, "../media/mark.png"]]),
      ),
    ]),
    { name: "xl/media/mark.png", data: markPng() },
  ];
  return zip(entries, when ?? new Date(0));
}
