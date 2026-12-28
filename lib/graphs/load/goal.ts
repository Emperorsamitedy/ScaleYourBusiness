// Reads a goal's measure and the daily series it is judged by, the way the
// Goals screen does (lib/care/charts.ts, lib/trust/series.ts). Read-only.

import { loadGoalCharts } from "../../care/charts";
import { GOAL_METRICS } from "../../care/goal-measure";
import { isProviderId } from "../../connectors/scopes";
import { getProvider } from "../../connectors/registry";
import { dailySeries } from "../../trust/series";
import { goalFigure, pickGoal } from "../goal";
import { addDays } from "../maths";
import type { Loader } from "../model";

/** Weeks read: the longest stretch the sum uses, set against the year before it. */
const WEEKS = 80;

export const loadGoal: Loader<"goal"> = async ({ profile_id, now, today, subject }) => {
  const charts = await loadGoalCharts(profile_id, now);
  const goal = pickGoal(charts, today, subject);
  if (!goal) return { status: "not_yet", reason: "goal", href: "/progress" };
  if (goal.unconnected) return { status: "not_yet", reason: "source", href: "/connections" };
  const yesterday = addDays(today, -1);
  const to = goal.deadline < yesterday ? goal.deadline : yesterday;
  const series = await dailySeries(
    profile_id,
    GOAL_METRICS[goal.metric].series,
    addDays(to, -7 * WEEKS + 1),
    to,
  );
  if (!series || series.values.size === 0) {
    return { status: "not_yet", reason: "source", href: "/connections" };
  }
  // One currency, and the goal's own (rule 1).
  if (series.currencies.size > 1 || (goal.currency && series.currency !== goal.currency)) {
    return { status: "not_yet", reason: "currency", href: "/progress" };
  }
  const label = (p: string) => (isProviderId(p) ? getProvider(p).label : p);
  const r = goalFigure({
    goal_id: goal.goal_id,
    measure: goal,
    values: series.values,
    today,
    source: [...series.providers].sort().map(label).join(", "),
  });
  if (r.status === "ready") return { status: "ready", ...r.figure };
  if (r.reason === "gap") return { status: "not_yet", reason: "gap", href: "/connections" };
  return { status: "not_yet", reason: r.reason, have: r.have, need: r.need };
};
