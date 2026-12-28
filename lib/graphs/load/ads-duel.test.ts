// The two ad figures read from stored days: one currency, the business's own
// margin, and only the orders a platform really counts.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  metricObservations,
} from "../../../db/schema";
import { confidence } from "../../core/confidence";
import { createField } from "../../core/field";
import { fieldId } from "../../core/ids";
import { isoDateTime } from "../../core/iso";
import { bootstrapIntake } from "../../intake/service";
import { writeField } from "../../profile/field-store";
import { curveAt } from "../ads";
import { addDays } from "../maths";
import { loadAds } from "./ads";
import { loadDuel } from "./duel";

const TODAY = "2026-12-28";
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
    await db.delete(metricObservations).where(eq(metricObservations.connection_id, c.id));
  }
  await db.delete(connections).where(inArray(connections.account_id, accountIds));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
});

async function business(margin: number | null = 50) {
  const s = await bootstrapIntake();
  made.push(s);
  if (margin !== null) {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      s.profile_id,
      createField<number>({
        id: fieldId("costs.gross_margin"),
        value: margin,
        status: "answered",
        confidence: confidence(0.8),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }
  const connect = async (provider: string, purpose: "measure" | "execute") => {
    const [c] = await db
      .insert(connections)
      .values({ account_id: s.account_id, provider, purpose })
      .returning({ id: connections.id });
    return async (
      ref: string,
      days: number,
      of: (i: number) => { spend: number; value: number; orders: number | null },
      currency = "EUR",
    ) => {
      const rows = Array.from({ length: days }, (_, i) => {
        const d = of(i);
        const base = {
          connection_id: c!.id,
          provider,
          period_date: addDays(TODAY, -1 - i),
          observed_at: `${TODAY}T06:00:00Z`,
        };
        const names = { campaign_ref: ref, campaign_name: `Ad ${ref}` };
        const money = (metric_key: string, value_minor: number) => ({
          ...base,
          metric_key,
          dimensions: { ...names, currency },
          dimension_key: JSON.stringify({ campaign_ref: ref, currency }),
          value_minor,
          currency,
        });
        return [
          money("ad_spend.campaign.daily", d.spend),
          money("ad_purchase_value.campaign.daily", d.value),
          ...(d.orders === null
            ? []
            : [
                {
                  ...base,
                  metric_key: "ad_purchases.campaign.daily",
                  dimensions: names,
                  dimension_key: JSON.stringify({ campaign_ref: ref }),
                  value_num: String(d.orders),
                },
              ]),
        ];
      }).flat();
      await db.insert(metricObservations).values(rows);
    };
  };
  const ctx = {
    ...s,
    now: new Date(`${TODAY}T08:00:00Z`),
    today: TODAY,
  };
  return { ctx, connect };
}

const LEVELS = [1_000, 1_800, 2_600, 3_600, 5_000];
/** Two campaigns share each day's spend; together they follow one curve. */
const half = (i: number) => {
  const spend = LEVELS[i % LEVELS.length]!;
  return {
    spend: spend / 2,
    value: Math.round(curveAt({ a: 20_000, k: 2_000 }, spend) / 2),
    orders: null,
  };
};

describe("ads", () => {
  it("adds a day's campaigns up in one currency and finds the best spend: 2,000 × ln 5 = 3,219", async () => {
    const { ctx, connect } = await business();
    const meta = await connect("meta_ads", "measure");
    await meta("1", 80, half);
    await meta("2", 80, half);
    await meta("3", 20, () => ({ spend: 900_000, value: 0, orders: null }), "HUF");
    const f = await loadAds(ctx);
    expect(f).toMatchObject({ status: "ready", currency: "EUR", need: 2, platforms: ["Meta"] });
    if (f.status !== "ready") return;
    expect(f.tried_minor).toBe(5_000);
    expect(Math.abs(f.best!.minor - 3_219)).toBeLessThan(40);
  });

  it("never adds up what two platforms claim: the one the most was spent on, by name", async () => {
    const { ctx, connect } = await business();
    const meta = await connect("meta_ads", "measure");
    const google = await connect("google_ads", "execute");
    await meta("1", 80, half);
    await meta("2", 80, half);
    const alone = await loadAds(ctx);
    // Google claims the same sales again, on a tenth of the spend.
    await google("8", 80, (i) => ({ spend: 300, value: half(i).value * 2, orders: null }));
    const both = await loadAds(ctx);
    expect(both).toEqual(alone);
    expect(both).toMatchObject({ status: "ready", platforms: ["Meta"], tried_minor: 5_000 });
  });

  it("asks for the margin when none is on record, and says nothing without ads", async () => {
    const none = await business(null);
    expect(await loadAds(none.ctx)).toEqual({ status: "none" });
    await (
      await none.connect("meta_ads", "measure")
    )("1", 80, half);
    expect(await loadAds(none.ctx)).toEqual({
      status: "not_yet",
      reason: "margin",
      href: "/intake?ask=5.3a",
    });
  });
});

describe("duel", () => {
  it("reads each ad's own orders", async () => {
    const { ctx, connect } = await business();
    const meta = await connect("meta_ads", "measure");
    await meta("1", 28, () => ({ spend: 1_000, value: 5_000, orders: 1 }));
    await meta("2", 28, (i) => ({ spend: 1_000, value: 0, orders: i % 7 === 0 ? 1 : 0 }));
    expect(await loadDuel(ctx)).toMatchObject({
      status: "ready",
      variant: "over",
      a: { name: "Ad 1", orders: 28, spend_minor: 28_000 },
      b: { name: "Ad 2", orders: 4 },
    });
  });

  it("waits while orders aren't stored yet, and leaves Google's conversions out", async () => {
    const { ctx, connect } = await business();
    const google = await connect("google_ads", "execute");
    await google("8", 28, () => ({ spend: 1_000, value: 5_000, orders: null }));
    await google("9", 28, () => ({ spend: 1_000, value: 5_000, orders: null }));
    expect(await loadDuel(ctx)).toEqual({ status: "none" });
    const meta = await connect("meta_ads", "measure");
    await meta("1", 28, () => ({ spend: 1_000, value: 5_000, orders: null }));
    await meta("2", 28, () => ({ spend: 1_000, value: 5_000, orders: null }));
    expect(await loadDuel(ctx)).toEqual({
      status: "not_yet",
      reason: "measure",
      have: 0,
      need: 14,
    });
  });
});
