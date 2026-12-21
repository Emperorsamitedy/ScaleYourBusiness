// The report's payment gate (P1-50), as one question: may this business's
// report be generated without a payment now?
//
// Yes when it is paid for, when it already has a report (the cost guard
// returns that one; what payment buys is the expensive generation), or when
// it is one of the team's own marked test stores (D106, the owner,
// 2026-12-10: "this is me my test acc so it gotta be free mate"). A free
// report writes no payment row, so it is never counted as revenue.

import { isTestStore } from "../ladder/test-store";
import { latestReport } from "../report/service";
import { hasPaidReport } from "./stripe";

export type ReportAccess = "paid" | "has_report" | "test_store" | "payment_required";

export async function reportAccess(profileId: string): Promise<ReportAccess> {
  if (await hasPaidReport(profileId)) return "paid";
  if (await latestReport(profileId)) return "has_report";
  if (await isTestStore(profileId)) return "test_store";
  return "payment_required";
}
