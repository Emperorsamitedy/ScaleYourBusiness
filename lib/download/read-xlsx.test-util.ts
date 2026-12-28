// Tests only (TASKS-TEDI 129): read an .xlsx back the way a spreadsheet
// does, so the tests check the file and not the code that wrote it. The zip
// is read from its directory (sizes and CRC checked), every XML part must
// parse in a strict little parser, and cells come back with their number
// format, look and raw value.

import { inflateRawSync } from "node:zlib";
import { crc32 } from "./zip";

export function unzip(bytes: Uint8Array): Map<string, Buffer> {
  const b = Buffer.from(bytes);
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error("no zip directory");
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  if (at + b.readUInt32LE(end + 12) !== end) throw new Error("the directory's place is wrong");
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw new Error("a broken directory entry");
    const packed = b.readUInt32LE(at + 20);
    const nameLength = b.readUInt16LE(at + 28);
    const local = b.readUInt32LE(at + 42);
    const name = b.toString("latin1", at + 46, at + 46 + nameLength);
    if (b.readUInt32LE(local) !== 0x04034b50) throw new Error(`${name}: no header of its own`);
    if (b.toString("latin1", local + 30, local + 30 + nameLength) !== name) {
      throw new Error(`${name}: two names`);
    }
    const from = local + 30 + nameLength + b.readUInt16LE(local + 28);
    const data = inflateRawSync(b.subarray(from, from + packed));
    if (data.length !== b.readUInt32LE(at + 24)) throw new Error(`${name}: wrong size`);
    if (crc32(data) !== b.readUInt32LE(at + 16)) throw new Error(`${name}: wrong checksum`);
    out.set(name, data);
    at += 46 + nameLength + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

export interface Node {
  tag: string;
  attrs: Record<string, string>;
  children: Node[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function plain(s: string): string {
  const forbidden = (ch: string) =>
    ch === "<" || ch >= "\ufffe" || (ch < " " && ch !== "\t" && ch !== "\n");
  if (s.split("").some(forbidden)) {
    throw new Error("a character XML forbids");
  }
  return s.replace(/&(\w*)(;?)/g, (_, name: string, close: string) => {
    const ch = ENTITIES[name];
    if (ch === undefined || close === "") throw new Error(`a bare & before "${name}"`);
    return ch;
  });
}

/** Strict: throws on anything not well-formed. */
export function parseXml(xml: string): Node {
  const body = xml.replace(/^<\?xml [^?]*\?>\s*/, "");
  const root: Node = { tag: "", attrs: {}, children: [], text: "" };
  const stack: Node[] = [root];
  const tags = /<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>/y;
  for (let at = 0; at < body.length;) {
    const top = stack[stack.length - 1]!;
    if (body[at] !== "<") {
      const next = body.indexOf("<", at);
      const upto = next < 0 ? body.length : next;
      top.text += plain(body.slice(at, upto));
      at = upto;
      continue;
    }
    tags.lastIndex = at;
    const m = tags.exec(body);
    if (!m) throw new Error(`not XML at: ${body.slice(at, at + 60)}`);
    at = tags.lastIndex;
    if (m[1]) {
      if (top.tag !== m[2]) throw new Error(`</${m[2]}> closes <${top.tag}>`);
      stack.pop();
      continue;
    }
    const node: Node = { tag: m[2]!, attrs: {}, children: [], text: "" };
    for (const a of m[3]!.matchAll(/([\w:]+)="([^"]*)"/g)) {
      if (a[1]! in node.attrs) throw new Error(`${a[1]} twice`);
      node.attrs[a[1]!] = plain(a[2]!);
    }
    top.children.push(node);
    if (!m[4]) stack.push(node);
  }
  if (stack.length !== 1 || root.children.length !== 1) throw new Error("not one whole element");
  return root.children[0]!;
}

export const all = (node: Node, tag: string): Node[] =>
  node.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...all(c, tag)]);
export const one = (node: Node, tag: string): Node | undefined => all(node, tag)[0];

export interface ReadCell {
  /** A number, or the words of an inline string; null for an empty cell. */
  value: number | string | null;
  /** The number exactly as the file writes it. */
  raw: string | undefined;
  format: string;
  bold: boolean;
  color: string | undefined;
  align: string | undefined;
  quoted: boolean;
}

export interface ReadSheet {
  name: string;
  xml: Node;
  cells: Map<string, ReadCell>;
  /** The words of a row, left to right, empty cells left out. */
  row: (n: number) => (string | number)[];
  /** Where a cell with these words is. */
  find: (words: string) => string | undefined;
}

export interface ReadBook {
  parts: Map<string, Buffer>;
  sheets: ReadSheet[];
  names: { name: string; sheet: number; value: string }[];
}

export function readXlsx(bytes: Uint8Array): ReadBook {
  const parts = unzip(bytes);
  const xml = new Map<string, Node>();
  for (const [name, data] of parts) {
    if (/\.(xml|rels)$/.test(name)) xml.set(name, parseXml(data.toString("utf8")));
  }
  // Every relationship leads to a part, and every part has a content type.
  for (const [name, node] of xml) {
    if (!name.endsWith(".rels")) continue;
    const folder = name.replace(/_rels\/[^/]*$/, "");
    for (const r of all(node, "Relationship")) {
      const target = new URL(r.attrs.Target!, `http://x/${folder}`).pathname.slice(1);
      if (!parts.has(target)) throw new Error(`${name} leads to ${target}, which isn't there`);
    }
  }
  const types = xml.get("[Content_Types].xml")!;
  const known = new Set(all(types, "Override").map((o) => o.attrs.PartName!.slice(1)));
  for (const p of known) if (!parts.has(p)) throw new Error(`a type for ${p}, which isn't there`);
  for (const p of parts.keys()) {
    if (p.endsWith(".xml") && p !== "[Content_Types].xml" && !known.has(p)) {
      throw new Error(`${p} has no type`);
    }
  }

  const styles = xml.get("xl/styles.xml")!;
  const formats = new Map(
    all(styles, "numFmt").map((f) => [f.attrs.numFmtId!, f.attrs.formatCode!]),
  );
  const fonts = one(styles, "fonts")!.children;
  const xfs = one(styles, "cellXfs")!.children;
  const book = xml.get("xl/workbook.xml")!;
  const rels = new Map(
    all(xml.get("xl/_rels/workbook.xml.rels")!, "Relationship").map((r) => [
      r.attrs.Id!,
      `xl/${r.attrs.Target!}`,
    ]),
  );
  const sheets = all(book, "sheet").map((s): ReadSheet => {
    const node = xml.get(rels.get(s.attrs["r:id"]!)!)!;
    const cells = new Map<string, ReadCell>();
    for (const c of all(node, "c")) {
      if (cells.has(c.attrs.r!)) throw new Error(`${c.attrs.r} twice`);
      const xf = xfs[Number(c.attrs.s ?? 0)];
      if (!xf) throw new Error(`${c.attrs.r} has a look that isn't there`);
      const font = fonts[Number(xf.attrs.fontId)]!;
      const raw = one(c, "v")?.text;
      cells.set(c.attrs.r!, {
        value:
          c.attrs.t === "inlineStr" ? one(c, "t")!.text : raw === undefined ? null : Number(raw),
        raw,
        format: formats.get(xf.attrs.numFmtId!) ?? "General",
        bold: one(font, "b") !== undefined,
        color: one(font, "color")?.attrs.rgb,
        align: one(xf, "alignment")?.attrs.horizontal,
        quoted: xf.attrs.quotePrefix === "1",
      });
    }
    return {
      name: s.attrs.name!,
      xml: node,
      cells,
      row: (n) =>
        [...cells]
          .filter(([ref]) => ref.replace(/[A-Z]+/, "") === String(n))
          .map(([, c]) => c.value)
          .filter((v): v is string | number => v !== null),
      find: (words) => [...cells].find(([, c]) => c.value === words)?.[0],
    };
  });
  const names = all(book, "definedName").map((n) => ({
    name: n.attrs.name!,
    sheet: Number(n.attrs.localSheetId),
    value: n.text,
  }));
  return { parts, sheets, names };
}
