// The strip's own movement (task 115): it starts quick, settles, and never runs back.

import { describe, expect, it } from "vitest";
import { eased } from "./slide";

describe("the strip's pace", () => {
  it("goes from the start to the end and stays there", () => {
    expect(eased(0)).toBe(0);
    expect(eased(1)).toBe(1);
    expect(eased(-1)).toBe(0);
    expect(eased(7)).toBe(1);
  });

  it("is past the middle early, and never turns back", () => {
    expect(eased(0.3)).toBeGreaterThan(0.5);
    const along = Array.from({ length: 21 }, (_, i) => eased(i / 20));
    expect([...along].sort((a, b) => a - b)).toEqual(along);
  });
});
