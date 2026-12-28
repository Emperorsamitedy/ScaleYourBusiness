// The plan's stored JSON as this module writes it (TASKS-MARKETING M-1). The
// table itself names no type from here: db/schema.ts is reached by the public
// support and unsubscribe routes, whose import fences keep every other module out.

import type { marketingPlans } from "../../db/schema";
import type { MarketingPlanBody, TestResult } from "./types";

type Row = typeof marketingPlans.$inferSelect;

export type PlanRow = Omit<Row, "body" | "result"> & {
  body: MarketingPlanBody;
  result: TestResult | null;
};

/** A row, or the part of one that was asked for, with its JSON typed. Only this module writes it. */
export const storedPlan = <K extends keyof Row>(row: Pick<Row, K>): Pick<PlanRow, K> =>
  row as Pick<PlanRow, K>;
