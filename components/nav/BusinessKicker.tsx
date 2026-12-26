"use client";

// The line above a heading on the business's own screens: "Fernhill Ceramics ·
// History". Only on a phone, where neither the name nor the menu is on
// screen: beside the left column, which has both right there, it said the same
// words twice (TASKS-TEDI item 72), so it is not drawn (app/sheet.css,
// `.ph-here`). It says "Your business" only while no name is known. The
// screen's name is the menu's, so the two always agree. A long name is cut,
// never the screen's. A heading that is the screen's own name stands under the
// business's name alone. Settings' pages keep "Settings", the way back to it,
// at every width.

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { NavItemKey } from "./AppFrame";
import { useBusinessName } from "./NavContext";

export function BusinessKicker({ screen }: { screen?: NavItemKey }) {
  const t = useTranslations("nav");
  const name = useBusinessName();
  return (
    <span className="ph-here">
      <span className="ph-biz" title={name ?? undefined}>
        {name ?? t("group.business")}
      </span>
      {screen && ` · ${t(`item.${screen}`)}`}
    </span>
  );
}

/** The same line on a page of Settings: the way back to it, never the page's own heading again. */
export function SettingsKicker() {
  const t = useTranslations("nav");
  return (
    <>
      <BusinessKicker />
      <span className="ph-here">{" · "}</span>
      <Link href="/settings">{t("item.settings")}</Link>
    </>
  );
}
