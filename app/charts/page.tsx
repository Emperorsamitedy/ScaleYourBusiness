// /charts: the business in up to thirteen figures (specs/chart-screens/advanced,
// approved by the owner 2026-12-28). Server wrapper; the screen reads
// GET /api/graphs.

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ChartsScreen } from "../../components/graphs/ChartsScreen";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("graphs.screen.meta");
  return { title: t("title") };
}

export default function ChartsPage() {
  return <ChartsScreen />;
}
