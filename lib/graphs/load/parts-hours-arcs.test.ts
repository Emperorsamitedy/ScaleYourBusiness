// The three figures read from stored rows: one connection's series and one
// currency, the business's own clock through the change of the hour, and the
// Bundles screen's own refusals.

import "dotenv/config";
import { and, eq, inArray, like } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  metricObservations,
  offers,
  orderBaskets,
  profileSnapshots,
} from "../../../db/schema";
import { confidence } from "../../core/confidence";
import { createField } from "../../core/field";
import { fieldId } from "../../core/ids";
import { isoDateTime } from "../../core/iso";
import { bootstrapIntake } from "../../intake/service";
import { writeField } from "../../profile/field-store";
import { addDays, sum, weekdayOf } from "../maths";
import { loadArcs } from "./arcs";
import { loadHours } from "./hours";
import { loadParts } from "./parts";

const TODAY = "2026-12-28";
const NOW = new Date(`${TODAY}T09:00:00Z`);
const made: { account_id: string; profile_id: string }[] = [];

afterAll(async () => {
  const accountIds = made.map((m) => m.account_id);
  const ids = made.map((m) => m.profile_id);
  if (ids.length === 0) return;
  const conns = await db
    .select({ id: connections.id })
    .from(connections)
    .where(inArray(connections.account_id, accountIds));
  for (const c of conns) {
    await db.delete(orderBaskets).where(eq(orderBaskets.connection_id, c.id));
    await db.delete(metricObservations).where(eq(metricObservations.connection_id, c.id));
  }
  await db.delete(connections).where(inArray(connections.account_id, accountIds));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(offers).where(inArray(offers.profile_id, ids));
  await db.delete(profileSnapshots).where(inArray(profileSnapshots.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
});

async function business(country: string | null = "Hungary") {
  const s = await bootstrapIntake();
  made.push(s);
  if (country !== null) {
    const at = isoDateTime(NOW.toISOString());
    await writeField(
      s.profile_id,
      createField<string>({
        id: fieldId("legal.country"),
        value: country,
        status: "answered",
        confidence: confidence(0.8),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }
  return { ...s, now: NOW, today: TODAY };
}
async function connect(account_id: string, provider: string) {
  const [c] = await db
    .insert(connections)
    .values({ account_id, provider, purpose: "measure" })
    .returning({ id: connections.id });
  const put = async (
    metric_key: string,
    rows: { day: string; dims: Record<string, string>; value: number; currency: string }[],
  ) =>
    db.insert(metricObservations).values(
      rows.map((r) => ({
        connection_id: c!.id,
        provider,
        metric_key,
        dimensions: r.dims,
        dimension_key: JSON.stringify(r.dims),
        period_date: r.day,
        value_minor: r.value,
        currency: r.currency,
        observed_at: NOW.toISOString(),
      })),
    );
  return { id: c!.id, put };
}
const last = (n: number) => Array.from({ length: n }, (_, i) => addDays(TODAY, i - n));

describe("reading sales taken apart, hours and pairs", () => {
  it("sales come from one connection and one currency, never two added up", async () => {
    const b = await business();
    const shop = await connect(b.account_id, "shopify");
    const card = await connect(b.account_id, "stripe");
    const row = (day: string, value: number, currency: string, more = {}) => ({
      day,
      value,
      currency,
      dims: { currency, ...more },
    });
    await shop.put("revenue.daily", [
      ...last(100).map((d) => row(d, 10_000, "EUR")),
      ...last(60).map((d) => row(d, 7_000, "USD")),
      // A row of one channel is part of the day's total, not more sales.
      ...last(100).map((d) => row(d, 4_000, "EUR", { channel: "web" })),
    ]);
    await card.put(
      "revenue.daily",
      last(90).map((d) => row(d, 9_000, "EUR")),
    );
    const r = await loadParts(b);
    expect(r).toMatchObject({ status: "ready", currency: "EUR", source: "Shopify", days: 100 });
    if (r.status !== "ready") return;
    expect(new Set(r.sales)).toEqual(new Set([10_000]));
    expect(r.verdict).toBe("steady");
  });

  it("no sales at all says what to connect", async () => {
    expect(await loadParts(await business())).toEqual({
      status: "not_yet",
      reason: "sales",
      href: "/connections",
    });
  });

  it("noon is noon on both sides of the change of the hour, and nothing is written", async () => {
    const b = await business();
    const shop = await connect(b.account_id, "shopify");
    const card = await connect(b.account_id, "stripe");
    // Budapest left summer time on 25 October 2026: noon is 10:00 UTC before it, 11:00 after.
    const noon = (d: string) => (d < "2026-10-25" ? "10" : "11");
    const eur = { currency: "EUR" };
    const take = (d: string) => (weekdayOf(d) === 5 ? 3_000 : 1_000);
    for (const c of [shop, card]) {
      await c.put(
        "revenue.daily",
        last(84).map((day) => ({ day, value: take(day), currency: "EUR", dims: eur })),
      );
      await c.put(
        "revenue.hourly",
        last(84).map((day) => ({
          day,
          value: take(day),
          currency: "EUR",
          dims: { ...eur, hour_utc: noon(day) },
        })),
      );
    }
    const r = await loadHours(b);
    if (r.status !== "ready") throw Error(JSON.stringify(r));
    expect(r.weeks).toBe(12);
    r.week.forEach((day, d) => {
      expect(day[12 - 5]).toBe(d === 5 ? 3_000 : 1_000); // one connection's, not both
      expect(sum(day)).toBe(day[12 - 5]);
    });
    expect(r.shares[5]).toBeCloseTo(3 / 9, 9);
    const zone = await db
      .select({ id: fieldRecords.id })
      .from(fieldRecords)
      .where(
        and(eq(fieldRecords.profile_id, b.profile_id), like(fieldRecords.field_key, "%timezone%")),
      );
    expect(zone).toEqual([]);
  });

  it("hours wait for the business's clock", async () => {
    const b = await business("Brazil");
    const shop = await connect(b.account_id, "shopify");
    await shop.put(
      "revenue.hourly",
      last(84).map((day) => ({
        day,
        value: 100,
        currency: "EUR",
        dims: { currency: "EUR", hour_utc: "10" },
      })),
    );
    expect(await loadHours(b)).toEqual({ status: "not_yet", reason: "zone", href: "/hours" });
    expect(await loadHours(await business())).toMatchObject({ reason: "hourly" });
  });

  it("pairs come from the Bundles read: refused under its count, more than its five above it", async () => {
    const b = await business();
    expect(await loadArcs(b)).toEqual({ status: "none" });
    const shop = await connect(b.account_id, "square");
    let n = 0;
    const add = async (times: number, product_refs: string[]) =>
      db.insert(orderBaskets).values(
        Array.from({ length: times }, () => ({
          account_id: b.account_id,
          connection_id: shop.id,
          order_ref: `o${n++}`,
          day: addDays(TODAY, -5),
          product_refs: [...product_refs].sort(),
          observed_at: NOW.toISOString(),
        })),
      );
    await add(12, ["Tea", "Cup"]);
    expect(await loadArcs(b)).toEqual({ status: "not_yet", reason: "orders", have: 12, need: 50 });
    await add(300, ["Bread"]);
    for (const [x, y] of [
      ["Tea", "Pot"],
      ["Cup", "Pot"],
      ["Jam", "Butter"],
      ["Jam", "Honey"],
      ["Honey", "Butter"],
    ])
      await add(10, [x!, y!]);
    const r = await loadArcs(b);
    if (r.status !== "ready") throw Error(JSON.stringify(r));
    expect(r.arcs).toHaveLength(6);
    expect(r).toMatchObject({ unit: "orders", baskets: 362, source: "Square" });
    expect(r.items.map((x) => x.name).sort()).toEqual([
      "Butter",
      "Cup",
      "Honey",
      "Jam",
      "Pot",
      "Tea",
    ]);
  });
});
