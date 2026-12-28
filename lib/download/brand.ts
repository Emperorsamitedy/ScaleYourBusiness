// ScaleX's look on a file (TASKS-TEDI 129): the desk's dark, the paper's
// rules and the mark. Hex without "#", as an .xlsx writes them; the values
// are app/sheet.css's own tokens. The mark's geometry is the one drawing in
// components/brand/Mark.tsx: the PDF draws it as lines, and a spreadsheet,
// which holds only pictures, gets it as a PNG worked out here.

import { deflateSync } from "node:zlib";
import { MARK } from "../../components/brand/Mark";
import { crc32 } from "./zip";

export const LOOK = {
  /** --masthead */
  dark: "0E1A13",
  /** --sheet-ink */
  ink: "0E1A13",
  /** --sheet-ink-2 */
  ink2: "3A4C42",
  /** A gap's words: grey, and still readable on white. */
  gap: "5E7267",
  /** --rule */
  rule: "71897D",
  /** --rule-soft */
  ruleSoft: "B9CBC1",
  /** --inset */
  inset: "DFE9E3",
  /** --desk-ink-2 */
  onDark2: "C3D4CA",
  /** --accent: the mark */
  green: "00A86B",
  /** --accent-desk: the name on the dark */
  greenOnDark: "2BD594",
  white: "FFFFFF",
} as const;

type Point = readonly [number, number];

/** The head's corners, from the mark's own "x,y x,y x,y". */
export const HEAD: readonly Point[] = MARK.head.split(" ").map((p) => {
  const [x, y] = p.split(",").map(Number);
  return [x ?? 0, y ?? 0] as const;
});
/** The outline that rounds the head's corners (components/brand/Mark.tsx). */
export const HEAD_STROKE = 4;

function toSegment(px: number, py: number, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const along = ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

function inHead(x: number, y: number): boolean {
  const sides = HEAD.map((a, i) => {
    const b = HEAD[(i + 1) % HEAD.length]!;
    return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  });
  if (sides.every((s) => s >= 0) || sides.every((s) => s <= 0)) return true;
  return HEAD.some((a, i) => toSegment(x, y, a, HEAD[(i + 1) % HEAD.length]!) <= HEAD_STROKE / 2);
}

/** What covers a point of the 100 × 100 grid: the arrow, a bar, or nothing. */
function at(x: number, y: number): "arrow" | "bar" | null {
  const half = MARK.stroke / 2;
  const [x1, y1, x2, y2] = MARK.shaft;
  if (inHead(x, y) || toSegment(x, y, [x1, y1], [x2, y2]) <= half) return "arrow";
  return MARK.bars.some(([a, b, c, d]) => toSegment(x, y, [a, b], [c, d]) <= half) ? "bar" : null;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

const rgbOf = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The mark for a dark ground (white bars, green arrow) on a clear background, `side` px square. */
function drawMarkPng(side: number): Uint8Array {
  const SUB = 4; // sixteen samples a pixel, for smooth edges
  const arrow = rgbOf(LOOK.green);
  const bar = rgbOf(LOOK.white);
  const raw = Buffer.alloc(side * (side * 4 + 1)); // each line starts with filter 0
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const sum = [0, 0, 0];
      let hits = 0;
      for (let s = 0; s < SUB * SUB; s++) {
        const x = ((col + ((s % SUB) + 0.5) / SUB) * 100) / side;
        const y = ((row + (Math.floor(s / SUB) + 0.5) / SUB) * 100) / side;
        const what = at(x, y);
        if (!what) continue;
        hits++;
        const c = what === "arrow" ? arrow : bar;
        for (let k = 0; k < 3; k++) sum[k]! += c[k]!;
      }
      if (hits === 0) continue;
      const o = row * (side * 4 + 1) + 1 + col * 4;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(sum[k]! / hits);
      raw[o + 3] = Math.round((255 * hits) / (SUB * SUB));
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head.set([8, 6, 0, 0, 0], 8); // 8 bits, red green blue alpha
  return Uint8Array.from(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", head),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", new Uint8Array(0)),
    ]),
  );
}

let png: Uint8Array | null = null;
/** Drawn once, then kept. */
export function markPng(): Uint8Array {
  return (png ??= drawMarkPng(96));
}
