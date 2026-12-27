"use client";

// The pages of another place that go with the open one, in one line of text
// links (TASKS-TEDI 24): Test an idea from Report and Goals, and back. Pages
// of the same place stand together in the second column and are not repeated
// here. Which ones is the frame's to say (AppFrame nearItems), so a screen
// this business does not have is never offered. It stands under the page's
// title (PageHead) and at the report's foot, and draws nothing elsewhere.

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRelated } from "./NavContext";
import type { RelatedLink } from "./NavContext";
import "../../app/grow.css";

export function RelatedLinks() {
  const links = useRelated();
  return links.length > 0 ? <Links links={links} /> : null;
}

function Links({ links }: { links: readonly RelatedLink[] }) {
  const t = useTranslations("nav");
  return (
    <nav className="gw-tabs noprint" aria-label={t("related")}>
      {links.map((l) => (
        <Link key={l.href} href={l.href}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
