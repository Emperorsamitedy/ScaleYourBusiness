// D108 — where a business's buyers are, and the clock its posts go out on
// (the store team's note of 2026-12-13, A1, A2 and A5).

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents } from "../../db/schema";
import { isNewAccount } from "../cash/model";
import { NEW_ACCOUNT_DAYS, PAYOUT_DAYS, payoutFor } from "../cash/payout";
import { confidence } from "../core/confidence";
import { MOST_PEOPLE_ZONE, MULTI_ZONE, countryList } from "../core/country";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { isValidZone } from "../hours/timezone";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import {
  DEFAULT_POSTING_HOUR,
  PostingClockError,
  buyerZone,
  postingClock,
  sellToCountries,
  setPostingClock,
} from "./buyers";

const created: { account_id: string; profile_id: string }[] = [];
afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length === 0) return;
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

async function business(facts: Record<string, string>) {
  const s = await bootstrapIntake();
  created.push(s);
  const at = isoDateTime(new Date().toISOString());
  for (const [key, value] of Object.entries(facts)) {
    await writeField(
      s.profile_id,
      createField<unknown>({
        id: fieldId(key),
        value,
        status: "answered",
        confidence: confidence(0.75),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }
  return s;
}

describe("D108 — the countries a business sells to", () => {
  it("reads an owner's list in their order, and keeps what it can't read apart", () => {
    expect(countryList("United States, Canada")).toEqual({ codes: ["US", "CA"], unread: [] });
    expect(countryList("USA and the moon; usa")).toEqual({ codes: ["US"], unread: ["the moon"] });
    expect(countryList("Hungary / Germany & Austria")).toEqual({
      codes: ["HU", "DE", "AT"],
      unread: [],
    });
  });

  it("takes 1.1c, else the country the business operates in, and says which", async () => {
    const stores = await business({
      "legal.country": "Hungary",
      "customers.countries": "United States",
    });
    expect(await sellToCountries(stores.profile_id)).toEqual({
      codes: ["US"],
      basis: "stated",
      unread: [],
    });
    const local = await business({ "legal.country": "Hungary" });
    expect(await sellToCountries(local.profile_id)).toEqual({
      codes: ["HU"],
      basis: "operates",
      unread: [],
    });
    const nothing = await business({});
    expect((await sellToCountries(nothing.profile_id)).basis).toBe("unknown");
  });
});

describe("D108 — the clock posts go out on", () => {
  it("every several-zone country has a real zone where most of its people live", () => {
    for (const code of Object.keys(MULTI_ZONE)) {
      const zone = MOST_PEOPLE_ZONE[code];
      expect(zone, code).toBeDefined();
      expect(isValidZone(zone!), code).toBe(true);
    }
    expect(buyerZone("US")).toEqual({ zone: "America/New_York", how: "most_people" });
    expect(buyerZone("HU")).toEqual({ zone: "Europe/Budapest", how: "only" });
  });

  it("a Hungarian store selling to the US posts at 10:00 New York time, not Budapest's", async () => {
    const s = await business({
      "legal.country": "Hungary",
      "customers.countries": "United States",
    });
    expect(await postingClock(s.profile_id)).toMatchObject({
      hour: DEFAULT_POSTING_HOUR,
      zone: "America/New_York",
      basis: "buyers",
      how: "most_people",
      country: "US",
    });
  });

  it("the owner's hour and zone win, and a bad one is refused", async () => {
    const s = await business({
      "legal.country": "Hungary",
      "customers.countries": "United States",
    });
    const set = await setPostingClock(s.profile_id, { hour: 18, zone: "America/Chicago" });
    expect(set).toMatchObject({ hour: 18, zone: "America/Chicago", basis: "owner" });
    await expect(setPostingClock(s.profile_id, { hour: 24 })).rejects.toBeInstanceOf(
      PostingClockError,
    );
    await expect(setPostingClock(s.profile_id, { hour: 9, zone: "Mars/Olympus" })).rejects.toThrow(
      /isn't a time zone/,
    );
    expect((await postingClock(s.profile_id)).hour).toBe(18);
  });

  it("with no 1.1c answer, the country the business operates in stands in for its buyers", async () => {
    const s = await business({ "legal.country": "Hungary" });
    expect(await postingClock(s.profile_id)).toMatchObject({
      zone: "Europe/Budapest",
      basis: "buyers",
      how: "only",
    });
  });
});

describe("D108 — a new store's first payouts", () => {
  it("counts a business started in the last 90 days as new", () => {
    expect(isNewAccount("2026-12-01", "2026-12-13")).toBe(true);
    expect(isNewAccount("2026-01-01", "2026-12-13")).toBe(false);
    expect(isNewAccount(null, "2026-12-13")).toBe(false);
    expect(NEW_ACCOUNT_DAYS).toBe(90);
  });

  it("allows the slow end a new account's first payouts can take, and says why", () => {
    const usual = payoutFor({ provider: "shopify_payments", methods: null, series_provider: null });
    expect(usual.days.high).toBe(PAYOUT_DAYS.shopify_payments!.high);
    const fresh = payoutFor({
      provider: "shopify_payments",
      methods: null,
      series_provider: null,
      new_account: true,
    });
    expect(fresh.days).toMatchObject({ low: 2, high: 14 });
    expect(fresh.why).toMatch(/the business is new/);
    const paypal = payoutFor({
      provider: "paypal",
      methods: null,
      series_provider: null,
      new_account: true,
    });
    expect(paypal.days.high).toBe(21);
    // A provider that doesn't hold new accounts keeps its usual range.
    const square = payoutFor({
      provider: "square",
      methods: null,
      series_provider: null,
      new_account: true,
    });
    expect(square.days).toEqual(PAYOUT_DAYS.square);
  });
});
