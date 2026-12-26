// POST /api/intake/fill picks the write by what the box sent: a margin as
// an amount is worked out from the price (TASKS-TEDI 59), every other
// value is filled as it is, and a refusal keeps its code for the screen.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Fill = (...args: unknown[]) => Promise<{ field_key: string }>;

vi.mock("../../../../lib/auth/access", () => ({
  resolveAccess: async () => ({ profile_id: "p-1", account_id: "a-1" }),
}));
vi.mock("../../../../lib/auth/roles", () => ({ requireRole: () => null }));
vi.mock("../../../../lib/i18n/server", () => ({ requestLocale: async () => "en" }));
vi.mock("../../../../lib/research/lookup-after", () => ({ scheduleCompetitorLookUp: vi.fn() }));
const fillEntityField = vi.fn<Fill>(async () => ({ field_key: "plain" }));
vi.mock("../../../../lib/intake/service", () => ({
  fillEntityField: (...a: unknown[]) => fillEntityField(...a),
  IntakeError: class extends Error {},
}));
const { MarginError } = vi.hoisted(() => ({
  MarginError: class extends Error {
    status = 422;
    code = "margin_no_price";
    values = {};
  },
}));
const fillMarginInMoney = vi.fn<Fill>(async () => ({ field_key: "money" }));
vi.mock("../../../../lib/profile/fill-rows", () => ({
  fillMarginInMoney: (...a: unknown[]) => fillMarginInMoney(...a),
  sheetFillRows: async () => [],
  MarginError,
}));

import { POST } from "./route";

const post = (body: unknown) =>
  POST(
    new NextRequest("http://app.localhost/api/intake/fill", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  );
const entity = "offers.x";

describe("POST /api/intake/fill", () => {
  beforeEach(() => vi.clearAllMocks());

  it("works a margin given in money out from the price", async () => {
    const value = { amount_major: "3000" };
    const res = await post({ entity, field: "margin_stated", value });
    expect(await res.json()).toEqual({ field_key: "money" });
    expect(fillMarginInMoney).toHaveBeenCalledWith("p-1", entity, value);
    expect(fillEntityField).not.toHaveBeenCalled();
  });

  it("fills a margin in %, and an amount for any other field, as they are", async () => {
    await post({ entity, field: "margin_stated", value: 30 });
    await post({ entity, field: "price", value: { amount_major: "10000" } });
    expect(fillEntityField).toHaveBeenCalledTimes(2);
    expect(fillMarginInMoney).not.toHaveBeenCalled();
  });

  it("answers a margin with no price to work from with its code", async () => {
    fillMarginInMoney.mockRejectedValueOnce(new MarginError());
    const res = await post({ entity, field: "margin_stated", value: { amount_major: "3000" } });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "margin_no_price" });
  });
});
