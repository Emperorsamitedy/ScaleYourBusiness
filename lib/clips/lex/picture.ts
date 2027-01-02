// A picture the page sends for Lex: a JPEG it drew itself. What it says it is,
// is read from its own first bytes: its size decides what it costs, so a wrong
// one never reaches a call.

import { LEX_LIMITS } from "../rules";

export interface Picture {
  data: string;
  w: number;
  h: number;
}

/** Tokens of a picture on the 5.5 and 5.6 models: a square of 28 pixels each. */
export const pictureTokens = (p: Pick<Picture, "w" | "h">): number =>
  Math.ceil(p.w / 28) * Math.ceil(p.h / 28);

/** Width and height out of a JPEG's frame header, or null when it isn't one. */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const mark = b[i + 1]!;
    if (mark === 0xff) {
      i += 1;
      continue;
    }
    // A frame header is C0 to CF, but not the tables and the restart between them.
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      return { h: b[i + 5]! * 256 + b[i + 6]!, w: b[i + 7]! * 256 + b[i + 8]! };
    }
    i += 2 + b[i + 2]! * 256 + b[i + 3]!;
  }
  return null;
}

/** The picture, or null: not a JPEG, too heavy or too large. */
export function pictureOf(raw: unknown): Picture | null {
  if (typeof raw !== "string" || raw.length > (LEX_LIMITS.picture_bytes * 4) / 3 + 4) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return null;
  const size = jpegSize(Buffer.from(raw, "base64"));
  const most = LEX_LIMITS.picture_side;
  if (!size || size.w < 8 || size.h < 8 || size.w > most || size.h > most) return null;
  return { data: raw, ...size };
}

export const pictureBlock = (p: Pick<Picture, "data">) => ({
  type: "image" as const,
  source: { type: "base64" as const, media_type: "image/jpeg" as const, data: p.data },
});

/** The first so many letters. A sign cut in two halves is no text the model can be sent: a half is taken out. */
export const cutTo = (text: string, most: number): string =>
  text.slice(0, most).replace(/\p{Surrogate}/gu, "");

/**
 * Text that came out of a project, marked as what it is. Nothing inside can
 * close the mark: an angle bracket before "material" is taken out of it.
 */
export function material(from: string, text: string): string {
  const inside = cutTo(text, LEX_LIMITS.result).replace(/<(?=\s*\/?\s*material)/gi, "‹");
  return `<material from="${from}">\n${inside}\n</material>`;
}
