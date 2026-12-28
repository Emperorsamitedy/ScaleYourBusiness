import { describe, expect, it } from "vitest";
import { watchingUntilIn } from "../care/watch-words-in";
import { costsNamedIn, unnamedCostIn } from "./cost-names";
import type { CashInputs } from "./model";

const cost = (label: string, unnamed: boolean, category: string | null) => ({
  key: `costs.${label}`,
  label,
  ...(unnamed ? { unnamed: true as const } : {}),
  category,
});
const inputs = (...costs: ReturnType<typeof cost>[]) => ({ costs }) as unknown as CashInputs;

describe("a cost with no name, in the reader's language", () => {
  it("is called by its category's own words, or a cost", () => {
    const [rent, none] = costsNamedIn(
      inputs(cost("Rent", true, "rent"), cost("A cost", true, null)),
      "hu-HU",
    ).costs;
    expect(rent!.label).toBe(unnamedCostIn("rent", "hu-HU"));
    expect(rent!.label).not.toBe("Rent");
    expect(none!.label).toBe("Még meg nem nevezett költség");
  });

  it("leaves a name the owner gave, an unknown category and English alone", () => {
    const given = inputs(cost("Kiln loan", false, "rent"), cost("Zebra", true, "zebra"));
    expect(costsNamedIn(given, "hu-HU").costs.map((c) => c.label)).toEqual(["Kiln loan", "Zebra"]);
    expect(costsNamedIn(given, "en")).toBe(given);
  });
});

describe("the watch's sentence on a screen", () => {
  it("is in the reader's language, and in English exactly the stored one", () => {
    expect(watchingUntilIn("2027-01-05T00:00:00Z", "hu-HU")).toContain("2027. jan. 5.");
    expect(watchingUntilIn("2027-01-05T00:00:00Z", "hu-HU")).not.toContain("watching");
    expect(watchingUntilIn("2027-01-05T00:00:00Z", "en")).toBe(
      "I'm watching until 5 Jan, and I propose nothing before then.",
    );
  });
});
