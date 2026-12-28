// Reads each campaign's own orders and spend per day. Read-only. Google's
// conversions need not be orders, so its campaigns are left out.

import { PLATFORM_WORDS, loadCampaignSeries, platformOfSeries } from "../../ads/proposals";
import { DUEL_FIGURE, duelFigure } from "../duel";
import { addDays } from "../maths";
import type { Loader } from "../model";

export const loadDuel: Loader<"duel"> = async ({ account_id, today }) => {
  const series = await loadCampaignSeries(
    account_id,
    addDays(today, -DUEL_FIGURE.look_back_days),
    addDays(today, -1),
  );
  const counted = series.filter((c) => platformOfSeries(c) !== "google" && c.days.length > 0);
  if (counted.length === 0) return { status: "none" };
  const f = duelFigure(
    counted.map((c) => ({
      platform: PLATFORM_WORDS[platformOfSeries(c)].name,
      name: c.campaign_name,
      currency: c.currency,
      days: c.days.map((d) => ({
        date: d.date,
        spend_minor: d.spend_minor,
        orders: d.orders ?? null,
      })),
    })),
  );
  return "reason" in f ? { status: "not_yet", ...f } : { status: "ready", ...f };
};
