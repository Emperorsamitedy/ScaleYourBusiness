// The business's daily sales, from ONE connection: a shop and a card account
// can both report one sale, so two are never added. Read-only.

import { and, eq, gte, inArray, lte, or } from "drizzle-orm";
import { db } from "../../../db";
import { connections, metricObservations } from "../../../db/schema";
import { BOOKINGS_IMPORT_PROVIDER } from "../../bookings/source";
import { SELLS_KEY, TYPE_KEY, sourceLabel } from "../../charts/load";
import { CHART_ARCHETYPES, archetypeFor } from "../../charts/profiles";
import { isOwnersAnswer } from "../../core/source-ref";
import { readCurrentField } from "../../profile/field-store";
import { addDays } from "../maths";
import type { Loader } from "../model";
import { PARTS_FIGURE, partsFigure } from "../parts";

const METRICS = ["revenue.daily", "booking_revenue.daily"];

export const loadParts: Loader<"parts"> = async ({ account_id, profile_id, today }) => {
  const rows = await db
    .select({
      connection_id: metricObservations.connection_id,
      provider: connections.provider,
      metric_key: metricObservations.metric_key,
      dimensions: metricObservations.dimensions,
      period_date: metricObservations.period_date,
      value_minor: metricObservations.value_minor,
      currency: metricObservations.currency,
    })
    .from(metricObservations)
    .innerJoin(connections, eq(connections.id, metricObservations.connection_id))
    .where(
      and(
        eq(connections.account_id, account_id),
        or(eq(connections.purpose, "measure"), eq(connections.purpose, "import")),
        inArray(metricObservations.metric_key, METRICS),
        gte(
          metricObservations.period_date,
          addDays(today, -(PARTS_FIGURE.window_days + PARTS_FIGURE.fresh_days)),
        ),
        lte(metricObservations.period_date, addDays(today, -1)),
      ),
    );
  interface Group {
    provider: string;
    metric: string;
    currency: string;
    values: Map<string, number>;
  }
  const groups = new Map<string, Group>();
  for (const r of rows) {
    // Business-wide rows only: one sliced by product or channel would count twice.
    if (!Object.keys(r.dimensions ?? {}).every((k) => k === "currency")) continue;
    if (r.value_minor === null || !r.currency) continue;
    const currency = r.currency.toUpperCase();
    const key = `${r.connection_id}|${r.metric_key}|${currency}`;
    const g = groups.get(key) ?? {
      provider: r.provider,
      metric: r.metric_key,
      currency,
      values: new Map<string, number>(),
    };
    g.values.set(r.period_date, Number(r.value_minor));
    groups.set(key, g);
  }
  if (groups.size === 0) return { status: "not_yet", reason: "sales", href: "/connections" };

  const [type, sells] = await Promise.all([
    readCurrentField<unknown>(profile_id, TYPE_KEY),
    readCurrentField<unknown>(profile_id, SELLS_KEY),
  ]);
  // Takings or bookings first: this kind of business's own order, held as data.
  const order = CHART_ARCHETYPES[
    archetypeFor(
      isOwnersAnswer(type) ? type.value : null,
      isOwnersAnswer(sells) ? sells.value : null,
    )
  ].price.map((p) => p.metric as string);
  const rank = (g: Group) => (order.includes(g.metric) ? order.indexOf(g.metric) : order.length);
  const g = [...groups.values()].sort(
    (a, b) => rank(a) - rank(b) || b.values.size - a.values.size,
  )[0]!;

  const r = partsFigure(g.values, today);
  if (r.status === "not_yet") return r.reason === "stale" ? { ...r, href: "/connections" } : r;
  return {
    status: "ready",
    ...r.figure,
    source: sourceLabel(g.provider),
    ...(g.provider === BOOKINGS_IMPORT_PROVIDER ? { source_key: "bookings" as const } : {}),
    currency: g.currency,
  };
};
