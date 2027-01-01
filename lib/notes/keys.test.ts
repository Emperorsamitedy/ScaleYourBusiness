import "dotenv/config";
import { describe, expect, it } from "vitest";
import { NOTE_KINDS, NOTE_LIMITS, isNoteKey, newNoteKey, noteKindOf } from "./keys";
import { NoteError, readNote } from "./store";

describe("a note's key", () => {
  it("is one of its own each time, and says its kind", () => {
    for (const kind of NOTE_KINDS) {
      const key = newNoteKey(kind);
      expect(noteKindOf(key)).toBe(kind);
      expect(newNoteKey(kind)).not.toBe(key);
    }
  });
  it("is never a fact the bank asks for", () => {
    for (const key of ["operations.note_taking", "operations.way_1", "identity.trading_name", ""]) {
      expect(isNoteKey(key)).toBe(false);
    }
  });
});

describe("the words of a note", () => {
  it("are kept as they were typed, line breaks too", () => {
    expect(readNote("  I post 10 videos,\n then  buy ads ")).toBe(
      "I post 10 videos,\n then buy ads",
    );
  });
  it("are refused when there are none or too many, never cut", () => {
    expect(() => readNote("  ")).toThrow(NoteError);
    expect(() => readNote(null)).toThrow(/empty/);
    expect(() => readNote("x".repeat(NOTE_LIMITS.words + 1))).toThrow(/long/);
  });
});
