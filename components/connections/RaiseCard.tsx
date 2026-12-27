"use client";

// "Give more access", beside the platforms — TASKS-TEDI 103 (the owner: "a
// place next to them ... where only those thingys pop up where the user can
// upgrade scalex's access"). Only accounts already connected that could be
// given more, and permissions that paused or were given for less. Its button leads to the
// permission's own card: the consent, its scopes and its typed word are
// asked for there and nowhere else (rule 13).

import type { AppLocale } from "../../lib/i18n/locales";
import type { Raise } from "../../lib/execution/raises";
import type { WriteCardId } from "./raise";
import { WRITE_CARDS, isWriteCard } from "./raise";
import { useCn } from "./useCn";
import type { CnTr } from "./words";
import { labelList } from "./words";

/** The account's name on its row: Meta's publishing covers Instagram too where that has no sign-in of its own. */
export function raiseName(
  t: CnTr,
  write: WriteCardId,
  instagramApart: boolean,
  locale: AppLocale,
): string {
  const name = WRITE_CARDS[write].name ?? t(`write.label.${write}`);
  return write === "meta_publish" && !instagramApart
    ? labelList([name, WRITE_CARDS.instagram_publish.name ?? ""], locale)
    : name;
}

export function RaiseCard({
  rows,
  instagramApart,
  why,
  onRaise,
}: {
  rows: readonly Raise[];
  /** Instagram has its own sign-in here, so its own row. */
  instagramApart: boolean;
  /** Why this role can't give access; null when it can. */
  why: string | null;
  onRaise: (write: WriteCardId) => void;
}) {
  const { t, locale } = useCn();
  if (rows.length === 0) return null;
  return (
    <section className="cs cn-raise" id="cn-raise" aria-labelledby="cn-raise-title">
      <header className="cs-head">
        <h2 className="cs-title" id="cn-raise-title">
          {t("raise.title")}
        </h2>
      </header>
      <ul className="cn-raise-list">
        {rows.map(({ write, how }) => {
          if (!isWriteCard(write)) return null;
          const name = raiseName(t, write, instagramApart, locale);
          return (
            <li key={write}>
              <div className="cn-name">
                {name}
                <span className="cn-gives">{t(`raise.does.${write}`)}</span>
                {how === "reconnect" && (
                  <span className="word drift">{t("write.status.paused")}</span>
                )}
              </div>
              <button
                type="button"
                className="prop-btn"
                disabled={why !== null}
                aria-describedby={why === null ? undefined : "cn-raise-why"}
                onClick={() => onRaise(write)}
              >
                {t(how === "allow" ? "raise.allow" : "write.reconnect")}
                <span className="sr-only"> {name}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <footer className="cs-foot">
        {why === null ? t("consent.approval") : <span id="cn-raise-why">{why}</span>}
      </footer>
    </section>
  );
}
