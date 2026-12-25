import { describe, expect, it } from "vitest";
import { money } from "../../lib/core/money";
import { coerceParsedValue, type WireValue } from "../../lib/parser/coerce";
import {
  columnOf,
  editedIds,
  fillTracks,
  fillWire,
  groupFillRows,
  missingCount,
  splitRowName,
  type FillableField,
  type FillableRow,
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
