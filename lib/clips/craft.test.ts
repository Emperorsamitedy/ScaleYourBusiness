// The rules of the craft, each with one video that keeps it and one that breaks
// it, on the server's side of the one shared file.

import { describe, expect, it } from "vitest";
import type { View, ViewItem } from "./craft";
import { CRAFT_RULES } from "./craft";

const clip = (more: Partial<ViewItem> = {}): ViewItem => ({
  ...{ id: "c1", kind: "clip", main: true, at: 0, dur: 2, in: 0, used: 2, file: 10, src: "f1" },
  ...more,
});
const view = (items: ViewItem[], more: Partial<View> = {}): View => ({
  ...{ w: 1080, h: 1920, limit: true, ceil: -1, waves: {} },
  ...more,
  items,
});
const rules = (v: View) => CRAFT_RULES.faults(v).map((f) => f.rule);
const words = (more: Partial<ViewItem> = {}): ViewItem => ({
  ...{ id: "t1", kind: "text", at: 0, dur: 2, text: "Baked at four" },
  ...{ box: { a: -0.1, b: 0.1, l: -0.3, r: 0.3 } },
  ...more,
});
/** Half a second of a voice, half of quiet, over and over: fifty values a second. */
const voice = Array.from({ length: 500 }, (_, i) => (i % 50 < 25 ? 0.6 : 0.01));

describe("each rule, kept and broken", () => {
  it("no shot shorter than three frames", () => {
    expect(rules(view([clip({ dur: 0.1, used: 0.1 })]))).toEqual([]);
    expect(rules(view([clip({ dur: 0.066, used: 0.066 })]))).toEqual(["short"]);
  });
  it("nothing outside its file", () => {
    expect(rules(view([clip({ in: 8 })]))).toEqual([]);
    expect(rules(view([clip({ in: 8.5 })]))).toEqual(["file"]);
  });
  it("words stay long enough to be read", () => {
    expect(rules(view([words()]))).toEqual([]);
    expect(rules(view([words({ dur: 0.5 })]))).toEqual(["read"]);
  });
  it("words stay clear of the apps' buttons", () => {
    expect(rules(view([words({ box: { a: 0.1, b: 0.28, l: -0.3, r: 0.3 } })]))).toEqual([]);
    expect(rules(view([words({ box: { a: 0.3, b: 0.42, l: -0.3, r: 0.3 } })]))).toEqual(["cover"]);
    // A wide video has no such buttons over it.
    const wide = { w: 1920, h: 1080 };
    expect(rules(view([words({ box: { a: 0.3, b: 0.42, l: -0.3, r: 0.3 } })], wide))).toEqual([]);
  });
  it("a product keeps its colour", () => {
    const shot = (grade: Record<string, unknown>) => clip({ product: true, grade: [grade] });
    expect(rules(view([shot({ sat: 1.1 })]))).toEqual([]);
    expect(rules(view([shot({ sat: 1.6 })]))).toEqual(["product"]);
    expect(rules(view([shot({ hue: 20 })]))).toEqual(["product"]);
    expect(rules(view([clip({ grade: [{ sat: 1.6 }] })]))).toEqual([]);
  });
  it("no cut inside a word", () => {
    const said = (end: number) =>
      view([clip({ talks: true, dur: end, used: end })], { waves: { f1: voice } });
    expect(rules(said(2.75))).toEqual([]);
    expect(rules(said(3.24))).toEqual(["word"]);
    expect(CRAFT_RULES.faults(said(3.24))[0]!.say).toMatch(/nearest gap between words is at/);
  });
  it("the whole never peaks over -1", () => {
    expect(rules(view([clip()]))).toEqual([]);
    expect(rules(view([clip()], { limit: false }))).toEqual(["peak"]);
    expect(rules(view([clip()], { ceil: 0 }))).toEqual(["peak"]);
  });
});

describe("speech that was joined", () => {
  const two = (from: number) =>
    view(
      [
        clip({ talks: true, dur: 0.75, used: 0.75 }),
        clip({ id: "c2", talks: true, at: 0.75, in: from, dur: 0.75, used: 0.75 }),
      ],
      { waves: { f1: voice } },
    );
  it("is marked when words were taken out between", () => {
    expect(CRAFT_RULES.joined(two(2))).toEqual([{ id: "c2", t: 0.75 }]);
  });
  it("is not, when only a pause was", () => {
    expect(CRAFT_RULES.joined(two(0.96))).toEqual([]);
  });
});

describe("the numbers Lex works to", () => {
  it("are measured from the shots", () => {
    const n = CRAFT_RULES.numbers(
      view([
        clip({ dur: 1 }),
        clip({ id: "c2", at: 1, dur: 3 }),
        clip({ id: "c3", at: 4, dur: 2 }),
      ]),
    );
    expect(n).toMatchObject({
      ...{ length: 6, shots: 3, cuts_a_minute: 20, first_change: 1, middle_shot: 2, hard_cuts: 1 },
    });
  });
});
