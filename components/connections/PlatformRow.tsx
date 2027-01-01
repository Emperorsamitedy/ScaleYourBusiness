"use client";

// One platform's row on /connections: its name and what it gives, where it
// stands, and its one button. What opens under it is ConnectionsScreen's.

import { Check } from "lucide-react";
import type { Access, ListRow } from "./rows";
import { LiveWord } from "./LiveWord";
import { useCn } from "./useCn";

/** What the owner said about needing it: "own" is on their list, "not_needed" was taken off it. */
export type Need = "own" | "not_needed" | null;

/** Where a platform stands, at a glance. */
function Standing({ row, own }: { row: ListRow; own: boolean }) {
  const { t } = useCn();
  if (row.unread) return <>{t("panel.unread")}</>;
  if (!row.available) return <>{t("status.unavailable")}</>;
  // Said only of the owner's own: on every other row "Connect" says it.
  if (!row.held) return own ? <>{t("status.notConnected")}</> : null;
  if (row.broken) return <span className="word alarm">{t("status.needsFixing")}</span>;
  const read =
    row.read === "failed"
      ? t("status.readFailed")
      : row.read === "never"
        ? t("status.notRead")
        : row.at !== null
          ? t("panel.readAt", { at: row.at })
          : null;
  return (
    <>
      {row.reading ? <LiveWord>{t("status.connected")}</LiveWord> : t("status.notReading")}
      {read !== null && <span className="cn-at">{read}</span>}
      {row.changes && <span className="cn-at">{t("change.also")}</span>}
    </>
  );
}

export function PlatformRow({
  row,
  lead,
  open,
  need,
  give,
  access,
  onPress,
  onGive,
  onNeed,
}: {
  row: ListRow;
  /** The one row whose button is filled: what to do next. */
  lead: boolean;
  open: boolean;
  need: Need;
  /** What it could still be given, now it is connected; null when nothing. */
  give: "allow" | "renew" | null;
  /** How much access it has: all of it is said where that link would stand; null when it isn't known. */
  access: Access | null;
  onPress: () => void;
  onGive: () => void;
  /** Null where this person can't say so. */
  onNeed: ((needed: boolean) => void) | null;
}) {
  const { t } = useCn();
  const pressable =
    row.available &&
    !row.unread &&
    (row.held || row.card !== null || row.through !== null || row.source?.provider != null);
  const quiet = (words: string, press: () => void) => (
    <button type="button" className="cn-quiet" onClick={press}>
      {words}
      <span className="sr-only"> {row.label}</span>
    </button>
  );
  const more = !row.broken && (give !== null || access === "part");
  const classes = [open ? "on" : "", row.held ? "" : "off"].filter((c) => c !== "").join(" ");
  return (
    <tr id={`cn-src-${row.id}`} className={classes === "" ? undefined : classes}>
      <th scope="row" className="cn-name">
        {row.label}
        {row.gives !== "" && <span className="cn-gives">{row.gives}</span>}
        {row.instead !== undefined && (
          <a className="cn-gives" href={row.instead.href}>
            {row.instead.words}
          </a>
        )}
        {more && !open && quiet(t("status.more"), onGive)}
        {give === null && access === "all" && (
          <span className="cn-access cn-highest">
            <Check size={14} aria-hidden="true" />
            {t("status.highest")}
          </span>
        )}
      </th>
      <td className="cn-last">
        <Standing row={row} own={need === "own"} />
        {need === "own" && !row.held && onNeed !== null && quiet(t("need.no"), () => onNeed(false))}
        {need === "not_needed" && !row.held && (
          <>
            <span className="cn-at">{t("need.said")}</span>
            {onNeed !== null && quiet(t("need.yes"), () => onNeed(true))}
          </>
        )}
      </td>
      <td className="cn-act">
        {pressable && (
          <button
            type="button"
            className={lead && !open ? "prop-btn cn-lead" : "prop-btn"}
            aria-expanded={open}
            aria-controls={`cn-row-${row.id}`}
            onClick={onPress}
          >
            {open
              ? t("panel.close")
              : row.broken
                ? t("panel.fix")
                : row.held && row.reading
                  ? t("panel.settings")
                  : (row.connect ?? t("panel.connect"))}
            {(row.connect === null || row.held || open) && (
              <span className="sr-only"> {row.label}</span>
            )}
          </button>
        )}
      </td>
    </tr>
  );
}
