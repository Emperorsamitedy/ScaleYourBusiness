"use client";

// On the fact sheet, beside what is still open: the socials and tools the
// person said they use and has not connected (TASKS-TEDI item 26). The same
// list as the bell's, from the same read (/api/nav), so putting one away in
// either place puts it away in both. Nothing to connect draws nothing.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { NavCounts } from "../../app/api/nav/route";
import type { ConnectReminder } from "../../lib/connectors/named-tools";
import { usePutAway } from "../nav/usePutAway";

export function ToConnect() {
  const t = useTranslations("factsheet.toConnect");
  const [reminders, setReminders] = useState<ConnectReminder[]>([]);
  const load = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch("/api/nav");
      if (res.ok) setReminders(((await res.json()) as NavCounts).to_connect ?? []);
    } catch {
      // The reminder is an extra: without it the fact sheet is whole.
    }
  }, []);
  useEffect(() => void load(), [load]);
  const { shown, putAway } = usePutAway(reminders);
  if (shown.length === 0) return null;
  return (
    <section className="fs-card fs-open" aria-labelledby="fs-connect-h">
      <h2 id="fs-connect-h">{t("heading")}</h2>
      <p className="fs-lead">{t("lede")}</p>
      <ul className="fs-gaps">
        {shown.map((c) => (
          <li key={c.platform}>
            <p className="fs-gap-q">{c.name}</p>
            <span className="fs-connect-acts">
              <button
                type="button"
                className="fs-link"
                aria-label={t("putAwayNamed", { name: c.name })}
                onClick={() => void putAway(c.platform)}
              >
                {t("putAway")}
              </button>
              <Link
                className="fs-btn"
                href={c.href}
                aria-label={t("connectNamed", { name: c.name })}
              >
                {t("connect")}
              </Link>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
