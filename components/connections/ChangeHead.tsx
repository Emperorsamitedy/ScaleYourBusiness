"use client";

// The top of a platform's permission to change things, in that platform's own
// row (TASKS-TEDI 142): what is asked, one plain line of what it means there,
// and where it stands. The permission itself (its consent, its typed word, its
// refusals) is each section's own, and stays apart from reading (rule 13).

import type { ReactNode } from "react";
import type { AppLocale } from "../../lib/i18n/locales";
import { CardState } from "./LiveWord";
import type { WriteCardId } from "./raise";
import { WRITE_CARDS } from "./raise";
import { useCn } from "./useCn";

export function ChangeHead({
  card,
  titleId,
  held,
  none,
  earlier = null,
  locale,
  children,
}: {
  card: WriteCardId;
  titleId: string;
  held: { status: string; created_at: string } | null;
  /** What it says with nothing held, where that isn't "Not allowed yet". */
  none?: string;
  /** Said in place of what it may do, where it was given for less than that. */
  earlier?: string | null;
  locale: AppLocale;
  /** Its button. */
  children?: ReactNode;
}) {
  const { t } = useCn("connections.change");
  const works = held?.status === "connected";
  return (
    <header className="cn-write-head">
      <div>
        <h3 className="cs-title" id={titleId}>
          {t(WRITE_CARDS[card].reads === "together" ? "titleBoth" : "title")}
        </h3>
        <p className="cn-change-line">
          {works && earlier !== null ? earlier : t(`${works ? "may" : "does"}.${card}`)}
        </p>
        <CardState held={held} none={none} locale={locale} />
      </div>
      {children}
    </header>
  );
}
