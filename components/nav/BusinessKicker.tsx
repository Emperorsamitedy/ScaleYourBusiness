"use client";

// The line above a heading on the business's own screens: "Fernhill Ceramics ·
// History". The section carries the business's own name, as in the left
// column, and says "Your business" only while no name is known. The screen's
// name is the menu's, so the two always agree. A long name is cut, never the
// screen's. Settings says its own name in its heading, so there the line is
// the business's name alone, and Settings' pages say "Fernhill Ceramics ·
// Settings", the way back to it.

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { NavItemKey } from "./AppFrame";
import { useBusinessName } from "./NavContext";

export function BusinessKicker({ screen }: { screen?: NavItemKey }) {
  const t = useTranslations("nav");
  const name = useBusinessName();
  return (
    <>
      <span className="ph-biz" title={name ?? undefined}>
        {name ?? t("group.business")}
      </span>
      {screen && ` · ${t(`item.${screen}`)}`}
    </>
  );
}

/** The same line on a page of Settings: the way back to it, never the page's own heading again. */
export function SettingsKicker() {
  const t = useTranslations("nav");
  return (
    <>
      <BusinessKicker />
      {" · "}
      <Link href="/settings">{t("item.settings")}</Link>
    </>
  );
}
