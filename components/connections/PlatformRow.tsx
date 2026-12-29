"use client";

// One platform's row on /connections: its name and what it gives, where it
// stands, and its one button. What opens under it is ConnectionsScreen's.

import type { Access, ListRow } from "./rows";
import { LiveWord } from "./LiveWord";
import { useCn } from "./useCn";

/** What the owner said about needing it: "own" is on their list, "not_needed" was taken off it. */
export type Need = "own" | "not_needed" | null;

/** Where a platform stands, at a glance. */
function Standing({ row }: { row: ListRow }) {
  const { t } = useCn();
  if (row.unread) return <>{t("panel.unread")}</>;
  if (!row.available) return <>{t("tiktok.notSetUpYet")}</>;
  if (!row.held) return null;
  if (row.broken) return <span className="word alarm">{t("fix.needs")}</span>;
  return (
    <>
      <LiveWord>{t("status.connected")}</LiveWord>
      {row.at !== null && <span className="cn-at">{t("panel.readAt", { at: row.at })}</span>}
      {row.changes && (
        <span className="cn-at">
          {t(row.source?.connection == null ? "change.only" : "change.also")}
        </span>
      )}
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
  /** How much access it has, said where that link would stand; null when it isn't known. */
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
  const classes = [open ? "on" : "", row.held ? "" : "off"].filter((c) => c !== "").join(" ");
  return (
    <tr id={`cn-src-${row.id}`} className={classes === "" ? undefined : classes}>
      <th scope="row" className="cn-name">
        {row.label}
        {row.gives !== "" && <span className="cn-gives">{row.gives}</span>}
        {give !== null &&
          !row.broken &&
          !open &&
          quiet(t(give === "renew" ? "change.rest" : "change.title"), onGive)}
        {give === null && access !== null && (
          <span className="cn-access">
            {access.kind === "part" ? (
              t("change.optionalLeft", { count: access.left })
            ) : (
              <>
                <span aria-hidden="true">✓ </span>
                {t(access.kind === "all" ? "change.nothingMore" : "change.readsNothingMore")}
              </>
            )}
          </span>
        )}
      </th>
      <td className="cn-last">
        <Standing row={row} />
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
                : row.held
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
