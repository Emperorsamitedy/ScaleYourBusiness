// The business's own economics, and what one product was priced at and sold,
// for the figures on the Prices and What-if screens. Read-only: the engine
// runs over a view of the current facts, and nothing is frozen or written,
// unlike the simulator's snapshot.

import { and, asc, eq, gte, inArray, isNull, like, or } from "drizzle-orm";
import { db } from "../../../db";
import {
  accounts,
  businessProfiles,
  connections,
  costItems,
  fieldRecords,
  metricObservations,
  offers,
} from "../../../db/schema";
import { isMeasuredSource } from "../../connectors/measured";
import { isOwnersAnswer } from "../../core/source-ref";
import {
  computeEconomics,
  perSaleMinor,
  type EconomicsResult,
} from "../../economics/unit-economics";
import { rowToField, type FieldRecordRow } from "../../profile/field-codec";
import { rowsStillNamed } from "../../profile/named-rows";
import { addDays } from "../maths";
import { spansOf, type DailyUnits, type PriceSpan } from "../prices";
import { saleCostsOf, type SaleCosts } from "../product";

/** Where a price, a cost or a monthly bill is asked. */
export const ASK_OFFERS = "/intake?ask=3.1";
export const ASK_BILLS = "/intake?ask=5.1";
/** Sales are read this far back. */
const DAYS_BACK = 1100;

export interface ProfileEconomics {
  economics: EconomicsResult;
  sale: SaleCosts;
  /** Offers whose sales the shop counted, rather than the owner said. */
  counted: ReadonlySet<string>;
  /** False when a cost that comes with each sale has no amount the engine could use. */
  sale_known: boolean;
}

export async function loadEconomics(profileId: string): Promise<ProfileEconomics | null> {
  const [profile] = await db
    .select({ currency: accounts.reporting_currency })
    .from(businessProfiles)
    .innerJoin(accounts, eq(accounts.id, businessProfiles.account_id))
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return null;
  const [rows, spine, costs] = await Promise.all([
    db
      .select()
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          isNull(fieldRecords.superseded_at),
          or(
            eq(fieldRecords.field_key, "revenue.order_count_monthly"),
            like(fieldRecords.field_key, "offers.%"),
            like(fieldRecords.field_key, "costs.%"),
          ),
        ),
      ),
    db
      .select({ id: offers.id, kind: offers.kind })
      .from(offers)
      .where(eq(offers.profile_id, profileId)),
    db
      .select({ id: costItems.id, kind: costItems.bucket })
      .from(costItems)
      .where(eq(costItems.profile_id, profileId)),
  ]);
  const facts = new Map(
    rows.map((r) => [r.field_key, rowToField<unknown>(r as unknown as FieldRecordRow)]),
  );
  const named = rowsStillNamed(
    "cost_items",
    costs,
    (key) => facts.get(key),
    (c) => c.kind,
  );
  const economics = computeEconomics(
    {
      summary: {
        id: "current",
        profile_id: profileId,
        taken_at: new Date().toISOString(),
        content_hash: "",
        fact_count: facts.size,
        entity_count: spine.length + costs.length,
        reason: "manual",
      },
      facts,
      entities: [
        ...spine.map((o) => ({ spine: "offers", id: o.id, kind: o.kind as string })),
        ...named.map((c) => ({ spine: "cost_items", id: c.id, kind: c.kind as string })),
      ],
    },
    profile.currency,
  );
  const each = economics.costs_per_sale?.value ?? null;
  const kinds = new Map(named.map((c) => [c.id as string, c.kind as string]));
  const uncounted = economics.refusals.find((r) => r.what === "break-even")?.missing ?? [];
  return {
    economics,
    sale_known: !uncounted.some((k) => kinds.get(k.split(".")[1] ?? "") === "variable"),
    sale: saleCostsOf(each, each ? perSaleMinor(each, 0) : 0),
    counted: new Set(
      spine
        .map((o) => o.id)
        .filter((id) => isMeasuredSource(facts.get(`offers.${id}.volume_period`)?.source)),
    ),
  };
}

/**
 * Every price the product was recorded at, and its sales by day. The sales are
 * ONE connection's, the one read for the most days, never two added up; null
 * when no shop the owner matched this product to counts its sales.
 */
export async function loadPriceHistory(
  ctx: { account_id: string; profile_id: string; today: string },
  offerId: string,
  currency: string,
): Promise<{ spans: PriceSpan[]; daily: DailyUnits | null }> {
  const key = `offers.${offerId}.price`;
  const refs = `offers.${offerId}.product_ref.`;
  const yesterday = addDays(ctx.today, -1);
  const from = addDays(ctx.today, -DAYS_BACK);
  const [records, matches, conns] = await Promise.all([
    db
      .select()
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, ctx.profile_id), eq(fieldRecords.field_key, key)))
      .orderBy(asc(fieldRecords.recorded_at)),
    db
      .select({ key: fieldRecords.field_key, value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, ctx.profile_id),
          like(fieldRecords.field_key, `${refs}%`),
          isNull(fieldRecords.superseded_at),
        ),
      ),
    db
      .select({ id: connections.id, provider: connections.provider })
      .from(connections)
      .where(and(eq(connections.account_id, ctx.account_id), eq(connections.purpose, "measure"))),
  ]);
  const spans = spansOf(
    records.map((r) => {
      const f = rowToField<unknown>(r as unknown as FieldRecordRow);
      const v = f.value as { amount_minor?: unknown; currency?: unknown } | null;
      const known = isOwnersAnswer(f) || isMeasuredSource(f.source);
      return {
        day: new Date(r.observed_at).toISOString().slice(0, 10),
        price_minor:
          known && v?.currency === currency && typeof v.amount_minor === "number"
            ? v.amount_minor
            : null,
      };
    }),
    yesterday,
  );
  const refOf = new Map(
    matches.map((m) => [
      m.key.slice(refs.length),
      (m.value as { product_ref?: unknown } | null)?.product_ref,
    ]),
  );
  const shops = conns.filter((c) => typeof refOf.get(c.provider) === "string");
  if (shops.length === 0 || spans.length === 0) return { spans, daily: null };

  const rows = await db
    .select({
      connection_id: metricObservations.connection_id,
      metric: metricObservations.metric_key,
      dimensions: metricObservations.dimensions,
      day: metricObservations.period_date,
      n: metricObservations.value_num,
    })
    .from(metricObservations)
    .where(
      and(
        inArray(
          metricObservations.connection_id,
          shops.map((c) => c.id),
        ),
        inArray(metricObservations.metric_key, ["orders.daily", "units.daily"]),
        gte(metricObservations.period_date, spans[0]!.from > from ? spans[0]!.from : from),
      ),
    );
  let best: { units: Map<string, number>; read: Set<string> } | null = null;
  for (const c of shops) {
    const units = new Map<string, number>();
    const read = new Set<string>();
    for (const r of rows) {
      if (r.connection_id !== c.id || r.day > yesterday) continue;
      const dims = (r.dimensions ?? {}) as Record<string, unknown>;
      if (r.metric === "orders.daily") {
        if (Object.keys(dims).length === 0) read.add(r.day);
      } else if (dims.product_ref === refOf.get(c.provider))
        units.set(r.day, (units.get(r.day) ?? 0) + Number(r.n ?? 0));
    }
    if (best === null || read.size > best.read.size) best = { units, read };
  }
  return { spans, daily: best && best.units.size > 0 ? best : null };
}
