// A plan that can't be started says why (D111): "try again" sent a business
// that isn't a company round in circles, because only Watch is open to it.

import { describe, expect, it } from "vitest";
import { refusalWords } from "./BillingButton";

const words = {
  failed: "Try again.",
  refused: {
    watch_only: "Companies only.",
    too_large: "Too large.",
    has_plan: "You have a plan.",
  },
};
const answer = (body: unknown) => ({ json: async () => body });

describe("what a refused plan says", () => {
  it("gives the answer's own reason", async () => {
    for (const [reason, said] of Object.entries(words.refused)) {
      expect(await refusalWords(answer({ error: "no", reason }), words)).toBe(said);
    }
  });

  it("says try again where there is no reason, an unknown one, or no words for it", async () => {
    expect(await refusalWords(answer({ error: "no" }), words)).toBe("Try again.");
    expect(await refusalWords(answer({ reason: "new_one" }), words)).toBe("Try again.");
    expect(await refusalWords(answer({ reason: "has_plan" }), { failed: "Try again." })).toBe(
      "Try again.",
    );
    const broken = {
      json: async () => {
        throw new SyntaxError("not JSON");
      },
    };
    expect(await refusalWords(broken, words)).toBe("Try again.");
  });
});
