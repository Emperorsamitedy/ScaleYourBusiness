// /site/outside — the business seen from outside (items 69 and 51 of
// TASKS-TEDI). Opening it reads the database only; looking and listing are
// POST /api/outside.

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { OutsideScreen } from "../../../components/site/OutsideScreen";
import { resolveAccess } from "../../../lib/auth/access";
import { requestLocale } from "../../../lib/i18n/server";
import { outsideView } from "../../../lib/research/outside-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("outside.meta");
  return { title: t("title") };
}
export const dynamic = "force-dynamic";

export default async function OutsidePage() {
  const access = await resolveAccess();
  const view = access ? await outsideView(access, await requestLocale()) : null;
  return <OutsideScreen initial={view} />;
}
