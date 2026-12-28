// Reads the Cash flow screen's own forecast and the sales behind it. Read-only.

import { loadCashInputs } from "../../cash/load";
import { CASH, forecastCash } from "../../cash/model";
import { cashFigure } from "../cash";
import type { Loader } from "../model";

export const loadCash: Loader<"cash"> = async ({ account_id, profile_id, now }) => {
  const inputs = await loadCashInputs(account_id, profile_id, now);
  const f = forecastCash(inputs);
  if (f.status === "ready") return { status: "ready", ...cashFigure(f, inputs.revenue!.values) };
  if (f.reason === "too_little") {
    return {
      status: "not_yet",
      reason: "weeks",
      have: f.history?.complete_weeks ?? 0,
      need: CASH.min_weeks,
    };
  }
  if (f.reason === "no_history")
    return { status: "not_yet", reason: "sales", href: "/connections" };
  return { status: "not_yet", reason: f.reason, href: f.needs[0]?.href ?? "/cash" };
};
