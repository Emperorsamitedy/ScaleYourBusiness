// The free check's stored results (v1 spec §8.2, §8.6; TASKS-TEDI 7): kept
// only when asked for, one row for one result, nothing about a person or
// the website in it; a row from the six-question check reads as it was.

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { entryLeads } from "../../db/schema";
import { CheckError } from "./check";
import { entryByToken, referralChain, saveEntry } from "./one-number";

const salon = {
  sector: "salon_beauty",
  country: "PT",
  employees: "4",
  takings: "12 000",
  site: "given",
  ops: { missed: "3", price: "45" },
};

const tokens: string[] = [];
const save = async (args: Parameters<typeof saveEntry>[0]) => {
  const out = await saveEntry(args);
  tokens.push(out.token);
  return out;
};
afterAll(async () => {
  if (tokens.length > 0) await db.delete(entryLeads).where(inArray(entryLeads.token, tokens));
});

describe("a saved result", () => {
  it("reads back as it was made, with no address, page or name in it", async () => {
    const out = await save({
      answers: { ...salon, address: "minta-szalon.hu", email: "a@b.hu" },
      locale: "hu-HU",
    });
    const back = await entryByToken(out.token);
    expect(back).toMatchObject({ v: 2, result: out.result, answers: out.answers });
    expect(JSON.stringify(back)).not.toMatch(/@|email|name|minta|https?:|\.hu/i);
    expect(await entryByToken("not-a-token!")).toBeNull();
  });

  it("keeps one link for one result, and makes a new one when an answer changes", async () => {
    const first = await save({ answers: salon, locale: "en" });
    const again = await save({ answers: salon, locale: "en", token: first.token });
    expect(again.token).toBe(first.token);
    const other = await save({
      answers: { ...salon, takings: null },
      locale: "en",
      token: first.token,
    });
    expect(other.token).not.toBe(first.token);
  });

  it("refuses answers that aren't whole", async () => {
    await expect(saveEntry({ answers: { ...salon, takings: "" }, locale: "en" })).rejects.toThrow(
      CheckError,
    );
  });

  it("a row from the six-question check is read as version 1, untouched", async () => {
    const token = `v1row${Date.now().toString(36)}`;
    tokens.push(token);
    const answers = {
      sector: "salon_beauty",
      country: "PT",
      revenue_band: "12k_42k",
      employees: 4,
      channel: "search_maps",
      operations: "never",
    };
    const result = {
      leak: {
        id: "no_shows",
        low_minor: 135_000,
        high_minor: 325_000,
        currency: "EUR",
        grade: "D",
        basis: { low_bp: 500, high_bp: 1_200, band: "12k_42k" },
        measure: "bookings",
      },
      comparison: { status: "not_enough", metric: "revenue_per_employee" },
      own_minor: 677_088,
    };
    await db.insert(entryLeads).values({ token, answers, result, locale: "en" });
    expect(await entryByToken(token)).toMatchObject({ v: 1, answers, result });
  });

  it("follows the referral chain from a shared result (§5.6)", async () => {
    const root = await save({ answers: salon, locale: "en" });
    const barber = { ...salon, sector: "barber" };
    const child = await save({ answers: barber, locale: "en", ref: root.token });
    await save({ answers: barber, locale: "de-DE", ref: child.token });
    expect(await referralChain(root.token)).toBe(2);
    expect(await referralChain(child.token)).toBe(1);
  });
});
