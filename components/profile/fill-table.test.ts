import { describe, expect, it } from "vitest";
import { money } from "../../lib/core/money";
import { LOCALES } from "../../lib/i18n/locales";
import { missingEntityFields } from "../../lib/intake/fill-fields";
import type { InputSpec } from "../../lib/interviewer/harness/answers";
import { NOT_ASKED_COMPETITOR_FIELDS } from "../../lib/research/pending";
import bank from "../../specs/question-bank-v1.json";
import { coerceParsedValue, type WireValue } from "../../lib/parser/coerce";
import {
  columnOf,
  editedIds,
  errorsAfter,
  exampleOf,
  fillTracks,
  fillWire,
  groupFillRows,
  marginCurrency,
  marginPreview,
  missingCount,
  namingFieldOf,
  rowTitle,
  splitRowName,
  type FillableField,
  type FillableRow,
  type FillGroupKey,
} from "./fill-table";

const field = (key: string, prompt: string, input_type = "text"): FillableField => ({
  key,
  prompt,
  input_type,
  options: [],
  currency: "USD",
});

const row = (
  entity: string,
  name: string | null,
  fields: FillableField[],
  looking_up = false,
): FillableRow => ({
  entity,
  question_id: "q",
  name,
  fields,
  looking_up,
});

const margin = field("margin_stated", "Profit margin, if you know it (%)", "number");
const buyer = field("main_customer_segment", "Who mainly buys this?");
const price = field("purchase_price", "Typical purchase price", "money");
const moq = field("moq", "Minimum order quantity", "number");

describe("columnOf", () => {
  it("reads a percent from the question's tail and takes it off the label", () => {
    expect(columnOf(margin)).toMatchObject({
      label: "Profit margin, if you know it",
      unit: "percent",
    });
  });
  it("reads it in full-width brackets too, as the Chinese bank writes them", () => {
    expect(columnOf(field("share_of_sale", "按比例（%）", "number"))).toMatchObject({
      label: "按比例",
      unit: "percent",
    });
    expect(columnOf(field("moq", "数量（件）", "number")).unit).toBeNull();
  });
  it("reads money from the type and leaves a plain question as it is", () => {
    expect(columnOf(price)).toMatchObject({
      label: "Typical purchase price",
      unit: "money",
      currency: "USD",
    });
    expect(columnOf(buyer)).toMatchObject({ label: "Who mainly buys this?", unit: null });
  });
});

describe("groupFillRows", () => {
  it("groups rows by their list in the fixed order, figures before words", () => {
    const groups = groupFillRows([
      row("suppliers.a", "CJdropshipping", [price, moq]),
      row("offers.x", "Cat-Eye: Motion Sensor Light Bar", [margin]),
      row("offers.y", "Ribbon", [buyer, margin]),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["offers", "suppliers"]);
    expect(groups[0]?.columns.map((c) => c.key)).toEqual([
      "margin_stated",
      "main_customer_segment",
    ]);
    expect(groups[0]?.count).toBe(3);
    expect(groups[1]?.rows).toHaveLength(1);
  });
  it("keeps every column in its place once a save fills the first row's gap", () => {
    const keys = (rows: FillableRow[]) => groupFillRows(rows)[0]?.columns.map((c) => c.key);
    const second = row("offers.y", "B", [margin, buyer]);
    expect(keys([row("offers.x", "A", [margin, buyer]), second])).toEqual(
      keys([row("offers.x", "A", [buyer]), second]),
    );
    const terms = field("payment_terms", "Payment terms");
    const whole = row("suppliers.b", "B", [price, moq, terms]);
    expect(keys([row("suppliers.a", "A", [moq, terms]), whole])).toEqual([
      "purchase_price",
      "moq",
      "payment_terms",
    ]);
  });
  it("leaves out a row with nothing to type and a list it does not know", () => {
    const groups = groupFillRows([
      row("competitors.c", "VST", [], true),
      row("staff_roles.k", "Baker", [price]),
    ]);
    expect(groups).toEqual([]);
  });
});

describe("a row with no name (TASKS-TEDI 127)", () => {
  const type: FillableField = {
    ...field("type", "Channel type", "single_select"),
    options: [{ code: "marketplace", label: "Marketplace" }],
  };
  const revenue = field("revenue_monthly", "Revenue per month from this channel", "money");
  const nameless: FillableRow = {
    ...row("channels.1", null, [revenue, type]),
    unnamed: {
      called: "A sales channel you haven't named",
      detail: "number 1 of 3 in your list",
      remove: null,
    },
  };

  it("asks what names it first, ahead of the figures", () => {
    const [group] = groupFillRows([nameless]);
    expect(group!.columns.map((c) => c.key)).toEqual(["type", "revenue_monthly"]);
    expect(namingFieldOf(nameless)?.key).toBe("type");
  });
  it("a named row has nothing to name", () => {
    expect(namingFieldOf({ ...nameless, name: "Etsy" })).toBeNull();
  });
  it("says what it is and which one, then the name as it is chosen", () => {
    expect(rowTitle(nameless, null, {})).toEqual({
      lead: "A sales channel you haven't named",
      rest: "number 1 of 3 in your list",
    });
    expect(rowTitle(nameless, null, { "channels.1.type": "marketplace" }).lead).toBe("Marketplace");
    // Another box typed in names nothing.
    expect(rowTitle(nameless, null, { "channels.1.revenue_monthly": "900" }).lead).toBe(
      "A sales channel you haven't named",
    );
  });
});

describe("missingCount and editedIds", () => {
  const rows = [row("offers.x", "A", [margin, buyer]), row("suppliers.a", "B", [price])];
  it("counts every field still lacking", () => {
    expect(missingCount(rows)).toBe(3);
  });
  it("lists only fields with something typed that are still on the table", () => {
    expect(
      editedIds(rows, {
        "offers.x.margin_stated": " 35 ",
        "offers.x.main_customer_segment": "  ",
        "gone.f": "1",
      }),
    ).toEqual(["offers.x.margin_stated"]);
  });
});

describe("splitRowName", () => {
  it("splits a name at its first colon and space", () => {
    expect(splitRowName("Cat-Eye: Motion Sensor Light Bar")).toEqual({
      lead: "Cat-Eye",
      rest: "Motion Sensor Light Bar",
    });
  });
  it("tells two of the same name apart, unless the name already says it", () => {
    expect(splitRowName("CJdropshipping", "2")).toEqual({ lead: "CJdropshipping", rest: "(2)" });
    expect(splitRowName("Cube: Wall Light", "China").rest).toBe("Wall Light (China)");
    expect(splitRowName("Marketplace: Etsy", "Etsy").rest).toBe("Etsy");
  });
  it("keeps a name with no such split whole", () => {
    expect(splitRowName("CJdropshipping")).toEqual({ lead: "CJdropshipping", rest: null });
    expect(splitRowName("Odd: ")).toEqual({ lead: "Odd: ", rest: null });
  });
});

describe("fillTracks", () => {
  it("gives figures one width and text the rest", () => {
    expect(fillTracks([columnOf(margin), columnOf(buyer)])).toBe("28% 168px minmax(0, 1fr) 88px");
  });
  it("lets the status take the rest when every column is a figure", () => {
    expect(fillTracks([columnOf(price), columnOf(moq)])).toBe("28% 168px 168px minmax(88px, 1fr)");
  });
});

describe("fillWire", () => {
  it("sends what the server's own coercion accepts", () => {
    const n = fillWire("number", " 12,5 ");
    const m = fillWire("money", "1 234,50");
    expect(n).toEqual({ kind: "send", value: 12.5 });
    expect(m).toEqual({ kind: "send", value: { amount_major: "1234.5" } });
    if (n.kind !== "send" || m.kind !== "send") throw new Error("not sent");
    const number = { type: "number", min: -100, max: 100 } as const;
    const amount = { type: "money" } as const;
    expect(coerceParsedValue(number, n.value as WireValue, [], "USD")).toEqual({
      ok: true,
      value: 12.5,
    });
    expect(coerceParsedValue(amount, m.value as WireValue, [], "USD")).toEqual({
      ok: true,
      value: { amount_minor: 123450, currency: "USD" },
    });
    // The bug this fixes: a figure sent as text is refused.
    expect(coerceParsedValue(number, "12.5", [], "USD").ok).toBe(false);
  });
  it("asks which was meant when a figure reads two ways, and takes the answer", () => {
    expect(fillWire("number", "1.200")).toEqual({
      kind: "which",
      grouped: "1200",
      decimal: "1.2",
    });
    expect(fillWire("number", "1.200", "1200")).toEqual({ kind: "send", value: 1200 });
  });
  it("sends no figure it can't read, and other types as they are", () => {
    expect(fillWire("number", "lots")).toEqual({ kind: "unreadable" });
    expect(fillWire("boolean", "false")).toEqual({ kind: "send", value: false });
    expect(fillWire("text", " homeowners ")).toEqual({ kind: "send", value: "homeowners" });
  });
});

describe("fillWire — figures are never made by dropping letters, and keep their currency", () => {
  it("refuses a figure with a letter or a sign in it", () => {
    for (const raw of ["450k", "1.5k", "2 mio", "1e5", "€500"]) {
      expect(fillWire("money", raw), raw).toEqual({ kind: "unreadable" });
    }
    expect(fillWire("number", "2.9 %")).toEqual({ kind: "send", value: 2.9 });
  });

  it("an amount picked in EUR on a USD profile is sent, and stored, as EUR", () => {
    const wire = fillWire("money", "12,50", null, { picked: "EUR", reporting: "USD" });
    if (wire.kind !== "send") throw new Error("not sent");
    expect(coerceParsedValue({ type: "money" }, wire.value, [], "USD")).toEqual({
      ok: true,
      value: money(1250, "EUR"),
    });
    // The reporting currency, or no pick, sends none.
    expect(fillWire("money", "5", null, { picked: "USD", reporting: "USD" })).toEqual({
      kind: "send",
      value: { amount_major: "5" },
    });
  });

  it("groups a cost row with the costs", () => {
    const rows = groupFillRows([
      {
        entity: "costs.a",
        question_id: "5.1",
        name: "Shopify plan",
        fields: [
          { key: "amount", prompt: "Amount", input_type: "money", options: [], currency: "USD" },
        ],
        looking_up: false,
      },
    ]);
    expect(rows.map((g) => g.key)).toEqual(["costs"]);
  });
});

describe("a margin in money", () => {
  const priceBox = field("price", "Price", "money");
  const id = "offers.x.margin_stated";
  const priceId = "offers.x.price";
  const typed = (
    values: Record<string, string>,
    currencies: Record<string, string> = { [id]: "USD" },
    picks: Record<string, string> = {},
  ) => ({ values, currencies, picks });
  const priced = { ...row("offers.x", "Mug", [margin]), price: money(4500, "USD") };
  const unpriced = { ...row("offers.x", "Mug", [priceBox, margin]), price: null };

  it("says what it comes to as % of the recorded price", () => {
    expect(marginPreview(priced, margin, typed({ [id]: "27" }))).toEqual({ ok: true, percent: 60 });
  });
  it("works from a price being typed beside it, in that price's currency", () => {
    const t = typed({ [id]: "3 000", [priceId]: "10 000" }, { [id]: "USD", [priceId]: "HUF" });
    expect(marginCurrency(unpriced, margin, t)).toBe("HUF");
    expect(marginPreview(unpriced, margin, t)).toEqual({ ok: true, percent: 30 });
  });
  it("says the price is missing, never guessing it", () => {
    expect(marginPreview(unpriced, margin, typed({ [id]: "27" }))).toEqual({
      ok: false,
      problem: "no_price",
    });
    // "1.200" reads two ways: until one is picked there is no price to work from.
    const twoWays = { [id]: "27", [priceId]: "1.200" };
    expect(marginPreview(unpriced, margin, typed(twoWays))).toMatchObject({ problem: "no_price" });
    expect(
      marginPreview(unpriced, margin, typed(twoWays, { [id]: "USD" }, { [priceId]: "1200" })),
    ).toEqual({ ok: true, percent: 2.25 });
  });
  it("has nothing to say about a margin in %, or before an amount is typed", () => {
    expect(marginPreview(unpriced, margin, typed({ [id]: "27" }, {}))).toBeNull();
    expect(marginPreview(unpriced, margin, typed({ [id]: "27" }, { [id]: "%" }))).toBeNull();
    expect(marginPreview(priced, margin, typed({}))).toBeNull();
  });
  it("drops a refusal for want of a price once the row's price box changes", () => {
    const refused = { [id]: { ofPrice: true }, "offers.y.margin_stated": { ofPrice: true } };
    expect(Object.keys(errorsAfter(refused, priceId))).toEqual(["offers.y.margin_stated"]);
    // The box's own error goes too, whichever box it is.
    expect(errorsAfter({ [priceId]: {}, [id]: { ofPrice: true } }, priceId)).toEqual({});
    expect(errorsAfter({ [id]: { ofPrice: true } }, id)).toEqual({});
  });
  it("keeps a margin's refusal that no price answers, and any other box's", () => {
    const unread = { [id]: {}, "offers.x.cost_to_deliver": {} };
    expect(errorsAfter(unread, priceId)).toEqual(unread);
    const refused = { [id]: { ofPrice: true } };
    expect(errorsAfter(refused, "offers.x.cost_to_deliver")).toEqual(refused);
    expect(errorsAfter(refused, "suppliers.x.purchase_price")).toEqual(refused);
  });
});

describe("an example in every box", () => {
  const at = { category: null, currency: "EUR", marginInMoney: false };
  const SCHEMA: Record<FillGroupKey, string> = {
    offers: "offer",
    costs: "cost_item",
    suppliers: "supplier",
    competitors: "competitor",
    channels: "channel",
  };
  type RawField = { key: string; input: InputSpec };
  const schemas = bank.entity_schemas as unknown as Record<string, { fields: RawField[] }>;
  /** Every box a brand-new row of each kind could show, by the rule that decides it. */
  const boxes = (Object.keys(SCHEMA) as FillGroupKey[]).flatMap((group) =>
    missingEntityFields(SCHEMA[group], schemas[SCHEMA[group]]!.fields, new Set())
      .filter((f) => group !== "competitors" || !NOT_ASKED_COMPETITOR_FIELDS.has(f.key))
      .map((f) => ({ group, key: f.key, input_type: f.input.type })),
  );
  const catalogue = async (locale: string) => {
    const file = (await import(`../../messages/${locale}.json`)) as {
      default: { factsheet: { fill: { example: Record<string, Record<string, string>> } } };
    };
    return file.default.factsheet.fill.example;
  };
  const categories = (bank.vocabularies as unknown as Record<string, string[]>).cost_category!;

  it("covers every kind of row, in all seven languages", async () => {
    expect(new Set(boxes.map((b) => b.group)).size).toBe(5);
    for (const locale of LOCALES) {
      const words = await catalogue(locale);
      for (const b of boxes) {
        const choice = b.input_type === "single_select" || b.input_type === "boolean";
        const ex = exampleOf(b.group, b, at);
        if (choice) expect(ex, `${b.group}.${b.key}`).toBeNull();
        else expect(ex, `${b.group}.${b.key}`).not.toBeNull();
        if (ex?.kind !== "words") continue;
        const [list = "", key = ""] = ex.key.split(".");
        expect(words[list]?.[key], `${locale} ${ex.key}`).toBeTruthy();
      }
      expect(Object.keys(words.costs ?? {}).sort(), locale).toEqual([...categories].sort());
    }
  });
  it("picks a cost's example by its category, and a plain one with none", () => {
    const name = field("label", "What is it?");
    expect(exampleOf("costs", name, { ...at, category: "marketing" })).toEqual({
      kind: "words",
      key: "costs.marketing",
    });
    expect(exampleOf("costs", name, at)).toEqual({ kind: "words", key: "costs.other" });
  });
  it("keeps an amount believable in forints, and a count as it is", () => {
    const amount = field("price", "Price", "money");
    expect(exampleOf("offers", amount, at)).toEqual({ kind: "figure", value: 45 });
    expect(exampleOf("offers", amount, { ...at, currency: "HUF" })).toEqual({
      kind: "figure",
      value: 4500,
    });
    expect(exampleOf("suppliers", moq, { ...at, currency: "HUF" })).toEqual({
      kind: "figure",
      value: 50,
    });
    expect(exampleOf("offers", margin, { ...at, currency: "HUF", marginInMoney: true })).toEqual({
      kind: "figure",
      value: 2700,
    });
    expect(exampleOf("offers", margin, { ...at, currency: "HUF" })).toEqual({
      kind: "figure",
      value: 60,
    });
  });
  it("has none for a field it does not know", () => {
    expect(exampleOf("offers", field("nothing", "?", "number"), at)).toBeNull();
  });
});

describe("a zero said in words, in the table (TASKS-TEDI 44)", () => {
  it("is saved as 0 for a figure and an amount", () => {
    for (const said of ["none yet", "zero", "Nothing yet", "free", "még nincs", "aucune"]) {
      expect(fillWire("number", said), said).toEqual({ kind: "send", value: 0 });
      expect(fillWire("money", said, null, { picked: null, reporting: "EUR" }), said).toEqual({
        kind: "send",
        value: { amount_major: "0" },
      });
    }
  });

  it("is never read from 'not sure' or 'n/a'", () => {
    for (const said of ["not sure", "n/a", "nem tudom"]) {
      expect(fillWire("number", said), said).toEqual({ kind: "unreadable" });
    }
  });
});
