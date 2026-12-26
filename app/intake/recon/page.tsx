// /intake/recon — read an operating business's own pages into proposed
// answers, for the owner to confirm (specs/recon-v1.md).

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { ReconScreen } from "../../../components/intake/Recon";
import { siteAddress } from "../../../lib/entry/read-site";
import { ENTRY_SITE_COOKIE } from "../../../lib/journey/entry-wires";
import "../../start.css";
import "../../recon.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("recon");
  return { title: t("title") };
}

export default async function ReconPage() {
  // The website typed into the free check within the hour: filled in, never read by itself.
  const typed = (await cookies()).get(ENTRY_SITE_COOKIE)?.value;
  return <ReconScreen website={typed && siteAddress(typed) ? typed : ""} />;
}
