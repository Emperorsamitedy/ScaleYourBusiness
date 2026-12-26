"use client";

// On the fact sheet, beside what is still open: the socials and tools the
// person said they use and has not connected (TASKS-TEDI item 26). The same
// list as the bell's, the one the frame holds, so putting one away in either
// place puts it away in both. Nothing to connect draws nothing.

import { useTranslations } from "next-intl";
import { ConnectLink } from "../nav/ConnectLink";
import { useConnectReminders } from "../nav/NavContext";

export function ToConnect() {
  const t = useTranslations("factsheet.toConnect");
  const { shown, putAway } = useConnectReminders();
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
              <ConnectLink
                className="fs-btn"
                href={c.href}
                aria-label={t("connectNamed", { name: c.name })}
              >
                {t("connect")}
              </ConnectLink>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
