// One thing put on, or taken off, an answer that holds several (TASKS-TEDI 183).

import { describe, expect, it } from "vitest";
import { detectByRules } from "./intent";
import {
  listsMeant,
  nearestTogether,
  parseListPhrase,
  thingsSaid,
  withThings,
  withoutThings,
} from "./list-change";

const own = (label_raw: string) => ({ code: "other", label_raw });
const LABELS: Record<string, string> = {
  services: "services",
  software: "software",
  bar: "food and drink",
};
const named = (words: string) =>
  Object.keys(LABELS).find((c) => LABELS[c] === words.toLowerCase()) ?? null;

describe("the sentence", () => {
  it("names the list, what goes on it and what comes off it", () => {
    const add = { list: "add", value: "gift boxes" };
    expect(parseListPhrase("We also sell gift boxes, add that")).toMatchObject(add);
    expect(parseListPhrase("Add gift boxes to what we sell")).toMatchObject(add);
    expect(parseListPhrase("Remove gift boxes from what we sell.")).toMatchObject({
      ...add,
      list: "remove",
    });
    expect(detectByRules("We also sell gift boxes, add that").change).toMatchObject({
      kind: "fact_value",
      params: add,
    });
  });

  it("is nobody's list when it names none", () => {
    for (const text of [
      "We also sell gift boxes",
      "Add a post to the calendar",
      "Add 20 to the price",
      "Take the sign off the door",
      "We also sell gift boxes, add that to the newsletter",
      "We also sell gift boxes, add that to my website",
      "We no longer sell candles, remove them from the website",
      "Put a discount on what we sell",
      "Add VAT to what we sell",
      "Take 10% off what we sell",
      // Something to make or a charge, and no place to put on the list.
      "Add a story about the new cake to our marketing platforms",
      "Add a post to our marketing platforms",
      "Add our summer offer to our support channels",
      "Add a 5% fee to how customers pay",
      "Remove the post from our marketing platforms",
    ])
      expect(parseListPhrase(text), text).toBeNull();
    for (const text of [
      "Add Nextdoor to our marketing platforms",
      "Add photo prints to what we sell",
    ])
      expect(parseListPhrase(text), text).toMatchObject({ list: "add" });
    expect(detectByRules("Add a post to our marketing platforms")).toMatchObject({ final: false });
    const said = "We also sell gift boxes, add that to the newsletter";
    expect(detectByRules(said)).toMatchObject({ final: false });
  });

  it("keeps posts and prices off the lists of places only", () => {
    for (const [text, list, value] of [
      ["Add photos to what we sell", "add", "photos"],
      ["Add wedding videos to what we sell", "add", "wedding videos"],
      ["Remove videos from what we sell", "remove", "videos"],
      ["Add tax advice to what we sell", "add", "tax advice"],
      ["Add cash on delivery to how customers pay", "add", "cash on delivery"],
      ["Remove cash on delivery from how customers pay", "remove", "cash on delivery"],
    ])
      expect(parseListPhrase(text!), text).toMatchObject({ list, value });
    for (const text of [
      "Add photos to our marketing platforms",
      "Add a sale to our marketing platforms",
      "Add free delivery to our support channels",
      "Add a discount to what we sell",
      "Add shipping costs to how customers pay",
    ])
      expect(parseListPhrase(text), text).toBeNull();
  });

  it("is that list when it is named after all", () => {
    for (const [text, list] of [
      ["We also sell gift boxes, add that to what we sell", "add"],
      ["We no longer sell candles, remove them from what we sell", "remove"],
      ["We no longer sell candles, take them off", "remove"],
    ])
      expect(parseListPhrase(text!), text).toMatchObject({ list, subject: "what we sell" });
  });

  it("means the list its words are about, and none for words in every question", () => {
    expect(listsMeant("what we sell").lists.map((l) => l.key)).toContain("identity.sells");
    expect(listsMeant("the list").lists).toEqual([]);
  });
});

describe("the thing", () => {
  it("is an option by its name, else the owner's own words, whole", () => {
    expect(thingsSaid("services", named)).toEqual({ codes: ["services"], words: null });
    expect(thingsSaid("services and gift boxes", named)).toEqual({
      codes: ["services"],
      words: "gift boxes",
    });
    expect(thingsSaid("bed and breakfast", named)).toEqual({
      codes: [],
      words: "bed and breakfast",
    });
  });

  it("goes on beside what is there, each own thing an item of its own", () => {
    const now = [{ code: "services" }, own("candles")];
    expect(withThings(now, [], "gift boxes")).toEqual([...now, own("gift boxes")]);
    expect(withThings(now, ["software"], null)).toEqual([...now, { code: "software" }]);
    expect(withThings([{ code: "none" }], ["software"], null)).toEqual([{ code: "software" }]);
    expect(withThings([{ code: "none_yet" }], ["software"], null)).toEqual([{ code: "software" }]);
    expect(withThings(now, ["none_yet"], null)).toEqual([{ code: "none_yet" }]);
    expect(withThings(now, ["services"], null)).toBeNull();
    expect(withThings(now, [], "Candles")).toBeNull();
  });

  it("comes off by its name alone, and nothing else with it", () => {
    const now = [{ code: "services" }, own("candles"), own("cards, gift boxes")];
    expect(withoutThings(now, "candles", named)).toEqual([now[0], now[2]]);
    expect(withoutThings(now, "gift boxes", named)).toEqual([now[0], now[1], own("cards")]);
    expect(withoutThings(now, "services", named)).toEqual([now[1], now[2]]);
    expect(withoutThings(now, "services and candles", named)).toEqual([now[2]]);
    expect(withoutThings(now, "soap", named)).toBeNull();
    expect(withoutThings(now, "services and soap", named)).toBeNull();
  });
});

describe("what the words are nearest to", () => {
  it("is what was near and what the new words are near to, no surer than the less sure", () => {
    const a = { codes: ["services"], near: "same_kind" as const };
    const b = { codes: ["software", "services"], near: "loosely" as const };
    expect(nearestTogether(a, b)).toEqual({ codes: ["services", "software"], near: "loosely" });
    expect(nearestTogether(a, null)).toEqual(a);
    expect(nearestTogether(null, null)).toBeNull();
  });
});
