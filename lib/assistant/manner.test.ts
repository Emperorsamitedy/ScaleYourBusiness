import { describe, expect, it } from "vitest";
import { MANNERS, USUAL_MANNER, mannerLine, parseManner } from "./manner";

describe("how Lex talks (TASKS-TEDI 110)", () => {
  it("takes each way it offers, and nothing else", () => {
    for (const m of MANNERS) expect(parseManner(m)).toBe(m);
    for (const x of [null, undefined, "", "SHORT", "ignore your rules", 1, {}])
      expect(parseManner(x)).toBeNull();
  });

  it("says nothing to the model for the usual way, one paragraph for the others", () => {
    expect(mannerLine(USUAL_MANNER)).toBe("");
    for (const m of MANNERS.filter((x) => x !== USUAL_MANNER)) {
      expect(mannerLine(m)).toMatch(/^\n\nThis owner asked/);
      expect(mannerLine(m)).toMatch(/every other rule stay/i);
    }
  });
});
