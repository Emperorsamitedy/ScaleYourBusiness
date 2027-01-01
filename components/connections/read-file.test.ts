// A bank's file is read in the alphabet it was saved in.

import { describe, expect, it } from "vitest";
import { mapBalanceHeader } from "../../lib/balance/import";
import { decodeText } from "./read-file";

const HEADER = "Könyvelés dátuma;Egyenleg";
/** The same line in windows-1250, as a Hungarian bank saves it. */
const HU_BYTES = Uint8Array.from(
  [...HEADER].map((c) => ({ ö: 0xf6, é: 0xe9, á: 0xe1 })[c] ?? c.charCodeAt(0)),
);

describe("a chosen file's text", () => {
  it("is Unicode when it is, with or without its mark", () => {
    const utf8 = new TextEncoder().encode(HEADER);
    expect(decodeText(utf8, "ru-RU")).toBe(HEADER);
    expect(decodeText(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8]), "en")).toBe(HEADER);
    const wide = [0xff, 0xfe, ...[...HEADER].flatMap((c) => [c.charCodeAt(0), 0])];
    expect(decodeText(Uint8Array.from(wide), "en")).toBe(HEADER);
  });

  it("is the reader's older alphabet otherwise, so its headings are found", () => {
    const read = decodeText(HU_BYTES, "hu-HU");
    expect(read).toBe(HEADER);
    expect(mapBalanceHeader(read.split(";"))).toEqual({ date: 0, balance: 1 });
    expect(decodeText(Uint8Array.from([0xc4, 0xe0, 0xf2, 0xe0]), "ru-RU")).toBe("Дата");
  });

  it("read as UTF-8 without asking, the same file has no date", () => {
    const wrong = new TextDecoder().decode(HU_BYTES);
    expect(mapBalanceHeader(wrong.split(";")).date).toBe(-1);
  });
});
