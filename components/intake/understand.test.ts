// TASKS-TEDI 45: a reading put back in the box, and the interview's reader
// asked for it. The server is stood in for; nothing is called.

import { afterEach, describe, expect, it, vi } from "vitest";
import { readFormFigure } from "@/lib/intake/amount-input";
import { readTypedDate } from "@/lib/intake/typed-date";
import { partialDate } from "@/lib/i18n/format";
import { LOCALES } from "@/lib/i18n/locales";
import { trFor } from "@/lib/i18n/server-tr";
import type { EntityField } from "@/lib/intake/types";
import {
  cellDecimal,
  cellsOf,
  clearedCell,
  figureWire,
  ownCell,
  storedCell,
  wireOf,
} from "./controls/EntityList";
import {
  filledFrom,
  filledNow,
  offerOf,
  ownOutcome,
  ownReadFrom,
  unclearKey,
  understand,
  withNearest,
} from "./understand";

const EUR = { currency: "EUR", locale: "en" as const };
afterEach(() => vi.unstubAllGlobals());

describe("what is said of a figure that couldn't be read", () => {
  it("is what is wrong with it, in every language", () => {
    for (const locale of LOCALES) {
      const say = trFor(locale, "intake");
      const lines = [
        ...(["range", "other_period", "condition"] as const).map((why) =>
          say(unclearKey({ kind: "not_clear", why })),
        ),
        say(unclearKey({ kind: "not_clear" })),
        say(unclearKey({ kind: "unread" })),
      ];
      expect(new Set(lines).size, locale).toBe(5);
      expect(lines.join(" "), locale).not.toContain("amount.");
    }
  });

  it("never blames the words when nobody read them", () => {
    expect(unclearKey({ kind: "unread" })).toBe("amount.unread");
    expect(unclearKey({ kind: "not_clear" })).toBe("amount.unreadable");
  });
});

describe("a reading as the box's own text", () => {
  it("is what the box reads back as the same value, in every language", () => {
    for (const locale of LOCALES) {
      const money = filledFrom(
        { kind: "amount", decimal: "2500.5", currency: null, estimate: false },
        "two and a half grand",
        { currency: "EUR", locale },
      );
      expect(readFormFigure(money?.text ?? "", "EUR", locale), locale).toEqual({
        kind: "value",
        decimal: "2500.5",
      });
      const date = filledFrom({ kind: "date", date: "2021-04", estimate: false }, "spring", {
        currency: "EUR",
        locale,
      });
      expect(readTypedDate(date?.text ?? "", { today: "2026-12-25", locale }), locale).toEqual({
        kind: "value",
        date: "2021-04",
        others: [],
      });
    }
  });

  it("says the value in the currency that was named, or the box's", () => {
    const said = (currency: string | null) =>
      filledFrom({ kind: "amount", decimal: "2500", currency, estimate: true }, "x", EUR);
    expect(said(null)).toMatchObject({ value: "€2,500", currency: null, estimate: true });
    expect(said("HUF")).toMatchObject({ value: "2,500 HUF", currency: "HUF" });
  });

  it("is said in a sentence that ends once, though a Hungarian or Russian date ends in a point", () => {
    const sentences = ["readBack", "readBackRow", "readBackSave", "readAs", "needsDay", "notDate"];
    for (const locale of LOCALES) {
      const tr = trFor(locale, "intake");
      const value = partialDate("2026-12-23", locale);
      for (const key of sentences) {
        const words = tr(`typed.${key}`, { said: "dec 23", value, example: value });
        expect(words, `${locale} ${key}`).toContain(value);
        expect(words, `${locale} ${key}`).not.toContain("..");
      }
    }
  });

  it("puts nothing in the box for 'not clear' or 'not sure'", () => {
    expect(filledFrom({ kind: "not_clear" }, "x", EUR)).toBeNull();
    expect(filledFrom({ kind: "unknown" }, "x", EUR)).toBeNull();
  });
});

describe("asking for a reading", () => {
  it("asks once for the same words, and never for 'not sure' or 'n/a'", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ kind: "number", decimal: "12", estimate: false }),
    );
    vi.stubGlobal("fetch", fetcher);
    expect(await understand("q1", null, "a dozen")).toMatchObject({ decimal: "12" });
    expect(await understand("q1", null, "a dozen")).toMatchObject({ decimal: "12" });
    expect(await understand("q1", null, "nem tudom")).toEqual({ kind: "unknown" });
    expect(await understand("q1", null, "n/a")).toEqual({ kind: "not_clear" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("is unread when the server refuses, fails or answers something else, and is asked again", async () => {
    const replies: (() => Promise<Response>)[] = [
      async () => Response.json({ error: "no" }, { status: 500 }),
      async () => Response.json({ kind: "surprise" }),
      async () => {
        throw new Error("offline");
      },
    ];
    for (const reply of replies) {
      vi.stubGlobal("fetch", reply);
      expect(await understand("q2", null, "a few")).toEqual({ kind: "unread" });
    }
    vi.stubGlobal("fetch", async () => Response.json({ kind: "unread" }));
    expect(await understand("q2", null, "a few")).toEqual({ kind: "unread" });
    vi.stubGlobal("fetch", async () => Response.json({ kind: "not_clear" }));
    expect(await understand("q2", null, "a few")).toEqual({ kind: "not_clear" });
  });
});

describe("a figure in a table's row", () => {
  const price = { input_type: "money", currency: "EUR" } as const;
  it("is its decimal, 0 for free", () => {
    expect(cellDecimal(price, "24.50", undefined, "en")).toBe("24.5");
    expect(cellDecimal(price, "free", undefined, "en")).toBe("0");
    expect(cellDecimal(price, "4 090 Ft", "HUF", "hu-HU")).toBe("4090");
  });
  it("goes as an estimate when it was read from hedged words, until the box is changed", () => {
    const units = { key: "volume_period", input_type: "number", currency: "EUR" } as EntityField;
    const mark = `volume_period\u0000estimate`;
    expect(figureWire(units, { volume_period: "40", [mark]: "40" }, "en")).toEqual({
      cell: 40,
      estimate: true,
    });
    expect(figureWire(units, { volume_period: "45", [mark]: "40" }, "en")).toBe(45);
    expect(figureWire(units, { volume_period: "40" }, "en")).toBe(40);
    expect(figureWire(units, { volume_period: "about 40" }, "en")).toBeNull();
    expect(figureWire(units, {}, "en")).toBeUndefined();
  });
  it("is left out when empty or 'not sure', and unsettled when it can't be read", () => {
    expect(cellDecimal(price, " ", undefined, "en")).toBeUndefined();
    expect(cellDecimal(price, "not sure", undefined, "en")).toBeUndefined();
    expect(cellDecimal(price, "about ten", undefined, "en")).toBeNull();
    expect(cellDecimal(price, "1.200", undefined, "de-DE")).toBeNull();
  });
});

describe("an answer on file, back in its boxes (TASKS-TEDI 73)", () => {
  const price = { key: "price", input_type: "money", currency: "EUR" } as unknown as EntityField;
  it("sends back the same figure when nothing was changed, in every language", () => {
    const wire = { amount_major: "1234.5", currency: "EUR" };
    for (const locale of LOCALES) {
      const text = filledNow("money", wire, false, { currency: "EUR", locale })?.text ?? "";
      expect(readFormFigure(text, "EUR", locale), locale).toEqual({
        kind: "value",
        decimal: "1234.5",
      });
      const row = cellsOf({ id: "r", cells: { price: wire } }, [price], locale);
      expect(figureWire(price, row, locale), locale).toEqual({
        amount_major: "1234.5",
      });
    }
    expect(filledNow("text", "x", false, EUR)).toBeNull();
  });

  it("an emptied box is one left out; one that was empty all along says nothing", () => {
    expect(clearedCell(true, "")).toEqual({ cell: null, gap: "skipped" });
    expect(clearedCell(false, "not sure")).toEqual({ cell: null, gap: "unknown" });
    expect(clearedCell(false, "")).toBeUndefined();
  });
});

describe("words typed under a choice (TASKS-TEDI 100)", () => {
  const PAYS = [
    { code: "customer_pays", label: "Customer pays" },
    { code: "business_pays", label: "Business pays" },
  ];
  it("offer the tiles that were read and aren't ticked already", () => {
    const codes = ["business_pays", "customer_pays"];
    const reading = { kind: "options" as const, codes, whole: false };
    const read = ownReadFrom(reading, "both of us", PAYS, ["customer_pays"], "en");
    expect(read).toEqual({
      words: "both of us",
      codes: ["business_pays"],
      value: "Business pays",
      whole: false,
    });
    expect(ownOutcome(reading, read)).toBe("options");
    expect(offerOf(read, ["customer_pays"])).toBe(read);
    expect(offerOf(read, ["customer_pays", "business_pays"])).toBeNull();
    expect(ownReadFrom(reading, "both of us", PAYS, [], "en")?.value).toBe(
      "Customer pays and Business pays",
    );
  });
  it("name what is closest where the answer has to be an option, and nowhere else", () => {
    const reading = {
      ...{ kind: "not_clear" as const },
      nearest: { codes: ["business_pays", "gone"], near: "loosely" as const },
    };
    const read = ownReadFrom(reading, "the courier", PAYS, [], "en", null, true);
    expect(read?.closest?.map((o) => o.code)).toEqual(["business_pays"]);
    expect(ownOutcome(reading, read)).toBe("closest");
    expect(offerOf(read, [])).toBe(read);
    expect(ownReadFrom(reading, "the courier", PAYS, [], "en")).toBeNull();
    const none = { kind: "not_clear" as const };
    expect(ownReadFrom(none, "the courier", PAYS, [], "en", null, true)).toBeNull();
  });
  it("offer 'not sure' when they read as not knowing, where that can be the answer", () => {
    const unsure = { code: "__unknown__", label: "Not sure" };
    const reading = { kind: "unknown" as const };
    const read = ownReadFrom(reading, "ask my husband", PAYS, [], "en", unsure);
    expect(read).toMatchObject({ codes: ["__unknown__"], value: "Not sure", whole: true });
    expect(ownOutcome(reading, read)).toBe("options");
    expect(ownReadFrom(reading, "ask my husband", PAYS, [], "en")).toBeNull();
    expect(ownOutcome(reading, null)).toBe("nothing");
  });
  it("offer nothing when all of them are ticked", () => {
    const reading = { kind: "options" as const, codes: ["customer_pays"], whole: true };
    const read = ownReadFrom(reading, "the customer", PAYS, ["customer_pays"], "en");
    expect(ownOutcome(reading, read)).toBe("ticked");
    expect(offerOf(read, ["customer_pays"])).toBeNull();
  });
  it("are no tile when nothing was read, or when it isn't offered", () => {
    const gone = { kind: "options" as const, codes: ["mixed"], whole: true };
    expect(ownReadFrom(gone, "x", PAYS, [], "en")).toBeNull();
    expect(ownReadFrom({ kind: "not_clear" }, "x", PAYS, [], "en")).toBeNull();
  });
  it("'n/a' is asked about there: it can be one of the options", async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ kind: "options", codes: ["business_pays"], whole: true }),
    );
    vi.stubGlobal("fetch", fetcher);
    expect(await understand("q9", null, "n/a", true)).toMatchObject({ kind: "options" });
    expect(await understand("q9", null, "not sure", true)).toEqual({ kind: "unknown" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("own words on their way out (data-model §3.4)", () => {
  const own = (words: string) => ({ code: "other", label_raw: words });
  it("take what they were read as nearest to with them, for that question alone", async () => {
    const nearest = { codes: ["salon"], near: "same_kind" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ kind: "not_clear", nearest })),
    );
    await understand("near1", null, "dog grooming", true);
    const sent = { ...own("dog grooming"), nearest };
    expect(withNearest("near1", null, own("dog grooming"))).toEqual(sent);
    expect(withNearest("near1", null, ["retail", own("dog grooming")])).toEqual(["retail", sent]);
    expect(withNearest("near2", null, own("dog grooming"))).toEqual(own("dog grooming"));
  });
  it("go as they are when nobody read them, or nothing was near", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ kind: "not_clear" })),
    );
    await understand("near1", null, "whoever loses at cards", true);
    for (const wire of [own("whoever loses at cards"), own("never read"), "salon", null, true]) {
      expect(withNearest("near1", null, wire)).toEqual(wire);
    }
  });
});

describe("a row's choice in own words (TASKS-TEDI 100)", () => {
  const model = {
    key: "price_model",
    input_type: "single_select",
    options: [{ code: "mixed", label: "Mixed" }],
    own_words: true,
  } as unknown as EntityField;
  const own = { code: "other", label_raw: "pay what you like" };
  const cells = cellsOf({ id: "r", cells: { price_model: own } }, [model], "en");

  it("comes back in its box, and unchanged it writes nothing", () => {
    expect(ownCell(cells.price_model)).toEqual({ words: "pay what you like", kept: true });
    expect(wireOf(model, cells.price_model!)).toEqual(own);
    expect(storedCell(model, cells, cells, "en")).toBeUndefined();
    expect(storedCell(model, { ...cells, price_model: "mixed" }, cells, "en")).toBe("mixed");
  });
  it("holds the table back until it is read, and says nothing when its box is empty", () => {
    const typed = "\u0000own:";
    expect(wireOf(model, `${typed}by weight`)).toBeNull();
    expect(wireOf(model, typed)).toBeUndefined();
    const many = { input_type: "multi_select" } as const;
    expect(wireOf(many, ["a", `${typed}by weight`])).toBeNull();
    expect(wireOf(many, ["a", typed])).toEqual(["a"]);
    expect(wireOf(many, [typed])).toBeUndefined();
    expect(ownCell("mixed")).toBeNull();
  });
});
