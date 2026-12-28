import { describe, expect, it } from "vitest";
import { BUNDLES, minePairs } from "../bundles/pairs";
import { ARCS_FIGURE, arcsFigure, arrange, crossings, holdsUp } from "./arcs";
import { rng } from "./maths";

const mined = (baskets: string[][]) => {
  const r = minePairs(
    baskets.map((items) => ({ items })),
    { ...BUNDLES, max_pairs: 500 },
  );
  if (r.status !== "mined") throw Error(r.status);
  return r.pairs.map((p) => ({ ...p, a_name: `the ${p.a}`, b_name: `the ${p.b}` }));
};
const times = (n: number, items: string[]) => Array.from({ length: n }, () => items);

describe("bought together", () => {
  it("worked by hand: 100 orders, a mug in 20, coffee in 25, both in 15", () => {
    // Chance alone: 20 × 25 ÷ 100 = 5 together. 15 is three times that.
    const f = arcsFigure(
      mined([
        ...times(15, ["mug", "coffee"]),
        ...times(5, ["mug"]),
        ...times(10, ["coffee"]),
        ...times(70, ["tea"]),
      ]),
    )!;
    expect(f.arcs).toEqual([{ a: 0, b: 1, together: 15, lift: 3 }]);
    expect(f.items.map((x) => [x.name, x.count]).sort()).toEqual([
      ["the coffee", 25],
      ["the mug", 20],
    ]);
  });

  it("a lucky run doesn't count, a real one does", () => {
    // 6 together where 3 were due happens by chance; 60 where 30 were due does not.
    expect(holdsUp({ together: 6, expected: 3 })).toBe(false);
    expect(holdsUp({ together: 60, expected: 30 })).toBe(true);
    expect(holdsUp({ together: 20, expected: 40 })).toBe(false);
  });

  it("orders filled at random show nothing, or next to nothing", () => {
    let shown = 0;
    for (let s = 1; s <= 20; s++) {
      const r = rng(s);
      const f = arcsFigure(
        mined(
          Array.from({ length: 400 }, () => {
            const got = "abcdefgh".split("").filter(() => r() < 0.12);
            return got.length > 0 ? got : ["z"];
          }),
        ),
      );
      if (f) shown++;
    }
    expect(shown).toBeLessThanOrEqual(3);
  });

  it("the best pair comes first and stands at the head, every arc from low place to high", () => {
    const f = arcsFigure(
      mined([
        ...times(20, ["a", "b"]),
        ...times(30, ["b", "c"]),
        ...times(20, ["c", "d"]),
        ...times(40, ["d"]),
        ...times(200, ["x"]),
      ]),
    )!;
    expect([f.arcs[0]!.a, f.arcs[0]!.b]).toEqual([0, 1]);
    for (const a of f.arcs) {
      expect(a.a).toBeLessThan(a.b);
      expect(a.lift).toBeLessThanOrEqual(f.arcs[0]!.lift);
    }
  });

  it("arranges so that arcs which need not cross don't", () => {
    expect(
      crossings([
        [0, 2],
        [1, 3],
      ]),
    ).toBe(1);
    expect(
      crossings([
        [0, 3],
        [1, 2],
      ]),
    ).toBe(0);
    const pairs = [
      ["a", "e"],
      ["b", "f"],
      ["c", "g"],
      ["d", "h"],
    ] as const;
    const order = arrange("abcdefgh".split(""), pairs);
    expect(crossings(pairs.map(([x, y]) => [order.indexOf(x), order.indexOf(y)] as const))).toBe(0);
    expect(new Set(order.slice(0, 2))).toEqual(new Set(["a", "e"]));
  });

  it("holds eight things and twelve arcs at most, and says nothing when no pair stands up", () => {
    const all = "abcdefghijkl".split("");
    const baskets = all.flatMap((x, i) =>
      all.slice(i + 1).flatMap((y) => times(3 + ((i * 7) % 5), [x, y])),
    );
    const f = arcsFigure(mined([...baskets, ...times(2000, ["z"])]))!;
    expect(f.items.length).toBeLessThanOrEqual(ARCS_FIGURE.max_items);
    expect(f.arcs.length).toBeLessThanOrEqual(ARCS_FIGURE.max_arcs);
    expect(arcsFigure([])).toBeNull();
  });
});
