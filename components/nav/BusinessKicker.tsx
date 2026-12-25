"use client";

// The line above a heading on the business's own screens: "Fernhill Ceramics ·
// History". The section carries the business's own name, as in the left
// column, and says "Your business" only while no name is known. The screen's
// name is the menu's, so the two always agree. A long name is cut, never the
// screen's.

import { useTranslations } from "next-intl";
import type { NavItemKey } from "./AppFrame";
import { useBusinessName } from "./NavContext";

export function BusinessKicker({ screen }: { screen: NavItemKey }) {
  const t = useTranslations("nav");
  const name = useBusinessName();
  return (
    <>
      <span className="ph-biz" title={name ?? undefined}>
        {name ?? t("group.business")}
      </span>
      {` · ${t(`item.${screen}`)}`}
    </>
  );
}
