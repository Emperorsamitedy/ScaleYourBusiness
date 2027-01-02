// The rules to weigh, as they stand between one sentence's quotation marks.

import { describe, expect, it } from "vitest";
import { rulesQuoted } from "./rules-to-weigh";

describe("rulesQuoted", () => {
  const action = { detail: { manual_limits: ["No sales.", "No cold email"] } };

  it("joins several with the marks of the reader's language", () => {
    expect(rulesQuoted(action)).toBe("No sales” · “No cold email");
    expect(rulesQuoted(action, "hu-HU")).toBe("No sales” · „No cold email");
  });

  it("is null when there are none", () => {
    expect(rulesQuoted({ detail: {} }, "hu-HU")).toBeNull();
  });
});
