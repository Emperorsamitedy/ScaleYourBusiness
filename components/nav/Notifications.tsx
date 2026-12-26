"use client";

// The bell (docs/DASHBOARD-OVERHAUL.md B3; TASKS-TEDI items 25, 26, 28):
// what needs the owner right now, then the questions still open with when
// each was first asked, then the accounts they said they use and has not
// connected, all from the menu's own counts (components/nav/attention.ts).
// A count on the button, red while something needs them now; a short menu
// under it, each row a link to where the thing lives. It lists; it never
// decides anything. Before the counts have been read it says it is reading:
// "Nothing needs you." is a claim, made only when nothing at all is listed.

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { NavCounts } from "../../app/api/nav/route";
import { DEFAULT_LOCALE, isAppLocale } from "../../lib/i18n/locales";
import { fmtDay } from "../report/figures";
import { IconButton } from "../ui/IconButton";
import { Menu } from "../ui/Menu";
import { ConnectLink } from "./ConnectLink";
import { attentionCount, bellList } from "./attention";
import type { ConnectReminders } from "./NavContext";

/** Every open question, on the fact sheet's own list. */
const ALL_OPEN = "/profile?focus=fs-open-h";

/**
 * A row that opens one place on a screen. A screen reads its address once, as
 * it opens, so a row to the screen already open loads it again; any other is
 * the usual link.
 */
function PlaceLink({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  const here = usePathname() === href.split("?")[0];
  const Row = here ? "a" : Link;
  return (
    <Row href={href} role="menuitem" className={className}>
      {children}
    </Row>
  );
}

export function Notifications({
  counts,
  connect: { shown, putAway },
}: {
  counts: NavCounts | null;
  /** What to connect, as the frame holds it for every place that lists it. */
  connect: ConnectReminders;
}) {
  const t = useTranslations("nav.bell");
  const saying = useLocale();
  const locale = isAppLocale(saying) ? saying : DEFAULT_LOCALE;
  const list = bellList(counts && { ...counts, to_connect: shown });
  // "Nothing needs you" only when nothing at all is listed, spoken as well as shown.
  const said = [
    list.needs.length > 0 || list.total === 0
      ? t("count", { count: attentionCount(list.needs) })
      : t("name"),
    ...(list.open > 0 ? [t("open", { count: list.open })] : []),
    ...(list.connect.length > 0 ? [t("toConnect", { count: list.connect.length })] : []),
  ].join(". ");
  return (
    <Menu
      label={t("title")}
      trigger={(props) => (
        <IconButton
          {...props}
          className="sx-tool"
          label={counts ? said : t("title")}
          badge={list.total > 0 ? (list.total > 99 ? "99+" : list.total) : null}
          badgeUrgent={list.urgent}
        >
          <Bell size={18} strokeWidth={1.75} aria-hidden="true" />
        </IconButton>
      )}
    >
      {(!counts || list.total === 0 || list.needs.length > 0) && (
        <p className="ui-menu-label">{t("title")}</p>
      )}
      {!counts ? (
        <p className="ui-menu-empty">{t("reading")}</p>
      ) : (
        list.total === 0 && <p className="ui-menu-empty">{t("empty")}</p>
      )}
      {list.needs.map((i) => (
        <Link key={i.key} href={i.href} role="menuitem" className="ui-menu-item bl-needs">
          {t(i.key, { count: i.count })}
        </Link>
      ))}
      {list.open > 0 && (
        <div role="group" aria-label={t("open", { count: list.open })}>
          <p className="ui-menu-label">{t("open", { count: list.open })}</p>
          {list.questions.map((q) => (
            <Link
              key={q.id}
              href={`/intake?ask=${encodeURIComponent(q.id)}`}
              role="menuitem"
              className="ui-menu-item bl-row"
            >
              <span>{q.prompt}</span>
              {q.asked_at && (
                <span className="bl-sub">
                  {t("asked", { date: fmtDay(q.asked_at, undefined, locale) })}
                </span>
              )}
            </Link>
          ))}
          {list.open > list.questions.length && (
            <PlaceLink href={ALL_OPEN} className="ui-menu-item bl-all">
              {t("all", { count: list.open })}
            </PlaceLink>
          )}
        </div>
      )}
      {list.connect.length > 0 && (
        <div role="group" aria-label={t("connect")}>
          <p className="ui-menu-label">{t("connect")}</p>
          {list.connect.map((c) => (
            <div key={c.platform} className="bl-connect">
              <ConnectLink href={c.href} role="menuitem" className="ui-menu-item">
                {c.name}
              </ConnectLink>
              <button
                type="button"
                role="menuitem"
                className="ui-menu-item bl-away"
                aria-label={t("putAway", { name: c.name })}
                title={t("putAway", { name: c.name })}
                onClick={(e) => {
                  // The list stays open for the next one; the menu takes the focus the row had.
                  e.stopPropagation();
                  e.currentTarget.closest<HTMLElement>('[role="menu"]')?.focus();
                  void putAway(c.platform);
                }}
              >
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Menu>
  );
}
