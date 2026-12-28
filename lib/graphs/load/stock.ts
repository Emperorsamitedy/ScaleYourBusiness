// Reads the Stock screen's own judgement of each item (its rate, delivery time
// and warning) and the item's counts on record. Read-only.

import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "../../../db";
import { metricObservations } from "../../../db/schema";
import { loadCover } from "../../stock/cover-load";
import { stockApplies } from "../../stock/load";
import { addDays } from "../maths";
import type { Loader } from "../model";
import { STOCK_FIGURE, pickItem, stockFigure } from "../stock";

export const loadStock: Loader<"stock"> = async ({ account_id, profile_id, now, subject }) => {
  if (!(await stockApplies(profile_id))) return { status: "none" };
  const view = await loadCover(account_id, profile_id, now);
  if (view.rows.length === 0) return { status: "not_yet", reason: "counts", href: "/connections" };
  const row = pickItem(view.rows, view.warnings, subject);
  if (!row) {
    const early = view.rows.find((r) => r.cover.status === "too_little");
    const s = early?.cover.sell_through;
    if (early && s?.status === "too_little") {
      return { status: "not_yet", reason: "days", have: s.covered_days, need: s.needed_days / 2 };
    }
    return {
      status: "not_yet",
      reason: view.rows.every((r) => r.item.on_hand <= 0) ? "soldOut" : "noSales",
      href: "/stock",
    };
  }
  if (row.item.on_hand <= 0) return { status: "not_yet", reason: "soldOut", href: "/stock" };
  if (row.cover.status === "no_sales") {
    return { status: "not_yet", reason: "noSales", href: "/stock" };
  }
  const st = row.cover.sell_through;
  if (row.cover.status === "too_little") {
    return {
      status: "not_yet",
      reason: "days",
      ...(st.status === "too_little" ? { have: st.covered_days, need: st.needed_days / 2 } : {}),
    };
  }
  const counts = await db
    .select({ day: metricObservations.period_date, units: metricObservations.value_num })
    .from(metricObservations)
    .where(
      and(
        eq(metricObservations.connection_id, row.item.connection_id),
        eq(metricObservations.metric_key, "stock.on_hand"),
        gte(metricObservations.period_date, addDays(row.item.as_of, -STOCK_FIGURE.past)),
        sql`${metricObservations.dimensions}->>'product_ref' = ${row.item.ref}`,
      ),
    );
  const f = stockFigure({
    item: row.item,
    cover: row.cover,
    today: view.today,
    source: row.source,
    counts: counts.flatMap((c) =>
      c.units === null ? [] : [{ day: c.day, units: Number(c.units) }],
    ),
  });
  return f ? { status: "ready", ...f } : { status: "not_yet", reason: "noSales", href: "/stock" };
};
