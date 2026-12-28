// Sales by the hour from ONE connection, in the business's own clock. The
// clock, the trading day and the change to summer time are lib/hours' own.
// Read-only: the timezone is read or worked out from the country, never written.

import { and, eq, gte, inArray, lte, or } from "drizzle-orm";
import { db } from "../../../db";
import { connections, metricObservations } from "../../../db/schema";
import { sourceLabel } from "../../charts/load";
import { isOwnersAnswer } from "../../core/source-ref";
import { COUNTRY_KEY, TIMEZONE_KEY, isValidZone, zoneForCountry } from "../../hours/timezone";
import { localParts, tradingSlot } from "../../hours/trading";
import { readCurrentField } from "../../profile/field-store";
import { HOURS_FIGURE, hoursFigure } from "../hours";
import { addDays } from "../maths";
import type { Loader } from "../model";

const PAIRS = [
  { hourly: "revenue.hourly", daily: "revenue.daily", measure: "sales" },
  { hourly: "orders.hourly", daily: "orders.daily", measure: "orders" },
] as const;

async function zoneOf(profileId: string): Promise<string | null> {
  const own = await readCurrentField<unknown>(profileId, TIMEZONE_KEY);
  if (own && typeof own.value === "string" && isValidZone(own.value)) return own.value;
  const country = await readCurrentField<unknown>(profileId, COUNTRY_KEY);
  return isOwnersAnswer(country) && typeof country.value === "string"
    ? zoneForCountry(country.value).zone
    : null;
}

export const loadHours: Loader<"hours"> = async ({ account_id, profile_id, today }) => {
  const days = HOURS_FIGURE.weeks * 7;
  const to = addDays(today, -1);
  const from = addDays(to, -(days + 14));
  const rows = await db
    .select({
      connection_id: metricObservations.connection_id,
      provider: connections.provider,
      metric_key: metricObservations.metric_key,
      period_date: metricObservations.period_date,
      dimensions: metricObservations.dimensions,
      value_minor: metricObservations.value_minor,
      value_num: metricObservations.value_num,
      currency: metricObservations.currency,
    })
    .from(metricObservations)
    .innerJoin(connections, eq(connections.id, metricObservations.connection_id))
    .where(
      and(
        eq(connections.account_id, account_id),
        or(eq(connections.purpose, "measure"), eq(connections.purpose, "import")),
        inArray(
          metricObservations.metric_key,
          PAIRS.flatMap((p) => [p.hourly, p.daily]),
        ),
        gte(metricObservations.period_date, addDays(from, -1)),
        lte(metricObservations.period_date, today),
      ),
    );
  // One connection, one currency; money where it is measured by the hour, else orders.
  for (const pair of PAIRS) {
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      if (r.metric_key !== pair.hourly || r.dimensions?.["hour_utc"] === undefined) continue;
      if (!Object.keys(r.dimensions).every((k) => k === "currency" || k === "hour_utc")) continue;
      const key = `${r.connection_id}|${r.currency ?? ""}`;
      const g = groups.get(key);
      if (g) g.push(r);
      else groups.set(key, [r]);
    }
    const mine = [...groups.values()].sort((a, b) => b.length - a.length)[0];
    if (!mine) continue;
    const zone = await zoneOf(profile_id);
    if (zone === null) return { status: "not_yet", reason: "zone", href: "/hours" };
    const { connection_id, provider, currency } = mine[0]!;
    // A day counts as measured when its daily total was: a day with no sale is a zero, not a gap.
    const covered = rows
      .filter(
        (r) =>
          r.metric_key === pair.daily &&
          r.connection_id === connection_id &&
          (r.currency ?? null) === (currency ?? null) &&
          Object.keys(r.dimensions ?? {}).every((k) => k === "currency") &&
          r.period_date <= to,
      )
      .map((r) => r.period_date)
      .sort();
    const last = covered.at(-1);
    if (last === undefined) continue;
    const first = addDays(last, -(days - 1));
    const byDay = new Map<string, Map<number, number>>();
    for (const r of mine) {
      const at = new Date(`${r.period_date}T${r.dimensions!["hour_utc"]}:00:00Z`);
      const slot = tradingSlot(localParts(at, zone));
      if (slot.day < first || slot.day > last) continue;
      const v = pair.measure === "sales" ? Number(r.value_minor ?? 0) : Number(r.value_num ?? 0);
      const hours = byDay.get(slot.day) ?? new Map<number, number>();
      hours.set(slot.hour, (hours.get(slot.hour) ?? 0) + v);
      byDay.set(slot.day, hours);
    }
    const r = hoursFigure(
      byDay,
      covered.filter((d) => d >= first),
    );
    if (r.status === "not_yet") return r;
    return {
      status: "ready",
      ...r.figure,
      source: sourceLabel(provider),
      measure: pair.measure,
      currency: pair.measure === "sales" ? currency : null,
    };
  }
  return { status: "not_yet", reason: "hourly", href: "/connections" };
};
