// The editor's document: what is kept, and what is refused. Every rule has a
// document that passes and one that doesn't.

import { describe, expect, it } from "vitest";
import { checkDocument, emptyDocument } from "./document";
import { ClipError } from "./error";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const FOREIGN = "99999999-9999-4999-8999-999999999999";
const files = new Set([A, B]);

const clip = (more: object = {}) => ({
  id: "c1",
  kind: "clip",
  tr: "v1",
  at: 0,
  dur: 2,
  src: A,
  in: 0,
  speed: 1,
  scale: 1,
  fx: [],
  ...more,
});
const withItems = (...items: object[]) => ({ ...emptyDocument(), items });
const code = (doc: unknown): string => {
  try {
    checkDocument(doc, files);
    return "kept";
  } catch (error) {
    if (error instanceof ClipError) return error.code;
    throw error;
  }
};

describe("the editor's document", () => {
  it("keeps the empty one in every shape", () => {
    for (const ratio of ["9:16", "4:5", "1:1", "16:9", "4:3", "21:9", undefined, "nonsense"]) {
      expect(checkDocument(emptyDocument(ratio), files)).toEqual({
        frames: 0,
        files: [],
        poster: null,
      });
    }
  });

  it("measures it: the last picture ends it, the first shot is its face, sound doesn't make it longer", () => {
    const doc = withItems(
      clip({ id: "c2", at: 2, dur: 1.5, src: B }),
      clip(),
      { id: "s1", kind: "sound", tr: "m1", at: 0, dur: 60, src: B, in: 0, vol: 0.7 },
      { id: "x1", kind: "text", tr: "t1", at: 1, dur: 1, text: "Open until nine" },
    );
    const facts = checkDocument(doc, files);
    expect(facts.frames).toBe(105);
    expect(facts.poster).toBe(A);
    expect([...facts.files].sort()).toEqual([A, B]);
    expect(
      checkDocument(withItems({ id: "s1", kind: "sound", tr: "m1", at: 0, dur: 4, src: B }), files)
        .frames,
    ).toBe(120);
  });

  it("refuses a file of another project, wherever it is named", () => {
    expect(code(withItems(clip({ src: FOREIGN })))).toBe("fileUnknown");
    expect(code(withItems(clip({ src: "../../etc/passwd" })))).toBe("fileUnknown");
    expect(code(withItems(clip({ masks: [{ kind: "picture", src: FOREIGN }] })))).toBe(
      "fileUnknown",
    );
    expect(
      code({ ...emptyDocument(), presets: [{ name: "x", fx: [{ p: { src: FOREIGN } }] }] }),
    ).toBe("fileUnknown");
    expect(code(withItems(clip({ masks: [{ kind: "picture", src: B }] })))).toBe("kept");
  });

  it("refuses an address, and a src that isn't a name", () => {
    expect(code(withItems(clip({ url: "https://example.com/a.mp4" })))).toBe("document");
    expect(code(withItems(clip({ src: { toString: "x" } })))).toBe("document");
    expect(code(withItems(clip({ src: undefined })))).toBe("document");
    // The words of a text may be anything a person writes.
    const words = { id: "x1", kind: "text", tr: "t1", at: 0, dur: 1, text: "https://example.com" };
    expect(code(withItems(words))).toBe("kept");
    expect(code(withItems({ ...words, src: A }))).toBe("document");
  });

  it("refuses kinds and places the editor doesn't have", () => {
    expect(code(withItems(clip({ kind: "script" })))).toBe("document");
    expect(code(withItems(clip({ tr: "nowhere" })))).toBe("document");
    expect(code(withItems(clip({ tr: "m1" })))).toBe("document");
    expect(code(withItems(clip(), clip()))).toBe("document");
    expect(code({ ...emptyDocument(), ratio: "2:3" })).toBe("document");
    expect(code({ ...emptyDocument(), fps: 60 })).toBe("document");
    expect(code({ ...emptyDocument(), back: "red" })).toBe("document");
    expect(code({ ...emptyDocument(), extra: 1 })).toBe("document");
    expect(code({ ...emptyDocument(), tracks: [] })).toBe("document");
    const two = emptyDocument();
    (two.tracks as { main?: boolean }[])[1]!.main = true;
    expect(code(two)).toBe("document");
  });

  it("holds the numbers to what they can mean", () => {
    expect(code(withItems(clip({ scale: 4, rot: -360, speed: 8, vol: 2, pan: -1, op: 0 })))).toBe(
      "kept",
    );
    for (const wrong of [
      { at: -1 },
      { dur: 0 },
      { dur: 4000 },
      { scale: -1 },
      { scale: 1e6 },
      { op: 2 },
      { speed: 0 },
      { vol: "loud" },
      { in: Number.NaN },
      { keys: { scale: [{ t: 0, v: 99 }] } },
      { keys: { op: "up" } },
    ]) {
      expect(code(withItems(clip(wrong))), JSON.stringify(wrong)).toBe("document");
    }
    expect(code(withItems(clip({ keys: { scale: [{ t: 0, v: 1 }] } })))).toBe("kept");
    expect(code({ ...emptyDocument(), w: 1081 })).toBe("document");
    expect(code({ ...emptyDocument(), w: 9000 })).toBe("document");
  });

  it("refuses what only looks like a document", () => {
    for (const raw of [null, undefined, "{}", 4, [], {}]) expect(code(raw)).toBe("document");
    expect(code(JSON.parse(`{"__proto__":{"admin":true}}`))).toBe("document");
    const deep = withItems(clip({ fx: [{}] }));
    let at: Record<string, unknown> = (deep.items[0] as { fx: Record<string, unknown>[] }).fx[0]!;
    for (let i = 0; i < 40; i += 1) at = (at.p = {}) as Record<string, unknown>;
    expect(code(deep)).toBe("document");
  });

  it("refuses one that is too big", () => {
    const long = "x".repeat(19_000);
    const items = Array.from({ length: 120 }, (_, i) => ({
      id: `x${i}`,
      kind: "text",
      tr: "t1",
      at: i,
      dur: 1,
      text: long,
    }));
    expect(code(withItems(...items))).toBe("documentSize");
    expect(code(withItems(...items.slice(0, 50)))).toBe("kept");
    expect(code(withItems({ ...items[0], text: "x".repeat(21_000) }))).toBe("document");
  });
});
