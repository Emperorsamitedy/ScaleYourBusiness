import { describe, expect, it } from "vitest";
import {
  UPLOAD_LIMITS,
  cleanFileName,
  contentMatches,
  fileCountWords,
  refusalFor,
  uploadType,
} from "./kinds";

const bytes = (...b: number[]) => new Uint8Array(b);
const text = (s: string) => new TextEncoder().encode(s);
const JPG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);
const zip = (inside: string) => new Uint8Array([0x50, 0x4b, 3, 4, ...text(inside)]);
const type = (ext: string) => uploadType(`x.${ext}`) as string;

describe("what may be sent", () => {
  it("takes the kinds it lists, by the name's ending in any case", () => {
    expect(uploadType("Menu 2026.PDF")).toBe("application/pdf");
    expect(refusalFor("prices.csv", 10)).toBeNull();
    expect(refusalFor("tour.mov", 190 * 1024 * 1024)).toBeNull();
  });

  it("refuses another kind, an empty file and one over its limit", () => {
    for (const name of [
      "setup.exe",
      "page.html",
      "logo.svg",
      "archive.zip",
      "noending",
      "a.pdf.js",
    ])
      expect(refusalFor(name, 10), name).toBe("type");
    expect(refusalFor("a.pdf", 0)).toBe("empty");
    expect(refusalFor("a.pdf", UPLOAD_LIMITS.file_bytes + 1)).toBe("too_big");
    expect(refusalFor("a.mp4", UPLOAD_LIMITS.video_bytes + 1)).toBe("too_big");
  });

  it("keeps a file's own name without its path or characters that could hide it", () => {
    expect(cleanFileName("C:\\Users\\me\\Árlista.csv")).toBe("Árlista.csv");
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanFileName("invoice\u202Efdp.csv\n")).toBe("invoicefdp.csv");
    const long = cleanFileName(`${"a".repeat(300)}.pdf`);
    expect(long).toHaveLength(120);
    expect(long.endsWith(".pdf")).toBe(true);
    expect(cleanFileName(7)).toBe("");
  });
});

describe("what is inside", () => {
  it("knows each kind by its first bytes", () => {
    expect(contentMatches("image/jpeg", JPG)).toBe(true);
    expect(contentMatches("application/pdf", text("%PDF-1.7\n"))).toBe(true);
    expect(contentMatches("image/webp", text("RIFF1234WEBPVP8 "))).toBe(true);
    expect(contentMatches("image/heic", text("\0\0\0\x18ftypheic"))).toBe(true);
    expect(contentMatches("video/mp4", text("\0\0\0\x18ftypisom"))).toBe(true);
    expect(contentMatches(type("docx"), zip("[Content_Types].xml word/document.xml"))).toBe(true);
    expect(contentMatches("text/csv", text("name;price\nMug;12"))).toBe(true);
  });

  it("refuses a file that is not what its name says", () => {
    expect(contentMatches("image/jpeg", text("MZ\x90\0"))).toBe(false);
    expect(contentMatches("application/pdf", text("<html><script>1</script>"))).toBe(false);
    expect(contentMatches("video/mp4", text("\0\0\0\x18ftypheic"))).toBe(false);
    // Any zip is not a document, and a spreadsheet is not a Word file.
    expect(contentMatches(type("docx"), zip("evil.js"))).toBe(false);
    expect(contentMatches(type("docx"), zip("[Content_Types].xml xl/workbook.xml"))).toBe(false);
    // Text that is a page, a script or a program is not a table.
    for (const s of ["<!DOCTYPE html><p>", "<svg onload=1>", "#!/bin/sh\n", "%PDF-1.4", "a\0b"])
      expect(contentMatches("text/csv", text(s)), s).toBe(false);
    expect(contentMatches("text/plain", new Uint8Array())).toBe(false);
  });
});

describe("the answer in words", () => {
  it("counts files, and says nothing for any other value", () => {
    expect(fileCountWords({ file_ids: ["a"] })).toBe("1 file");
    expect(fileCountWords({ file_ids: ["a", "b"] })).toBe("2 files");
    expect(fileCountWords({ entity_ids: ["a"] })).toBeNull();
    expect(fileCountWords("file")).toBeNull();
  });
});
