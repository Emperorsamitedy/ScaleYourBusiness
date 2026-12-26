// TASKS-TEDI 40: what the "i" beside a table's field says, in the reader's
// language where the overlay has it, the bank's English where it doesn't.

import { describe, expect, it } from "vitest";
import { bankWords } from "./words";

const overlay = {
  entity_schemas: { offer: { field_help: { price: "Was ein Kunde für eins zahlt." } } },
};

describe("a field's own words", () => {
  it("come from the overlay, else from the English bank", () => {
    const de = bankWords("de-DE", overlay);
    expect(de.entityHelp("offer", "price", "What a customer pays for one.")).toBe(
      "Was ein Kunde für eins zahlt.",
    );
    expect(de.entityHelp("offer", "moq", "The least you can buy.")).toBe("The least you can buy.");
  });

  it("are none where the bank has none, whatever the overlay holds", () => {
    expect(bankWords("de-DE", overlay).entityHelp("offer", "price", null)).toBeNull();
    expect(bankWords("en", null).entityHelp("offer", "price", " ")).toBeNull();
  });
});
