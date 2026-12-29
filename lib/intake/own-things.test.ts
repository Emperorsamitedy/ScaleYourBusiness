// TASKS-TEDI 154: words typed under a choice among the person's own things.
// "All of them" is an answer in every language, a near name is that thing, and
// anything else is left to the reader. No database, no model.

import { describe, expect, it } from "vitest";
import { ALL_CODE } from "../core/enum-value";
import type { InputSpec } from "../interviewer/harness/answers";
import { coerceParsedValue } from "../parser/coerce";
import { namedOptions, ownStep } from "./own-answer";
import { saysAll, thingsMeant } from "./own-things";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";

const EACH = { code: ALL_CODE, label: "All of them equally" };
const named = (...labels: string[]) => [
  ...labels.map((label, i) => ({ code: `id-${i + 1}`, label })),
  EACH,
];
const SHOP = named("Ceramic mug", "Travel mug", "Oak lamp");
const one = (words: string, options = SHOP) => thingsMeant("single_select", words, options);

describe("all of them", () => {
  it("is an answer in the person's own words, in all seven languages", () => {
    for (const said of [
      "i want all of them to grow because they all sell well",
      "I'd like to grow all my products",
      "Ich möchte alle wachsen lassen",
      "quiero que crezcan todos",
      "je veux tous les développer",
      "szeretném, ha mindegyik nőne",
      "хочу развивать все",
      "我想让所有产品都增长",
      "I want to grow all",
      "all of them, and fast",
      "all of my products",
      "I can't choose, all three",
    ]) {
      expect(one(said), said).toEqual([ALL_CODE]);
    }
  });

  it("said by itself needs no reading, and its own tile's words are it", () => {
    for (const said of ["All of them!", "alle", "todos", "Tous", "mindegyik", "все", "全部"]) {
      expect(saysAll(said), said).toBe(true);
      expect(namedOptions("single_select", said, SHOP), said).toEqual([ALL_CODE]);
    }
    for (const m of [de, en, es, fr, hu, ru, zh]) {
      const { all, allAlike } = m.intake.question;
      expect(saysAll(all), all).toBe(true);
      expect(saysAll(allAlike) || one(allAlike)?.[0] === ALL_CODE, allAlike).toBe(true);
    }
  });

  it("is not 'all but one', 'not all', or a thing named beside it", () => {
    for (const said of [
      "all of them except the lamp",
      "not all of them",
      "all of them, but mostly the mugs",
      "everything that goes with the oak lamp",
      "alle außer der Lampe",
      "sobre todo las tazas",
      "mindegyik, kivéve a lámpát",
      "все, кроме лампы",
      "除了灯，全部",
      "every item we have, starting with the mugs",
      "almost all of them",
      "fast alle",
      "nothing at all",
      "never mind",
      "lo que se vende todo el año",
      "мне все равно",
      "几乎全部",
    ]) {
      expect(one(said), said).toBeNull();
    }
  });

  it("a word that is in every name names none of them", () => {
    const numbered = named("Product 1", "Product 2", "Product 3");
    expect(one("i want all my products to grow", numbered)).toEqual([ALL_CODE]);
    expect(one("all my products, product 2 first", numbered)).toBeNull();
    expect(one("所有陶瓷杯都要", named("陶瓷马克杯", "台灯"))).toBeNull();
  });

  it("is no answer on a list of ours, nor where there is only one thing", () => {
    const ours = [{ code: "customer_pays", label: "Customer pays" }];
    expect(namedOptions("single_select", "all of them", ours)).toBeNull();
    expect(thingsMeant("single_select", "all of them", [SHOP[0]!])).toBeNull();
  });

  it("'both' is all of two things, never of three", () => {
    expect(one("both of them", named("Mug", "Lamp"))).toEqual([ALL_CODE]);
    expect(one("mindkettőt", named("Bögre", "Lámpa"))).toEqual([ALL_CODE]);
    expect(one("both of them")).toBeNull();
  });
});

describe("a name that is nearly right", () => {
  it("is that thing: a typo, a part of it, an ending or a small word around it", () => {
    expect(one("cermic mug")).toEqual(["id-1"]);
    expect(one("the travle mug")).toEqual(["id-2"]);
    expect(one("Lamp")).toEqual(["id-3"]);
    expect(one("lamps")).toEqual(["id-3"]);
    expect(one("a bögréket", named("Bögre", "Lámpa"))).toEqual(["id-1"]);
    expect(one("马克杯", named("陶瓷马克杯", "台灯"))).toEqual(["id-1"]);
  });

  it("is that thing when its name stands inside a longer reply, and it alone", () => {
    expect(one("i want the ceramic mug to grow, it is our best")).toEqual(["id-1"]);
    expect(one("el bolso, lo piden mucho", named("Bolso", "Taza"))).toEqual(["id-1"]);
    expect(one("我最想推陶瓷马克杯", named("陶瓷马克杯", "台灯"))).toEqual(["id-1"]);
    for (const said of [
      "the ceramic mug and the oak lamp",
      "the ceramic mug and the travel one",
      "anything instead of the ceramic mug",
      "what goes with a mug",
    ]) {
      expect(one(said), said).toBeNull();
    }
  });

  it("in Chinese, is not the thing a reply leaves out, though a name may hold 'not'", () => {
    expect(one("除了陶瓷马克杯", named("陶瓷马克杯", "台灯"))).toBeNull();
    expect(one("陶瓷马克杯和台灯", named("陶瓷马克杯", "台灯", "花瓶"))).toBeNull();
    expect(one("我选不锈钢杯", named("不锈钢杯", "台灯"))).toEqual(["id-1"]);
  });

  it("is the whole name before a part of a longer one", () => {
    expect(one("candels", named("Candle holder", "Candle"))).toEqual(["id-2"]);
  });

  it("is nothing when several fit, a number differs, or it is another word", () => {
    for (const [said, options] of [
      ["mug", SHOP],
      ["size 11", named("Size 10", "Size 12")],
      ["the vase", SHOP],
      ["cup", named("Cap", "Lamp")],
      ["not the oak lamp", SHOP],
      ["the", SHOP],
    ] as const) {
      expect(one(said, options), said).toBeNull();
    }
  });

  it("several, with commas, where several can be picked: each has to fit", () => {
    expect(thingsMeant("multi_select", "cermic mug, lamp", SHOP)).toEqual(["id-1", "id-3"]);
    expect(thingsMeant("multi_select", "cermic mug, vase", SHOP)).toBeNull();
    expect(one("cermic mug, lamp")).toBeNull();
  });
});

describe("what is stored", () => {
  const codes = SHOP.map((o) => o.code);
  const take = (type: InputSpec["type"], wire: unknown, from = codes) =>
    coerceParsedValue({ type, vocabulary_id: "__offers__" }, wire, from, "EUR");

  it("one answer: 'all of them' itself, which is no thing's id", () => {
    expect(take("single_select", ALL_CODE)).toEqual({ ok: true, value: { code: ALL_CODE } });
    expect(take("single_select", ALL_CODE, ["id-1"])).toMatchObject({ code: "unknown_option" });
  });

  it("several: each thing's own id, with the person's words beside them", () => {
    const own = { code: "other", label_raw: "and the gift sets" };
    expect(take("multi_select", ["id-2", ALL_CODE, own])).toEqual({
      ok: true,
      value: [{ code: "id-1" }, { code: "id-2" }, { code: "id-3" }, own],
    });
    expect(take("multi_select", ["id-2"])).toEqual({ ok: true, value: [{ code: "id-2" }] });
  });

  it("Next sends 'all of them' at once, and has anything longer read first", () => {
    const state = (text: string) => ({
      ...{ type: "single_select", text, offered: SHOP, picked: [] },
      ...{ takesUnknown: true, ownWords: true, canLookUp: false, decidesNext: false },
    });
    expect(ownStep(state("all of them"), null)).toEqual({
      ...{ do: "send", codes: [ALL_CODE], words: null },
    });
    expect(ownStep(state("cermic mug"), null)).toEqual({ do: "read", words: "cermic mug" });
  });
});
