"use client";

// The bell (docs/DASHBOARD-OVERHAUL.md B3; TASKS-TEDI items 25, 26, 28):
// the report being written with how far it is, what needs the owner right
// now (each decision by its own sentence), then the questions still open with when
// each was first asked, then the accounts they said they use and has not
// connected, and for three days that the week's summary was sent (item 27).
// It is a small History (TASKS-TEDI 178): under what needs them stand the last
// few things that happened, in History's own words, and the way there. All else is
// from the menu's own counts (components/nav/attention.ts).
// A count on the button, red while something needs them now; a short menu
// under it, each row a link to where the thing lives. It lists; it never
// decides anything. Before the counts have been read it says it is reading:
// "Nothing needs you." is a claim, made only when nothing at all is listed.

import { Fragment, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { NavCounts } from "../../app/api/nav/route";
import type { AppLocale } from "../../lib/i18n/locales";
import { DEFAULT_LOCALE, isAppLocale } from "../../lib/i18n/locales";
import type { LatestLine } from "../../lib/trust/latest";
import { fmtDay } from "../report/figures";
import { RunBar } from "../report/RunBar";
import { IconButton } from "../ui/IconButton";
import { Menu } from "../ui/Menu";
import { ConnectLink } from "./ConnectLink";
import { useReportRun } from "../report/useReportRun";
import { solvingHref } from "../trust/ledger";
import { attentionCount, bellList } from "./attention";
import type { ConnectReminders } from "./NavContext";

/** Every open question, on the fact sheet's own list. */
const ALL_OPEN = "/profile?focus=fs-open-h";
const QUEUE = "/proposals";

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

/** The sent summary this browser has already shown, by the moment it went. */
const SEEN_KEY = "bell.summary_seen";

/** The week's summary went out. Drawn only while the bell is open, so drawing it is seeing it. */
function SummaryRow({ onSeen, children }: { onSeen: () => void; children: ReactNode }) {
  useEffect(onSeen, [onSeen]);
  return (
    <Link href="/watch" role="menuitem" className="ui-menu-item">
      {children}
    </Link>
  );
}

/** What happened last: History's own lines, read when the bell is opened. */
function Latest({ locale }: { locale: AppLocale }) {
  const t = useTranslations("nav.bell");
  const [latest, setLatest] = useState<LatestLine[]>([]);
  useEffect(() => {
    let alive = true;
    void fetch("/api/trust/latest")
      .then(async (res) => (res.ok ? ((await res.json()) as { latest: LatestLine[] }) : null))
      .then((read) => {
        if (alive && read) setLatest(read.latest);
      })
      .catch(() => undefined); // The way to History stays.
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div role="group" aria-label={t("latest")}>
      <p className="ui-menu-label">{t("latest")}</p>
      {latest.map((l) => (
        <PlaceLink key={l.key} href={l.href ?? "/history"} className="ui-menu-item bl-row">
          <span className="bl-said">{l.title ?? l.what}</span>
          <span className="bl-sub">
            {l.title !== null && <>{l.what} · </>}
            {fmtDay(l.at, undefined, locale)}
          </span>
        </PlaceLink>
      ))}
      <PlaceLink href="/history" className="ui-menu-item bl-all">
        {t("history")}
      </PlaceLink>
    </div>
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
  // The button says what the fact sheet's own list says.
  const go = useTranslations("factsheet.toConnect");
  const saying = useLocale();
  const locale = isAppLocale(saying) ? saying : DEFAULT_LOCALE;
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    try {
      setSeen(localStorage.getItem(SEEN_KEY));
    } catch {
      // No storage in this browser: it is counted again next time.
    }
  }, []);
  const list = bellList(counts && { ...counts, to_connect: shown }, seen);
  const summary = list.summary;
  const saw = useCallback(() => {
    if (summary === null) return;
    setSeen(summary);
    try {
      localStorage.setItem(SEEN_KEY, summary);
    } catch {
      // As above.
    }
  }, [summary]);
  // The report being written: listed, never counted, since nobody has to do anything about it.
  const run = useReportRun(counts?.report_running ?? null);
  const onReport = usePathname() === "/report";
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (run !== "done") setOpened(false);
    else if (onReport) setOpened(true);
  }, [run, onReport]);
  const report = run === "done" && opened ? null : run;
  const nothing = list.total === 0 && summary === null && report === null;
  // "Nothing needs you" only when nothing at all is listed, spoken as well as shown.
  const said = [
    list.needs.length > 0 || nothing
      ? t("count", { count: attentionCount(list.needs) })
      : t("name"),
    ...(list.open > 0 ? [t("open", { count: list.open })] : []),
    ...(list.connect.length > 0 ? [t("toConnect", { count: list.connect.length })] : []),
    ...(summary !== null && summary !== seen ? [t("summaryNew")] : []),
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
      {(!counts || nothing || list.needs.length > 0) && (
        <p className="ui-menu-label">{t("title")}</p>
      )}
      {!counts ? (
        <p className="ui-menu-empty">{t("reading")}</p>
      ) : (
        nothing && <p className="ui-menu-empty">{t("empty")}</p>
      )}
      {report !== null && (
        <PlaceLink href="/report" className="ui-menu-item bl-row">
          <span>
            {report === "done" ? t("reportReady") : t("reportRunning", { percent: report.percent })}
          </span>
          {report !== "done" && <RunBar percent={report.percent} />}
        </PlaceLink>
      )}
      {list.needs.map((i) =>
        i.key === "decisions" && list.decisions.length > 0 ? (
          <Fragment key={i.key}>
            {list.decisions.map((d) => (
              <Link
                key={d.id}
                href={`${QUEUE}/${d.id}`}
                role="menuitem"
                className="ui-menu-item bl-needs"
              >
                <span className="bl-said">{d.title}</span>
              </Link>
            ))}
            {i.count > list.decisions.length && (
              <Link href={QUEUE} role="menuitem" className="ui-menu-item bl-all">
                {t("allDecisions", { count: i.count })}
              </Link>
            )}
          </Fragment>
        ) : i.key === "solving" ? (
          list.solving.map((s) => (
            <PlaceLink key={s.id} href={solvingHref(s.id)} className="ui-menu-item bl-needs">
              <span className="bl-said">
                {t(s.status === "asking" ? "solvingAsking" : "solvingReady", { title: s.title })}
              </span>
            </PlaceLink>
          ))
        ) : (
          <Link key={i.key} href={i.href} role="menuitem" className="ui-menu-item bl-needs">
            {t(i.key, { count: i.count })}
          </Link>
        ),
      )}
      {summary !== null && (
        <SummaryRow onSeen={saw}>
          {t("summary", { date: fmtDay(summary, undefined, locale) })}
        </SummaryRow>
      )}
      {counts && <Latest locale={locale} />}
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
              <ConnectLink
                href={c.href}
                role="menuitem"
                className="ui-menu-item"
                aria-label={go("connectNamed", { name: c.name })}
              >
                <span className="bl-name">{c.name}</span>
                <span className="bl-go">{go("connect")}</span>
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
