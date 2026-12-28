// A download as a PDF (TASKS-TEDI 129): what an owner hands to an
// accountant or a bank. A4, ScaleX's mark on the desk's dark at the top, the
// title, the business and the period, the facts, then ruled tables: figures
// to the right, the heading repeated on every page, long text wrapped, no
// row cut in two (unless one row alone is taller than a page), "Page 1 of 3"
// at the foot. A table too wide for the page turns the pages on their side.
//
// The font is the purchase order's (DejaVu Sans, cut down: Latin with
// Hungarian's ő ű, Greek, Cyrillic; its digits are all one width).
//
// Chinese. No Chinese font is in the repo, and one would be megabytes in
// every function. So Chinese characters name one of the fonts the PDF
// standard sets aside for them (STSong-Light with UniGB-UCS2-H), which the
// reader's own computer supplies: the file carries the characters, not
// their shapes. What neither font writes (an emoji, Korean) prints as "?".
//
// Deterministic: the same doc gives the same bytes; nothing reads the clock.

import fontkit from "@pdf-lib/fontkit";
import {
  beginText,
  endText,
  PDFDocument,
  type PDFFont,
  PDFHexString,
  type PDFName,
  type PDFPage,
  PDFString,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingRgbColor,
  setFontAndSize,
  setLineWidth,
  setStrokingRgbColor,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
  LineCapStyle,
} from "pdf-lib";
import { MARK } from "../../components/brand/Mark";
import {
  DEJAVU_SANS_BOLD_BASE64,
  DEJAVU_SANS_REGULAR_BASE64,
} from "../purchasing/fonts/dejavu-sans";
import { HEAD, HEAD_STROKE, LOOK } from "./brand";
import type { Cell, DownloadDoc, Section } from "./types";
import { cellWords, checkDoc, columnAlign, FILE_WORDS, isFigure, madeLine } from "./words";

const A4 = { short: 595.28, long: 841.89 } as const;
const MARGIN = 42;
const BAND = 46;
const FOOT = 46;
/** Between the text and its column's edge. */
const PAD = 5;
const LEAD = 1.38;
/** The last rows of a longer table that never part. */
const TOGETHER = 3;
const ROW = { size: 8.5, small: 7, above: 4.5, below: 4.5 } as const;

type Rgb = readonly [number, number, number];
const rgbOf = (hex: string): Rgb => [
  parseInt(hex.slice(0, 2), 16) / 255,
  parseInt(hex.slice(2, 4), 16) / 255,
  parseInt(hex.slice(4, 6), 16) / 255,
];
const INK = rgbOf(LOOK.ink);
const INK2 = rgbOf(LOOK.ink2);
const GAP = rgbOf(LOOK.gap);
const RULE_SOFT = rgbOf(LOOK.ruleSoft);
const paint = (c: Rgb) => rgb(c[0], c[1], c[2]);

/* ── letters ── */

let chinese: ReadonlySet<string> | null = null;
/** Pure: whether a character is in GBK, China's own set, which the standard Chinese font writes. */
export function isChinese(ch: string): boolean {
  if (!chinese) {
    const all: number[] = [];
    for (let lead = 0x81; lead <= 0xfe; lead++) {
      for (let next = 0x40; next <= 0xfe; next++) if (next !== 0x7f) all.push(lead, next);
    }
    const read = new TextDecoder("gbk").decode(Uint8Array.from(all));
    // The private-use area and the "can't read" mark aren't characters.
    chinese = new Set([...read].filter((c) => c > "\u007f" && !/[\ue000-\uf8ff\ufffd]/.test(c)));
  }
  return ch.length === 1 && chinese.has(ch);
}

/** Joiners, direction marks and variation marks: no shape of their own. */
const isShapeless = (cp: number) =>
  (cp >= 0x200b && cp <= 0x200f) ||
  (cp >= 0x202a && cp <= 0x202e) ||
  (cp >= 0x2060 && cp <= 0x2069) ||
  (cp >= 0xfe00 && cp <= 0xfe0f) ||
  cp === 0xfeff;

/** Pure: may a line break before this character, beside a space? Chinese has no spaces to break at. */
const breaksAlone = (ch: string) => /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch);
/** Marks that never begin a line. */
const CLOSES = /[，。、；：？！）》」』】〉”’,.;:?!)\]}%]/;

/**
 * Pure: text broken into lines no wider than `width`: at spaces, between
 * Chinese characters (never before a closing mark), and inside a word only
 * when the word alone is too long for a line.
 */
export function wrap(text: string, width: number, measure: (ch: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line: string[] = [];
    let used = 0;
    /** Where the line may be cut: characters kept before it. */
    let cut = 0;
    for (const ch of para) {
      const w = measure(ch);
      const last = line[line.length - 1];
      const open =
        last !== undefined &&
        !CLOSES.test(ch) &&
        (last === " " || breaksAlone(ch) || breaksAlone(last));
      if (open) cut = line.length;
      if (used + w > width && line.length > 0 && ch !== " ") {
        const at = cut > 0 ? cut : line.length;
        out.push(line.slice(0, at).join("").trimEnd());
        line = line.slice(at);
        used = line.reduce((n, c) => n + measure(c), 0);
        cut = 0;
      }
      if (ch === " " && line.length === 0 && out.length > 0) continue;
      line.push(ch);
      used += w;
    }
    out.push(line.join("").trimEnd());
  }
  while (out.length > 1 && out[out.length - 1] === "") out.pop();
  return out;
}

/* fontkit's own type file doesn't match pdf-lib's Fontkit interface exactly. */
type Fontkit = Parameters<PDFDocument["registerFontkit"]>[0];

interface Face {
  font: PDFFont;
  widths: Map<string, number>;
  bold: boolean;
}

/** The letters of one document: what each measures, and how a line of them is drawn. */
class Letters {
  /** Each page's own names for the fonts it uses. */
  private readonly names = new Map<PDFPage, Map<string, PDFName>>();
  private chineseFont: ReturnType<PDFDocument["context"]["register"]> | null = null;

  private constructor(
    private readonly doc: PDFDocument,
    readonly regular: Face,
    readonly bold: Face,
    private readonly has: ReadonlySet<number>,
  ) {}

  static async in(doc: PDFDocument): Promise<Letters> {
    doc.registerFontkit(fontkit as unknown as Fontkit);
    const embed = (base64: string, customName: string) =>
      doc.embedFont(Uint8Array.from(Buffer.from(base64, "base64")), { subset: true, customName });
    const regular = await embed(DEJAVU_SANS_REGULAR_BASE64, "ScaleX-DejaVuSans");
    const bold = await embed(DEJAVU_SANS_BOLD_BASE64, "ScaleX-DejaVuSans-Bold");
    return new Letters(
      doc,
      { font: regular, widths: new Map(), bold: false },
      { font: bold, widths: new Map(), bold: true },
      new Set(regular.getCharacterSet()),
    );
  }

  /** Text as it will print: accents joined to their letters, control characters dropped, the unwritable as "?". */
  clean(text: string): string {
    let out = "";
    for (const ch of text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ")) {
      const cp = ch.codePointAt(0)!;
      if (ch === "\n") out += ch;
      else if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) continue;
      else if (isShapeless(cp)) continue;
      else out += this.has.has(cp) || isChinese(ch) ? ch : "?";
    }
    return out;
  }

  private isOurs(ch: string): boolean {
    return this.has.has(ch.codePointAt(0)!);
  }

  /** A character's width at size 1. A Chinese one is as wide as it is tall. */
  private unit(ch: string, face: Face): number {
    let w = face.widths.get(ch);
    if (w === undefined) {
      w = this.isOurs(ch) ? face.font.widthOfTextAtSize(ch, 1000) / 1000 : 1;
      face.widths.set(ch, w);
    }
    return w;
  }

  width(text: string, size: number, face: Face): number {
    let n = 0;
    for (const ch of text) n += this.unit(ch, face);
    return n * size;
  }

  lines(text: string, width: number, size: number, face: Face): string[] {
    return wrap(this.clean(text), width / size, (ch) => this.unit(ch, face));
  }

  private nameOn(page: PDFPage, key: "regular" | "bold" | "chinese"): PDFName {
    let known = this.names.get(page);
    if (!known) this.names.set(page, (known = new Map()));
    let name = known.get(key);
    if (!name) {
      const ref =
        key === "chinese" ? (this.chineseFont ??= standardChinese(this.doc)) : this[key].font.ref;
      name = page.node.newFontDictionary(key === "chinese" ? "Song" : key, ref);
      known.set(key, name);
    }
    return name;
  }

  /** One line, already cleaned, its baseline at y. */
  draw(page: PDFPage, line: string, x: number, y: number, size: number, face: Face, color: Rgb) {
    if (line === "") return;
    const runs: { ours: boolean; text: string }[] = [];
    for (const ch of line) {
      const ours = this.isOurs(ch);
      const run = runs[runs.length - 1];
      if (run && run.ours === ours) run.text += ch;
      else runs.push({ ours, text: ch });
    }
    page.pushOperators(pushGraphicsState(), beginText(), setFillingRgbColor(...color));
    let at = x;
    for (const run of runs) {
      const name = this.nameOn(page, run.ours ? (face.bold ? "bold" : "regular") : "chinese");
      // The standard Chinese font has one weight: bold is that weight, outlined.
      const thick = face.bold && !run.ours;
      if (thick) page.pushOperators(setStrokingRgbColor(...color), setLineWidth(size * 0.028));
      page.pushOperators(
        setTextRenderingMode(thick ? TextRenderingMode.FillAndOutline : TextRenderingMode.Fill),
        setFontAndSize(name, size),
        setTextMatrix(1, 0, 0, 1, at, y),
        showText(run.ours ? face.font.encodeText(run.text) : PDFHexString.of(ucs2(run.text))),
      );
      at += this.width(run.text, size, face);
    }
    page.pushOperators(endText(), popGraphicsState());
  }
}

const ucs2 = (s: string) =>
  [...s].map((ch) => ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")).join("");

/** The standard Chinese font, named and not carried (PDF 32000-1, 9.7.5.2), with a map back to text. */
function standardChinese(doc: PDFDocument) {
  const { context } = doc;
  const blocks: string[] = [];
  for (let from = 0; from < 256; from += 64) {
    const rows = Array.from({ length: 64 }, (_, i) => {
      const hi = (from + i).toString(16).toUpperCase().padStart(2, "0");
      return `<${hi}00> <${hi}FF> <${hi}00>`;
    });
    blocks.push(`64 beginbfrange\n${rows.join("\n")}\nendbfrange`);
  }
  const toUnicode = context.register(
    context.flateStream(
      "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
        "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
        "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n" +
        "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n" +
        `${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
    ),
  );
  const descriptor = context.register(
    context.obj({
      Type: "FontDescriptor",
      FontName: "STSong-Light",
      Flags: 6,
      FontBBox: [-25, -254, 1000, 880],
      ItalicAngle: 0,
      Ascent: 880,
      Descent: -120,
      CapHeight: 880,
      StemV: 93,
    }),
  );
  const letters = context.register(
    context.obj({
      Type: "Font",
      Subtype: "CIDFontType0",
      BaseFont: "STSong-Light",
      CIDSystemInfo: {
        Registry: PDFString.of("Adobe"),
        Ordering: PDFString.of("GB1"),
        Supplement: 4,
      },
      DW: 1000,
      FontDescriptor: descriptor,
    }),
  );
  return context.register(
    context.obj({
      Type: "Font",
      Subtype: "Type0",
      BaseFont: "STSong-Light-UniGB-UCS2-H",
      Encoding: "UniGB-UCS2-H",
      DescendantFonts: [letters],
      ToUnicode: toUnicode,
    }),
  );
}

/* ── the table's columns ── */

/**
 * Pure: the width of each column. Shares follow what was asked for, or what
 * the columns hold; none goes under what its figures and longest words need.
 * Null when even that is wider than the page.
 */
export function shareWidth(
  room: number,
  columns: readonly { need: number; want: number }[],
): number[] | null {
  if (columns.reduce((n, c) => n + c.need, 0) > room) return null;
  const held = new Set<number>();
  for (;;) {
    const free = columns.map((_, i) => i).filter((i) => !held.has(i));
    const left = room - [...held].reduce((n, i) => n + columns[i]!.need, 0);
    const wants = free.reduce((n, i) => n + columns[i]!.want, 0);
    const width = (i: number) =>
      held.has(i) ? columns[i]!.need : (left * columns[i]!.want) / (wants || 1);
    const short = free.filter((i) => width(i) < columns[i]!.need);
    if (short.length === 0) return columns.map((_, i) => width(i));
    for (const i of short) held.add(i);
  }
}

interface Table {
  section: Section;
  widths: number[];
  sides: ("left" | "right")[];
  size: number;
  /** What the columns would take on one line each, over the room there is. */
  crowding: number;
}

/** The columns at the largest size that fits; at the smallest, a column may cut into its words. */
function layTable(section: Section, doc: DownloadDoc, room: number, l: Letters): Table | null {
  const sides = section.columns.map((_, i) => columnAlign(section, i));
  const rows = section.total ? [...section.rows, section.total] : section.rows;
  const asked = section.columns.map((c) => c.width).filter((w): w is number => w !== undefined);
  const usual = asked.length > 0 ? asked.reduce((a, b) => a + b, 0) / asked.length : 0;
  const unit = section.columns.map((c, i) => {
    let need = Math.max(...c.label.split(/\s+/).map((w) => l.width(l.clean(w), 1, l.bold)));
    let want = l.width(l.clean(c.label), 1, l.bold);
    let words = false;
    for (const row of rows) {
      const cell = row[i]!;
      const text = l.clean(cellWords(cell, doc.locale));
      const face = row === section.total ? l.bold : l.regular;
      const whole = Math.max(...text.split("\n").map((s) => l.width(s, 1, face)));
      want = Math.max(want, Math.min(whole, 32));
      // A figure or a day is never broken over two lines; a word only past 14 letters' height.
      const together = isFigure(cell) || cell.kind === "date";
      const longest = together
        ? whole
        : Math.min(14, Math.max(...text.split(/\s+/).map((w) => l.width(w, 1, face))));
      need = Math.max(need, longest);
      if (cell.kind === "text" && row !== section.total) words = true;
    }
    return { need, want: Math.max(want, need), words };
  });
  const flexible = unit.some((u) => u.words);
  for (const size of [ROW.size, 7.75, ROW.small]) {
    const points = unit.map((u) => ({
      need: u.need * size + 2 * PAD + 0.5,
      want: u.want * size + 2 * PAD + 0.5,
    }));
    const crowding = points.reduce((n, c) => n + c.want, 0) / room;
    let widths: number[] | null = null;
    if (asked.length > 0) {
      const shares = points.map((c, i) => ({ ...c, want: section.columns[i]!.width ?? usual }));
      widths = shareWidth(room, shares);
    } else if (flexible) {
      // Figures and days take what they need; words share the rest.
      const fixed = points.reduce((n, c, i) => n + (unit[i]!.words ? 0 : c.want), 0);
      const shared = shareWidth(
        room - fixed,
        points.filter((_, i) => unit[i]!.words),
      );
      if (shared) {
        let k = 0;
        widths = points.map((c, i) => (unit[i]!.words ? shared[k++]! : c.want));
      }
    }
    widths ??= shareWidth(room, points);
    if (widths) return { section, widths, sides, size, crowding };
  }
  return null;
}

/** Nothing fits: every column gives way in step, and words are cut where they must be. */
function squeeze(section: Section, doc: DownloadDoc, room: number, l: Letters): Table {
  const wide = layTable(section, doc, 1e6, l)!;
  const all = section.columns.map((_, i) => Math.max(24, wide.sides[i] === "right" ? 60 : 40));
  const sum = all.reduce((a, b) => a + b, 0);
  return { ...wide, size: 6, widths: all.map((w) => (w * room) / sum) };
}

/* ── the document ── */

export async function toPdf(doc: DownloadDoc): Promise<Uint8Array> {
  checkDoc(doc);
  const words = FILE_WORDS[doc.locale];
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const l = await Letters.in(pdf);

  const made = new Date(doc.made_on);
  const when = Number.isNaN(made.getTime()) ? new Date(0) : made;
  pdf.setTitle(doc.title, { showInWindowTitleBar: true });
  pdf.setAuthor(doc.business);
  pdf.setCreator("ScaleX");
  pdf.setProducer("ScaleX");
  pdf.setCreationDate(when);
  pdf.setModificationDate(when);
  pdf.setLanguage(doc.locale === "zh-Hans" ? "zh-Hans" : (doc.locale.split("-")[0] ?? "en"));

  // Upright, or on its side when a table needs the room at a readable size.
  const upright = doc.sections.map((s) => layTable(s, doc, A4.short - 2 * MARGIN, l));
  const aside = upright.some(
    (t) => !t || t.size < ROW.size || (t.section.columns.length > 5 && t.crowding > 1.35),
  );
  const page = aside ? { width: A4.long, height: A4.short } : { width: A4.short, height: A4.long };
  const room = page.width - 2 * MARGIN;
  const tables = aside
    ? doc.sections.map((s) => layTable(s, doc, room, l) ?? squeeze(s, doc, room, l))
    : upright.filter((t): t is Table => t !== null);

  let on = pdf.addPage([page.width, page.height]);
  let y: number = page.height;
  const bottom = FOOT + 8;
  const top = page.height - MARGIN - 20;

  const line = (at: number, color: Rgb, thickness: number, x = MARGIN, width = room) =>
    on.drawLine({
      start: { x, y: at },
      end: { x: x + width, y: at },
      thickness,
      color: paint(color),
    });
  const nextPage = () => {
    on = pdf.addPage([page.width, page.height]);
    // Every later page says whose and what it is.
    const head = l.lines(`${doc.business} · ${doc.title}`, room, 7.5, l.regular)[0] ?? "";
    l.draw(on, head, MARGIN, page.height - MARGIN + 2, 7.5, l.regular, INK2);
    line(page.height - MARGIN - 6, RULE_SOFT, 0.6);
    y = top;
  };
  /** Words from y down, onto fresh pages as they need. */
  const flow = (text: string, size: number, face: Face, color: Rgb, width = room) => {
    for (const s of l.lines(text, width, size, face)) {
      if (y - size * LEAD < bottom) nextPage();
      l.draw(on, s, MARGIN, y - size, size, face, color);
      y -= size * LEAD;
    }
  };

  // The band.
  on.drawRectangle({
    x: 0,
    y: page.height - BAND,
    width: page.width,
    height: BAND,
    color: paint(rgbOf(LOOK.dark)),
  });
  drawMark(on, MARGIN, page.height - BAND / 2, 19);
  l.draw(on, "ScaleX", MARGIN + 27, page.height - BAND / 2 - 5, 14, l.bold, rgbOf(LOOK.white));
  y -= BAND + 26;

  flow(doc.title, 20, l.bold, INK);
  y -= 4;
  flow(doc.business, 11, l.bold, INK);
  y -= 1;
  flow(madeLine(doc), 9, l.regular, INK2);

  // The facts, up to four across.
  const facts = doc.facts ?? [];
  if (facts.length > 0) {
    y -= 16;
    const across = Math.min(facts.length, aside ? 5 : facts.length === 4 ? 4 : 3);
    const share = (room - (across - 1) * 16) / across;
    // Side by side, but a long answer takes the whole width.
    const isLong = (f: (typeof facts)[number]) =>
      !isFigure(f.value) && cellWords(f.value, doc.locale).length > 40;
    const groups: (typeof facts)[] = [];
    for (const f of facts) {
      const before = groups[groups.length - 1];
      if (before && before.length < across && !isLong(f) && !isLong(before[0]!)) before.push(f);
      else groups.push([f]);
    }
    for (const members of groups) {
      const alone = members[0]!;
      if (isLong(alone)) {
        if (y - 60 < bottom) nextPage();
        line(y, INK, 0.7);
        y -= 8;
        flow(alone.label, 8, l.regular, INK2);
        y -= 3;
        const color = alone.value.kind === "gap" ? GAP : INK;
        flow(cellWords(alone.value, doc.locale), 9, l.regular, color);
        y -= 13;
        continue;
      }
      const group = members.map((f) => {
        const gap = f.value.kind === "gap";
        const text = cellWords(f.value, doc.locale);
        const size = gap ? 10 : 12;
        const face = gap ? l.regular : l.bold;
        // A figure too wide for its place is set smaller, never cut.
        const fits = isFigure(f.value)
          ? Math.min(1, share / Math.max(1, l.width(l.clean(text), size, face)))
          : 1;
        return {
          label: l.lines(f.label, share, 8, l.regular),
          value: l.lines(text, share + 0.5, size * fits, face),
          size: size * fits,
          face,
          color: gap ? GAP : INK,
        };
      });
      const tall =
        Math.max(
          ...group.map((g) => 8 + g.label.length * 8 * LEAD + 3 + g.value.length * g.size * LEAD),
        ) + 12;
      if (y - tall < bottom && y < top) nextPage();
      group.forEach((g, k) => {
        const x = MARGIN + k * (share + 16);
        line(y, INK, 0.7, x, share);
        let at = y - 8;
        for (const s of g.label) {
          l.draw(on, s, x, at - 8, 8, l.regular, INK2);
          at -= 8 * LEAD;
        }
        at -= 3;
        for (const s of g.value) {
          l.draw(on, s, x, at - g.size, g.size, g.face, g.color);
          at -= g.size * LEAD;
        }
      });
      y -= tall;
    }
  }

  for (const t of tables) drawTable(t);

  if (doc.foot) {
    y -= 16;
    flow(doc.foot, 8, l.regular, INK2);
  }

  const pages = pdf.getPages();
  for (const [i, p] of pages.entries()) {
    on = p;
    line(FOOT - 6, RULE_SOFT, 0.6);
    const count = l.clean(words.page(i + 1, pages.length));
    const wide = l.width(count, 7.5, l.regular);
    const name = l.lines(`ScaleX · ${doc.business}`, room - wide - 20, 7.5, l.regular)[0] ?? "";
    l.draw(p, name, MARGIN, FOOT - 19, 7.5, l.regular, INK2);
    l.draw(p, count, page.width - MARGIN - wide, FOOT - 19, 7.5, l.regular, INK2);
  }
  return pdf.save();

  function drawTable({ section, widths, sides, size }: Table): void {
    const lead = size * LEAD;
    const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const fit = (text: string, i: number, face: Face, at = size) =>
      l.lines(text, widths[i]! - 2 * PAD + 0.01, at, face);
    const put = (s: string, i: number, base: number, face: Face, color: Rgb, at = size) => {
      const x =
        sides[i] === "right" ? xs[i]! + widths[i]! - PAD - l.width(s, at, face) : xs[i]! + PAD;
      l.draw(on, s, x, base, at, face, color);
    };

    const small = size - 0.5;
    const heads = section.columns.map((c, i) => fit(c.label, i, l.bold, small));
    const headTall = Math.max(...heads.map((h) => h.length)) * small * LEAD + 9;
    const head = () => {
      on.drawRectangle({
        x: MARGIN,
        y: y - headTall,
        width: room,
        height: headTall,
        color: paint(rgbOf(LOOK.inset)),
      });
      heads.forEach((lines, i) => {
        // The last line of every heading stands on the rule.
        lines.forEach((s, k) =>
          put(s, i, y - headTall + 6.5 + (lines.length - 1 - k) * small * LEAD, l.bold, INK, small),
        );
      });
      y -= headTall;
      line(y, INK, 0.9);
    };

    const measured = (row: readonly Cell[], face: Face) =>
      row.map((cell, i) => fit(cellWords(cell, doc.locale), i, face));
    const heightOf = (cells: readonly string[][]) =>
      Math.max(...cells.map((c) => c.length)) * lead + ROW.above + ROW.below;
    const total = section.total ? measured(section.total, l.bold) : null;
    const totalTall = total ? heightOf(total) : 0;

    // The title, its note, the heading and the first row stay together.
    y -= 22;
    const title = section.title && section.title !== doc.title ? section.title : null;
    const titleTall =
      (title ? l.lines(title, room, 12, l.bold).length * 12 * LEAD + 3 : 0) +
      (section.note ? l.lines(section.note, room, 8.5, l.regular).length * 8.5 * LEAD + 3 : 0);
    const first = section.rows[0] ? heightOf(measured(section.rows[0], l.regular)) : lead + 9;
    if (y - titleTall - headTall - Math.min(first, 160) < bottom) nextPage();
    if (title) {
      flow(title, 12, l.bold, INK);
      y -= 3;
    }
    if (section.note) {
      flow(section.note, 8.5, l.regular, INK2);
      y -= 3;
    }
    y -= title || section.note ? 3 : 0;
    head();

    const drawRow = (
      row: readonly Cell[],
      cells: readonly string[][],
      face: Face,
      keep: number,
    ) => {
      const page = top - headTall - bottom;
      const tall = heightOf(cells);
      if (y - tall - keep < bottom && tall + keep <= page) {
        nextPage();
        head();
      } else if (y - tall < bottom && y < top - headTall) {
        nextPage();
        head();
      }
      // One row taller than a page goes on over the next; any other is one piece.
      const count = Math.max(...cells.map((c) => c.length));
      for (let from = 0; from < count;) {
        const fits = Math.max(1, Math.floor((y - bottom - ROW.above - ROW.below + 0.01) / lead));
        const upto = Math.min(count, from + fits);
        cells.forEach((lines, i) => {
          const color = row[i]!.kind === "gap" ? GAP : INK;
          for (let k = from; k < Math.min(upto, lines.length); k++) {
            put(lines[k]!, i, y - ROW.above - size - (k - from) * lead + size * 0.08, face, color);
          }
        });
        y -= (upto - from) * lead + ROW.above + ROW.below;
        from = upto;
        if (from < count) {
          nextPage();
          head();
        }
      }
    };

    if (section.rows.length === 0) {
      const s = l.lines(words.empty, room - 2 * PAD, size, l.regular)[0] ?? "";
      l.draw(on, s, MARGIN + PAD, y - ROW.above - size, size, l.regular, GAP);
      y -= lead + ROW.above + ROW.below;
      line(y, RULE_SOFT, 0.5);
    }
    // The last rows and the total go over together, so no page holds one row alone.
    const lines = section.rows.map((row) => measured(row, l.regular));
    const tails = lines.length > TOGETHER ? lines.slice(-TOGETHER).map(heightOf) : [];
    section.rows.forEach((row, r) => {
      const at = r - (lines.length - tails.length);
      const last = r === lines.length - 1;
      const after = at >= 0 ? tails.slice(at + 1).reduce((n, h) => n + h, 0) : 0;
      drawRow(row, lines[r]!, l.regular, last || at >= 0 ? after + totalTall : 0);
      line(y, RULE_SOFT, 0.5);
    });
    if (section.total && total) {
      line(y, INK, 0.9);
      drawRow(section.total, total, l.bold, 0);
      line(y, INK, 0.9);
    }
  }
}

/** The mark for a dark ground, `side` points square, its middle at y. */
function drawMark(page: PDFPage, x: number, middle: number, side: number): void {
  const k = side / 100;
  const at = (px: number, py: number) => ({ x: x + px * k, y: middle + side / 2 - py * k });
  const stroke = (from: readonly number[], color: string) =>
    page.drawLine({
      start: at(from[0]!, from[1]!),
      end: at(from[2]!, from[3]!),
      thickness: MARK.stroke * k,
      color: paint(rgbOf(color)),
      lineCap: LineCapStyle.Round,
    });
  for (const b of MARK.bars) stroke(b, LOOK.white);
  stroke(MARK.shaft, LOOK.green);
  const path = HEAD.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px} ${py}`).join(" ");
  page.drawSvgPath(`${path} Z`, {
    x,
    y: middle + side / 2,
    scale: k,
    color: paint(rgbOf(LOOK.green)),
    borderColor: paint(rgbOf(LOOK.green)),
    borderWidth: HEAD_STROKE * k,
  });
}
