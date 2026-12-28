// /plan: Grow · Your marketing plan (TASKS-MARKETING M-1). The next four weeks
// on one page: who first, with what, where, for how much, what is tested and
// the day it is read. Approving it carries nothing out: each post, email and
// ad keeps its own yes (rule 12).

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PlanScreen } from "../../components/marketing-plan/PlanScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("marketingPlan.meta");
  return { title: t("title") };
}

export default function MarketingPlanPage() {
  return <PlanScreen />;
}
