// /intake/recon — read an operating business's own pages into proposed
// answers, for the owner to confirm (specs/recon-v1.md).

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ReconScreen } from "../../../components/intake/Recon";
import "../../start.css";
import "../../recon.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("recon");
  return { title: t("title") };
}

export default function ReconPage() {
  return <ReconScreen />;
}
