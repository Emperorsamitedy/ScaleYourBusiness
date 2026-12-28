// Who is worth writing to today: each reason with somebody who is, and somebody who isn't.

import { describe, expect, it } from "vitest";
import type { BusinessRhythm, Person } from "./rhythm";
import {
  RHYTHM,
  businessRhythm,
  cutToDay,
  isProblem,
  ownGap,
  quantile,
  rank,
  secondVisits,
  whyToday,
} from "./rhythm";

const TODAY = "2026-12-28";
const ago = (n: number) =>
  new Date(Date.parse(`${TODAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const person = (id: string, daysAgo: number[], over: Partial<Person> = {}): Person => ({
  id,
  days: daysAgo.map(ago),
  visits: daysAgo.length,
  best: false,
  righted_on: null,
  thanked_on: null,
  ...over,
});
const none: BusinessRhythm = { gap: null, gap_people: 0, second: null, second_people: 0 };
const known: BusinessRhythm = { gap: 30, gap_people: 25, second: 28, second_people: 25 };

describe("the rhythm", () => {
  it("is the middle gap from three visits on, and unknown below that", () => {
    expect(ownGap([ago(60), ago(50), ago(20)])).toBe(20);
    expect(ownGap([ago(60), ago(50)])).toBeNull();
  });
  it("the business lends one only once enough customers have their own", () => {
    const some = (n: number) => Array.from({ length: n }, (_, i) => person(`p${i}`, [80, 50, 20]));
    expect(businessRhythm(some(RHYTHM.min_people)).gap).toBe(30);
    expect(businessRhythm(some(RHYTHM.min_people - 1)).gap).toBeNull();
  });
  it("a second visit counts only where the whole history is dated", () => {
    const partial = Array.from({ length: 30 }, (_, i) => person(`p${i}`, [50, 20], { visits: 7 }));
    expect(businessRhythm(partial).second_people).toBe(0);
    expect(businessRhythm(partial).second).toBeNull();
  });
  it("quantile holds at the ends and for nothing", () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([4], 0.75)).toBe(4);
    expect(quantile([0, 10], 0.75)).toBe(7.5);
  });
});

describe("late", () => {
  it("twice their own gap, whatever the business's is", () => {
    const p = person("a", [90, 75, 60, 45]);
    expect(whyToday(p, known, TODAY)).toEqual({ reason: "late", days: 45, usual: 15, own: true });
    expect(whyToday(person("a", [75, 60, 45, 30]), known, TODAY)).toBeNull();
  });
  it("never within two weeks, however often they come", () => {
    expect(whyToday(person("a", [16, 15, 14]), known, TODAY)).toBeNull();
    expect(whyToday(person("a", [17, 16, 15]), known, TODAY)?.reason).toBe("late");
  });
  it("past four times the gap they are the win-back's", () => {
    expect(whyToday(person("a", [150, 135, 120]), known, TODAY)).toBeNull();
  });
  it("two visits lean on the business's rhythm, and nothing is guessed without one", () => {
    const p = person("a", [100, 70]);
    expect(whyToday(p, known, TODAY)).toMatchObject({ reason: "late", usual: 30, own: false });
    expect(whyToday(p, none, TODAY)).toBeNull();
  });
  it("one dated visit of unknown number is neither late nor a first", () => {
    expect(whyToday(person("a", [70], { visits: null }), known, TODAY)).toBeNull();
  });
});

describe("the second visit", () => {
  it("once most would have come again, and not before", () => {
    expect(whyToday(person("a", [40]), known, TODAY)).toEqual({
      reason: "second",
      days: 40,
      usual: 28,
    });
    expect(whyToday(person("a", [28]), known, TODAY)).toBeNull();
    expect(whyToday(person("a", [40]), none, TODAY)).toBeNull();
    expect(whyToday(person("a", [200]), known, TODAY)).toBeNull();
  });
});

describe("put right, and thanks", () => {
  it("a few days after the answer, up to a month", () => {
    const at = (n: number) => person("a", [5], { righted_on: ago(n) });
    expect(whyToday(at(3), none, TODAY)).toEqual({ reason: "righted", days: 3 });
    expect(whyToday(at(2), none, TODAY)).toBeNull();
    expect(whyToday(at(31), none, TODAY)).toBeNull();
  });
  it("one of the best, still coming, not thanked in a year", () => {
    const p = (over: Partial<Person> = {}) => person("a", [50, 30, 10], { best: true, ...over });
    expect(whyToday(p(), known, TODAY)).toEqual({ reason: "thanks", visits: 3 });
    expect(whyToday(p({ thanked_on: ago(100) }), known, TODAY)).toBeNull();
    expect(whyToday(p({ thanked_on: ago(365) }), known, TODAY)?.reason).toBe("thanks");
    expect(whyToday(p({ best: false }), known, TODAY)).toBeNull();
  });
});

describe("the day's list", () => {
  it("puts a problem first, one reason each, and stays short", () => {
    const many = [
      ...Array.from({ length: 6 }, (_, i) => person(`t${i}`, [50, 30, 10], { best: true })),
      ...Array.from({ length: 15 }, (_, i) => person(`l${i}`, [90, 75, 60, 40 + i])),
      person("r", [90, 75, 60, 45], { righted_on: ago(4) }),
    ];
    const ranked = rank(many, known, TODAY);
    expect(ranked[0]).toMatchObject({ id: "r", why: { reason: "righted" } });
    expect(new Set(ranked.map((x) => x.id)).size).toBe(ranked.length);
    const cut = cutToDay(ranked);
    expect(cut).toHaveLength(RHYTHM.per_day);
    const thanks = cutToDay(rank(many.slice(0, 6), known, TODAY));
    expect(thanks).toHaveLength(RHYTHM.thanks.per_day);
  });
  it("counts second visits among those who had the time, or says nothing", () => {
    const people = [
      ...Array.from({ length: 21 }, (_, i) => person(`b${i}`, [120, 100])),
      ...Array.from({ length: 19 }, (_, i) => person(`o${i}`, [120])),
      person("fresh", [3]),
    ];
    expect(secondVisits(people, businessRhythm(people), TODAY)).toEqual({ came: 21, of: 40 });
    expect(secondVisits(people.slice(0, 5), businessRhythm(people.slice(0, 5)), TODAY)).toBeNull();
  });
});

describe("a problem in seven languages", () => {
  it.each([
    "The mug arrived broken",
    "Hibás terméket kaptam",
    "Die Lieferung war beschädigt",
    "Quiero un reembolso",
    "Le colis est endommagé",
    "Чашка пришла сломанной",
    "杯子收到时坏了",
  ])("%s", (text) => expect(isProblem(text)).toBe(true));
  it.each([
    "What time do you open on Sunday?",
    "Are you open late on Friday?",
    "¿Abren por la tarde?",
    "Mikor vannak nyitva?",
    "请问几点开门？",
  ])("not: %s", (text) => expect(isProblem(text)).toBe(false));
});
