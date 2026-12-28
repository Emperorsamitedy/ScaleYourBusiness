// Reads one month of money for lib/graphs/flow.ts: the Cash flow screen's own
// inputs, the pieces sold by the sales' own source, and what the connected ad
// accounts spent. Read-only.

import { and, eq, gte, inArray, isNull, like, lt, or } from "drizzle-orm";
import { db } from "../../../db";
import { connections, fieldRecords, metricObservations } from "../../../db/schema";
import { loadCashInputs } from "../../cash/load";
import { sourceLabel } from "../../charts/load";
import { EXECUTE_READ_PROVIDERS } from "../../connectors/execute-reads";
import { saidNone } from "../../profile/named-rows";
import { readCurrentField } from "../../profile/field-store";
import { flowFigure, type FlowInputs } from "../flow";
import { addDays } from "../maths";
import type { Loader } from "../model";

/** Thirteen weeks back, or the whole of last month from any day of this one. */
const READ_DAYS = 100;

export const loadFlow: Loader<"flow"> = async ({ account_id, profile_id, now, today }) => {
  const cash = await loadCashInputs(account_id, profile_id, now);
  const [none, rows, refs] = await Promise.all([
    readCurrentField<unknown>(profile_id, "costs.fixed_monthly"),
    db
      .select({
        connection_id: connections.id,
        provider: connections.provider,
        metric: metricObservations.metric_key,
        day: metricObservations.period_date,
        value_minor: metricObservations.value_minor,
        value_num: metricObservations.value_num,
        currency: metricObservations.currency,
        dimensions: metricObservations.dimensions,
      })
      .from(metricObservations)
      .innerJoin(connections, eq(connections.id, metricObservations.connection_id))
      .where(
        and(
          eq(connections.account_id, account_id),
          or(
            inArray(connections.purpose, ["measure", "import"]),
            and(
              eq(connections.purpose, "execute"),
              inArray(connections.provider, [...EXECUTE_READ_PROVIDERS]),
            ),
          ),
          inArray(metricObservations.metric_key, ["units.daily", "ad_spend.daily"]),
          gte(metricObservations.period_date, addDays(today, -READ_DAYS)),
          lt(metricObservations.period_date, today),
        ),
      ),
    db
      .select({ key: fieldRecords.field_key, value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profile_id),
          isNull(fieldRecords.superseded_at),
          like(fieldRecords.field_key, `offers.%.product_ref.${cash.revenue?.provider ?? ""}`),
        ),
      ),
  ]);

  const offers = new Map(cash.offers.map((o) => [o.key, o]));
  const byRef = new Map(
    refs.flatMap((r) => {
      const ref = (r.value as { product_ref?: unknown } | null)?.product_ref;
      const offer = offers.get(r.key.split(".").slice(0, 2).join("."));
      return typeof ref === "string" && offer ? [[ref, offer] as const] : [];
    }),
  );
  // The pieces sold, by one connection of the source that measured the sales.
  const sold = rows.filter(
    (r) =>
      r.metric === "units.daily" &&
      cash.revenue?.metric === "revenue.daily" &&
      r.provider === cash.revenue.provider &&
      typeof r.dimensions?.product_ref === "string",
  );
  const count = new Map<string, number>();
  for (const r of sold) count.set(r.connection_id, (count.get(r.connection_id) ?? 0) + 1);
  // Two shops of one kind: which one the sales are isn't known here, so no split.
  const units: FlowInputs["units"] =
    count.size !== 1
      ? []
      : sold.map((r) => {
          const offer = byRef.get(r.dimensions!.product_ref as string);
          return {
            day: r.day,
            name: offer?.name ?? null,
            price_minor: offer?.price?.amount_minor ?? null,
            units: Number(r.value_num ?? 0),
          };
        });
  const got = flowFigure({
    cash,
    no_bills: none !== null && saidNone(none),
    units,
    ads: rows
      .filter(
        (r) =>
          r.metric === "ad_spend.daily" &&
          r.value_minor !== null &&
          r.currency &&
          Object.keys(r.dimensions ?? {}).every((k) => k === "currency"),
      )
      .map((r) => ({
        day: r.day,
        source: sourceLabel(r.provider),
        currency: r.currency!.toUpperCase(),
        amount_minor: Number(r.value_minor),
      })),
  });
  return "status" in got ? got : { status: "ready", ...got };
};
