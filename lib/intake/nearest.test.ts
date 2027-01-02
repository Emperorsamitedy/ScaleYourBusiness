import { describe, expect, it } from "vitest";
import { nearestNote } from "../core/own-words";
import { nearestSent, nearestStep, wordsGoTo } from "./nearest";
import { takesNearestAt } from "./closed-lists";
import { nearestLine, nearestShown } from "./nearest-view";

const OFFERED = ["beauty", "retail", "food", "other", "unsure"];
const record = (codes: string[], says: Parameters<typeof nearestNote>[0], words: string) => ({
  field_key: "k_nearest",
  status: says === "none" ? "not_applicable" : says === "owner" ? "answered" : "inferred",
  value: says === "none" ? null : { code: codes[0] },
  source: { kind: says === "owner" || says === "none" ? "owner_input" : "inferred" },
  note: nearestNote(says, words),
});
const step = (
  words: string | null,
  was: ReturnType<typeof record> | undefined,
  codes: string[] | null,
  ticked: string[] = [],
  several = false,
) => nearestStep(words, ticked, OFFERED, was, codes && { codes, near: "same_kind" }, several);

describe("what becomes of a nearest when its answer is written (data-model §3.4)", () => {
  it("is written from what was sent, with the question's own options only", () => {
    expect(step("dog grooming", undefined, ["beauty"])).toEqual({
      do: "write",
      read: { codes: ["beauty"], near: "same_kind" },
    });
    // No option of this question, "other" and "not sure" are near to nothing.
    for (const code of ["made_up", "other", "unsure"]) {
      expect(step("dog grooming", undefined, [code]), code).toEqual({ do: "keep" });
    }
  });

  it("is one option for one answer, and never one that is ticked already", () => {
    expect(step("x", undefined, ["beauty", "food"])).toMatchObject({ read: { codes: ["beauty"] } });
    expect(step("x", undefined, ["beauty", "food"], ["beauty"], true)).toMatchObject({
      read: { codes: ["food"] },
    });
  });

  it("goes with the words it was read from", () => {
    const was = record(["beauty"], "same_kind", "dog grooming");
    expect(step("boat repairs", was, null)).toEqual({ do: "retire" });
    expect(step(null, was, null)).toEqual({ do: "retire" });
    expect(step("dog grooming", was, null)).toEqual({ do: "keep" });
  });

  it("never replaces what the owner said about the same words, and does for others", () => {
    for (const says of ["owner", "none"] as const) {
      const was = record(["food"], says, "dog grooming");
      expect(step("dog grooming", was, ["beauty"]), says).toEqual({ do: "keep" });
      expect(step("boat repairs", was, ["retail"]), says).toMatchObject({ do: "write" });
    }
  });
});

describe("a nearest as it is sent", () => {
  it("travels on the words, and is nothing when it has another shape", () => {
    const words = { code: "other", label_raw: "dog grooming" };
    const nearest = { codes: ["beauty"], near: "loosely" };
    expect(nearestSent({ ...words, nearest })).toEqual(nearest);
    expect(nearestSent(["food", { ...words, nearest }])).toEqual(nearest);
    expect(nearestSent(words)).toBeNull();
    expect(nearestSent({ code: "food", nearest })).toBeNull();
    expect(nearestSent({ ...words, nearest: { codes: ["beauty"], near: "very" } })).toBeNull();
  });
});

describe("the question that asks for the words of an Other", () => {
  const choice = { writes_to: "identity.sells", input: { type: "multi_select" } };
  const twin = { writes_to: "identity.sells_other", input: { type: "text" } };
  const now = (value: unknown) => () => ({ status: "answered", value });
  it("answers the choice while that holds a bare one", () => {
    const into = wordsGoTo(twin, [choice, twin], now([{ code: "food" }, { code: "other" }]));
    expect(into?.question).toBe(choice);
    expect(into?.value("bike tours")).toEqual([
      { code: "food" },
      { code: "other", label_raw: "bike tours" },
    ]);
  });
  it("is left alone when it doesn't, and so is any other question", () => {
    expect(wordsGoTo(twin, [choice, twin], now([{ code: "food" }]))).toBeNull();
    expect(
      wordsGoTo({ ...twin, writes_to: "identity.about" }, [choice], now([{ code: "other" }])),
    ).toBeNull();
  });
});

describe("what the screens say of it", () => {
  const words = { value: { code: "other", label_raw: "dog grooming" }, status: "answered" };
  const say = (near: ReturnType<typeof record>) =>
    nearestShown("k", { k: words, k_nearest: near }, (c) => `<${c}>`);
  it("names the option under the words, and whether the owner said so", () => {
    expect(say(record(["beauty"], "same_kind", "dog grooming"))).toEqual({
      ...{ key: "k", words: "dog grooming", codes: ["beauty"], text: "<beauty>" },
      basis: "nearest",
    });
    expect(say(record(["beauty"], "owner", "dog grooming"))?.basis).toBe("confirmed");
  });
  it("offers the list where nothing is chosen, and only where it can be said", () => {
    const facts = { k: words, k_nearest: record([], "none", "dog grooming") };
    const open = { key: "k", words: "dog grooming", codes: [], text: "", basis: "open" };
    expect(nearestLine("k", facts, String, true)).toEqual(open);
    expect(nearestLine("k", { k: words }, String, true)).toEqual(open);
    expect(nearestLine("k", { k: words }, String, false)).toBeNull();
    const picked = { k: { value: { code: "food" }, status: "answered" } };
    expect(nearestLine("k", picked, String, true)).toBeNull();
    const near = { k: words, k_nearest: record(["beauty"], "same_kind", "dog grooming") };
    expect(nearestLine("k", near, String, true)?.basis).toBe("nearest");
  });
  it("knows by a fact's key whether its list takes one", () => {
    const id = "0b6f2c1e-7a4d-4e8b-9c3f-2d1a5e6f7a8b";
    for (const key of ["legal.entity_type", "identity.sells", `costs.${id}.category`]) {
      expect(takesNearestAt(key), key).toBe(true);
    }
    for (const key of ["identity.legal_name", `offers.${id}.kind`, `costs.${id}.cadence`]) {
      expect(takesNearestAt(key), key).toBe(false);
    }
  });
  it("says nothing once the owner said none is close, or the words moved on", () => {
    expect(say(record([], "none", "dog grooming"))).toBeNull();
    expect(say(record(["beauty"], "same_kind", "boat repairs"))).toBeNull();
    expect(nearestShown("k", { k: { value: { code: "food" }, status: "answered" } }, String)).toBe(
      null,
    );
  });
});
