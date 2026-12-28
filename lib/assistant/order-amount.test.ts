// TASKS-TEDI 126: "order 40 more mugs from the supplier" drafts 40 mugs, not
// the amount the stock suggestion had. No database: stock and orders are spies.

import { beforeEach, expect, it, vi } from "vitest";

const asked: { supplierId: string; quantities?: unknown; include?: unknown }[] = [];
vi.mock("../stock/cover-load", () => ({ loadCover: async () => ({}) }));
vi.mock("../purchasing/propose", () => ({
  poDrafts: async () => ({
    drafts: [
      {
        supplier: { id: "mill", name: "The Mill" },
        email: "orders@mill.example",
        open: null,
        lines: [
          { key: "mug", name: "Coffee mug", suggested: 12 },
          { key: "plate", name: "Dinner plate", suggested: 6 },
        ],
      },
      {
        supplier: { id: "farm", name: "Fernhill Farms" },
        email: "orders@farm.example",
        open: null,
        lines: [{ key: "flour", name: "Flour", suggested: 3 }],
      },
    ],
  }),
  proposePurchaseOrder: async (input: (typeof asked)[number]) => {
    asked.push(input);
    return { id: "p-1", status: "pending", action: {} };
  },
}));

import { SENTENCE_RUNNERS } from "./sentence-actions";

const order = (text: string) =>
  SENTENCE_RUNNERS.purchase_order({
    profileId: "prof",
    accountId: "acc",
    text,
    role: "owner",
    userId: "u-1",
    onWord: true,
    locale: "en",
    now: new Date("2026-12-28T10:00:00Z"),
  });

beforeEach(() => {
  asked.length = 0;
});

it("orders the amount said, of the item said, and shows that amount", async () => {
  const out = await order("order 40 more mugs from the supplier");
  expect(asked).toMatchObject([{ supplierId: "mill", quantities: { mug: 40 }, include: ["mug"] }]);
  expect(out.show).toEqual(["The Mill <orders@mill.example>\n• Coffee mug × 40"]);
});

it("keeps the suggested amounts when none is said", async () => {
  const out = await order("send a purchase order to the mill");
  expect(asked[0]).not.toHaveProperty("quantities");
  expect(out.show![0]).toContain("• Coffee mug × 12\n• Dinner plate × 6");
});

it("asks when the amount is of something it can't place, and drafts nothing", async () => {
  const out = await order("order 40 bowls from the mill");
  expect(out.created).toEqual([]);
  expect((out.ask ?? out.notes?.[0])?.key).toBe("lex.do.which");
  expect(asked).toEqual([]);
});
