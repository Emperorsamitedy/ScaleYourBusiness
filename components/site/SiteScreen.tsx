"use client";

// Website changes — Phase 3 Session F, in the owner's instrument design
// (2026-10-17). One tab per proposed change, then the last site audit,
// then the form that proposes a new one. A change's sheet shows the REAL
// page rendered now and as proposed (sandboxed, scripts off), the exact
// text swap, the evidence its proposal carries, the expected effect in
// words, and whether it reverses. Approval happens in the queue like
// every proposal; this screen proposes, shows, applies and undoes.
//
// L-3c (TASKS-LANGUAGES.md): the screen's own words are the "site"
// catalogue; dates and counts in the reader's locale. The page's text and
// the proposed wording are the business's own content (rule 4), shown as
// they are; the platform line, the evidence, the expected effect and the
// manual steps come from the server already in the reader's language
// (L-4c, lib/site/localize.ts).
//
// 2026-11-23, the owner: pages a client "can't understand easily", this one
// first after Grow. Said plainly: "Your website, as a customer sees it",
// four answers at a glance (speed on a phone, the way to buying, what
// customers look for, what waits for a yes), tabs named for what they hold,
// and a change said as what it does and what is promised if it is approved,
// answered right on its card. The evidence a proposal carries is kept under
// "Details". The page's own stop is gone: the bar carries it, as everywhere.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import "../../app/site.css";
import type { SiteAuditView } from "../../lib/site/audit/view";
import { SITE_THRESHOLDS } from "../../lib/site/audit/findings";
import { ownerFindings } from "../../lib/site/audit/plain";
import { intlTag } from "../../lib/i18n/locales";
import { InPlaceDecision } from "../chat/InPlaceDecision";
import { Fold } from "../sheet/Fold";
import { PageHead, SheetCard } from "../sheet/PageHead";
import { Retry } from "../sheet/Retry";
import { ToolIntro } from "../grow/ToolIntro";
import { useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import { askedOpen, openAt } from "../../lib/nav/new-tab";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { SiteAuditSheet } from "./SiteAuditSheet";
import { PresenceSection } from "./PresenceSection";
import {
  bareUrl,
  dayWord,
  euroLine,
  measuredValue,
  newestAudit,
  pagePath,
  phoneSpeed,
} from "./site-view";
import { Logo } from "../brand/Mark";

interface SiteDetail {
  url: string;
  find: string;
  replace: string;
  platform: { platform: string; editable: string; marker: string };
  /** The platform and its editability as words, in the reader's language (L-4c, /api/site). */
  platform_word?: string;
  editable_word?: string;
  platform_line: string;
  site_preview: { before_html: string; after_html: string } | null;
  preview_note: string | null;
  manual_instructions: string[] | null;
  manual_limits?: string[];
  rationale?: string;
}

interface Scenario {
  assumptions?: { statement: string; sensitivity?: string }[];
  base_case?: { statement: string };
  downside_case?: { statement: string };
}

type ProposalStatus =
  "pending" | "approved" | "rejected" | "expired" | "executed" | "blocked" | "changes_requested";

interface SiteProposal {
  id: string;
  status: ProposalStatus;
  created_at: string;
  originating_finding: string | null;
  blocked_by_limit: string | null;
  action: { summary: string; detail: SiteDetail };
  scenario: Scenario | null;
  reversibility: { level: "easy" | "moderate" | "hard"; if_you_change_your_mind: string } | null;
  execution: { id: string; status: string; undone_by: string | null } | null;
}

/** The last recorded site check, read on the server by app/site/page.tsx. */
export interface SiteAudit {
  checked_at: string;
  pages: string[];
  notes: { code: string; label: string; found_on: string | null }[];
  unreadable: { url: string; reason: string }[];
}

type Tab =
  { kind: "change"; id: string } | { kind: "measured" } | { kind: "audit" } | { kind: "propose" };

/** A tab's name in the address and in its button's id. */
const tabKey = (tab: Tab): string => (tab.kind === "change" ? tab.id : tab.kind);

/** /site with that tab open, landing on the tab. */
export function tabHref(tab: Tab): string {
  return openAt("/site", { tab: tabKey(tab), focus: `st-tab-${tabKey(tab)}` });
}

/** Pure: the tab an address names, while the screen has it; null otherwise. */
export function tabAt(
  asked: string | null,
  has: { changes: readonly string[]; audit: boolean },
): Tab | null {
  if (asked === "measured" || asked === "propose") return { kind: asked };
  if (asked === "audit") return has.audit ? { kind: "audit" } : null;
  return asked !== null && has.changes.includes(asked) ? { kind: "change", id: asked } : null;
}

/** P5-13: the measured audit, read on the server by app/site/page.tsx. */
export interface MeasuredAudit {
  audit: SiteAuditView | null;
  failure: { at: string; reason: string } | null;
}

type State =
  | { phase: "loading" }
  | { phase: "failed" }
  | { phase: "signedout" }
  | {
      phase: "ready";
      proposals: SiteProposal[];
      url: string;
      find: string;
      replace: string;
      busy: boolean;
      notice: string | null;
      phone: boolean;
      tab: Tab | null;
    };

/** A proposal's status flag: its words are the catalogue's `status.<status>`. */
const STATUS_TONE: Record<ProposalStatus, string> = {
  pending: "live",
  approved: "ok",
  rejected: "low",
  expired: "low",
  executed: "ok",
  blocked: "alarm",
  changes_requested: "drift",
};

/**
 * The four answers at the top of the page, each one sentence, from what was
 * already read: Google's speed on the slowest page, the broken links and the
 * clicks to buying, what customers look for that the site shows, and what
 * waits for a yes. Nothing is worked out here that the audit didn't measure.
 */
export function Glance({
  measured,
  audit,
  pending,
  onOpen,
  tr,
  locale,
}: {
  measured: SiteAuditView | null;
  audit: SiteAudit | null;
  pending: SiteProposal[];
  onOpen: (tab: Tab) => void;
  tr: Tr;
  locale: AppLocale;
}) {
  const speed = measured ? phoneSpeed(measured) : null;
  const slow = speed && typeof speed === "object" ? speed : null;
  const slowPath = slow ? pagePath(slow.page_url, tr) : "";
  const broken = measured?.broken ?? [];
  const shown = audit ? audit.notes.filter((n) => n.found_on !== null) : [];
  const missing = audit ? audit.notes.filter((n) => n.found_on === null) : [];
  const first = pending[0] ?? null;
  // The page's heading may already name the day of the older words check:
  // then these two are "not measured", never "not checked yet" under it.
  const unread = tr(audit ? "glance.noSpeed" : "glance.notMeasured");
  // Every tile that has something behind it opens it, wherever it is pressed
  // (.st-tile-go covers its tile); one with nothing read yet has no button.
  const go = (lab: string, tab: Tab, look = " quiet") => (
    <InPlaceLink
      className={`prop-btn${look} st-tile-go`}
      aria-describedby={lab}
      href={tabHref(tab)}
      onOpen={() => onOpen(tab)}
    >
      {tr("glance.open")}
    </InPlaceLink>
  );
  return (
    <section className="st-glance" aria-label={tr("glance.label")}>
      <article className="st-tile">
        <p className="st-tile-lab" id="st-lab-speed">
          {tr("glance.speed")}
        </p>
        {!measured ? (
          <>
            <p className="st-tile-big">{unread}</p>
          </>
        ) : slow ? (
          <>
            <p className="st-tile-big bad">{tr("glance.slow")}</p>
            <p className="st-cap">
              {tr("glance.slowLine", {
                page:
                  slowPath === tr("homePage")
                    ? tr("audit.plain.home")
                    : tr("audit.plain.page", { path: slowPath }),
                value: measuredValue(slow, tr, locale),
                // Google's line for a good page, the threshold the finding was measured against.
                good: tr("audit.unit.seconds", {
                  value: new Intl.NumberFormat(intlTag(locale)).format(
                    SITE_THRESHOLDS.lcp_ms.good / 1000,
                  ),
                }),
              })}
            </p>
            {slow.euro.computed && (
              <p className="st-tile-sub">
                {tr("glance.mayCost", { range: euroLine(slow.euro, tr, locale) })}
              </p>
            )}
          </>
        ) : speed === "unmeasured" ? (
          <>
            <p className="st-tile-big">{tr("glance.noSpeed")}</p>
          </>
        ) : (
          <>
            <p className="st-tile-big good">{tr("glance.fast")}</p>
          </>
        )}
        {measured && go("st-lab-speed", { kind: "measured" })}
      </article>
      <article className="st-tile">
        <p className="st-tile-lab" id="st-lab-path">
          {tr("glance.path")}
        </p>
        {!measured ? (
          <>
            <p className="st-tile-big">{unread}</p>
          </>
        ) : (
          <>
            <p className={`st-tile-big${broken.length > 0 ? " bad" : " good"}`}>
              {broken.length > 0
                ? tr("glance.broken", { count: broken.length })
                : tr("glance.noBroken")}
            </p>
            <p>
              {broken[0]
                ? `${tr("glance.brokenLine", { page: pagePath(broken[0].url, tr) })} `
                : ""}
              {measured.path.clicks === null
                ? tr("glance.pathUnknown")
                : tr("glance.clicks", { count: measured.path.clicks })}
            </p>
            {go("st-lab-path", { kind: "measured" })}
          </>
        )}
      </article>
      {audit && (
        <article className="st-tile">
          <p className="st-tile-lab" id="st-lab-look">
            {tr("glance.look")}
          </p>
          <p className={`st-tile-big${missing.length > 0 ? " warn" : " good"}`}>
            {tr("glance.shownOf", { shown: shown.length, total: audit.notes.length })}
          </p>
          {missing.length > 0 && (
            <p>{tr("glance.missing", { list: missing.map((n) => n.label).join(", ") })}</p>
          )}
          {go("st-lab-look", { kind: "audit" })}
        </article>
      )}
      {first && (
        <article className="st-tile due">
          <p className="st-tile-lab" id="st-lab-waiting">
            {tr("glance.waiting")}
          </p>
          <p className="st-tile-big">{tr("glance.changes", { count: pending.length })}</p>
          {go("st-lab-waiting", { kind: "change", id: first.id }, "")}
        </article>
      )}
    </section>
  );
}

/** The last stored check; null when there is none or it can't be read just now. */
async function storedAudit(): Promise<SiteAuditView | null> {
  try {
    const res = await fetch("/api/site/audit");
    if (!res.ok) return null;
    return ((await res.json()) as { audit?: SiteAuditView | null }).audit ?? null;
  } catch {
    return null;
  }
}

function tabName(p: SiteProposal, tr: Tr): string {
  try {
    const path = new URL(p.action.detail.url).pathname;
    return path === "/" ? tr("homePage") : path.replace(/\/$/, "");
  } catch {
    return tr("page");
  }
}

export function SiteScreen({
  audit,
  measured: served = { audit: null, failure: null },
}: {
  audit: SiteAudit | null;
  measured?: MeasuredAudit;
}) {
  const { tr, locale } = useTr("site");
  const common = useTr("common").tr;
  const rich = useTranslations("site");
  const [state, setState] = useState<State>({ phase: "loading" });

  // The last check, held here so the tiles, the tabs and the sheet all read
  // the same one, and opening another tab never loses it. The browser can
  // bring back a page as it was before the check ran, so the stored one is
  // read again each time the page opens; only a newer check replaces it.
  const [read, setRead] = useState<SiteAuditView | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkNotice, setCheckNotice] = useState<string | null>(null);
  const last = newestAudit(served.audit, read);
  const failed =
    served.failure && (!last || Date.parse(served.failure.at) > Date.parse(last.ran_at))
      ? tr("audit.notice.lastFailed", {
          day: dayWord(served.failure.at, locale),
          reason: served.failure.reason,
        })
      : null;

  const check = async () => {
    setChecking(true);
    setCheckNotice(null);
    try {
      const res = await fetch("/api/site/audit", { method: "POST" });
      const j = (await res.json()) as { audit?: SiteAuditView | null; error?: string };
      const got = j.audit ?? null;
      if (got) setRead((cur) => newestAudit(cur, got));
      setCheckNotice(
        res.ok && got ? tr("audit.notice.measured") : (j.error ?? tr("audit.notice.didntRun")),
      );
    } catch {
      setCheckNotice(tr("audit.notice.tryAgain"));
    } finally {
      setChecking(false);
    }
  };

  const load = useCallback(async () => {
    const [res, stored] = await Promise.all([fetch("/api/site").catch(() => null), storedAudit()]);
    if (stored) setRead((cur) => newestAudit(cur, stored));
    if (res?.status === 401) return setState({ phase: "signedout" });
    const j = res?.ok
      ? ((await res.json().catch(() => null)) as { proposals: SiteProposal[] } | null)
      : null;
    // A re-read that failed leaves what is on screen; a first read says so.
    if (!j) {
      return setState((cur) =>
        cur.phase === "ready" ? { ...cur, busy: false } : { phase: "failed" },
      );
    }
    setState((cur) => ({
      phase: "ready",
      proposals: j.proposals,
      url: cur.phase === "ready" ? cur.url : "",
      find: "",
      replace: "",
      busy: false,
      notice: cur.phase === "ready" ? cur.notice : null,
      phone: cur.phase === "ready" ? cur.phone : false,
      tab: cur.phase === "ready" ? cur.tab : null,
    }));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.phase === "loading") {
    return (
      <main className="screen st-screen">
        <PageHead title={tr("loading")} />
      </main>
    );
  }
  if (state.phase === "failed") {
    return (
      <main className="screen st-screen">
        <PageHead title={common("unreachable")} />
        <Retry onRetry={() => void load()} />
      </main>
    );
  }
  if (state.phase === "signedout") {
    return (
      <main className="auth-stage">
        <div className="auth-col">
          <span className="wordmark">
            <Logo onDark />
          </span>
          <section className="card auth-card">
            <span className="auth-eyebrow">{tr("signedOut.eyebrow")}</span>
            <h1 className="auth-title">{tr("signedOut.title")}</h1>
            <p className="auth-copy">{tr("signedOut.copy")}</p>
            <Link className="next auth-cta" style={{ marginTop: 24 }} href="/start">
              {tr("signedOut.begin")}
            </Link>
          </section>
        </div>
      </main>
    );
  }

  const s = state;
  // A tile's button always takes the person to what it names: its tab may be
  // the open one already, and on a phone it stands below the screen.
  const openFromTile = (next: Tab) => {
    setState({ ...s, tab: next });
    requestAnimationFrame(() => {
      const panel = document.getElementById("st-panel");
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView({ block: "start" });
    });
  };
  const post = async (payload: Record<string, unknown>, done: string) => {
    setState({ ...s, busy: true, notice: null });
    const res = await fetch("/api/site", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await res.json()) as {
      error?: string;
      rolled_back?: boolean;
      proposal_id?: string;
    };
    if (!res.ok) {
      setState({ ...s, busy: false, notice: j.error ?? tr("failed") });
      return;
    }
    await load();
    setState((cur) =>
      cur.phase === "ready"
        ? {
            ...cur,
            tab: j.proposal_id ? { kind: "change", id: j.proposal_id } : cur.tab,
            notice: j.rolled_back ? tr("notice.rolledBack") : done,
          }
        : cur,
    );
  };

  // Pending first, then the rest newest-first (the API's order).
  const ordered = [
    ...s.proposals.filter((p) => p.status === "pending"),
    ...s.proposals.filter((p) => p.status !== "pending"),
  ];
  const missing = audit ? audit.notes.filter((n) => n.found_on === null).length : 0;
  const tab: Tab =
    s.tab ??
    // A tab opened beside this page is named in the address.
    tabAt(askedOpen(window.location.search, "tab"), {
      changes: ordered.map((p) => p.id),
      audit: audit !== null,
    }) ??
    (ordered[0] ? { kind: "change", id: ordered[0].id } : { kind: "measured" });
  const current = tab.kind === "change" ? (ordered.find((p) => p.id === tab.id) ?? null) : null;

  const tabs: { key: string; label: string; tab: Tab }[] = [
    ...ordered.map((p) => ({
      key: p.id,
      label: tr("tabs.change", { page: tabName(p, tr) }),
      tab: { kind: "change", id: p.id } as Tab,
    })),
    {
      key: "measured",
      label: last
        ? tr("tabs.fix", { count: ownerFindings(last.findings).length })
        : tr("tabs.measure"),
      tab: { kind: "measured" } as Tab,
    },
    ...(audit
      ? [
          {
            key: "audit",
            label: tr("tabs.look", { count: missing }),
            tab: { kind: "audit" } as Tab,
          },
        ]
      : []),
    { key: "propose", label: tr("tabs.propose"), tab: { kind: "propose" } as Tab },
  ];
  const isOn = (t: Tab) =>
    t.kind === tab.kind && (t.kind !== "change" || (tab.kind === "change" && t.id === tab.id));

  return (
    <main className="screen st-screen">
      <PageHead
        title={tr("title")}
        aside={
          <div className="st-aside">
            <Link className="ghost" href="/site/outside">
              {tr("outside")}
            </Link>
            <button
              type="button"
              className={current?.status === "pending" ? "ghost" : "next"}
              disabled={checking}
              onClick={() => {
                setState({ ...s, tab: { kind: "measured" } });
                void check();
              }}
            >
              {checking
                ? tr("audit.run.busy")
                : last
                  ? tr("audit.run.again")
                  : tr("audit.run.first")}
            </button>
          </div>
        }
      >
        {checking
          ? tr("audit.run.wait")
          : last
            ? tr("head.checkedPlain", {
                day: dayWord(last.ran_at, locale),
                count: last.page_reads,
              })
            : audit
              ? tr("head.checkedPlain", {
                  day: dayWord(audit.checked_at, locale),
                  count: audit.pages.length,
                })
              : tr("head.noCheck")}
      </PageHead>
      <Glance
        measured={last}
        audit={audit}
        pending={ordered.filter((p) => p.status === "pending")}
        onOpen={openFromTile}
        tr={tr}
        locale={locale}
      />

      {s.notice && (
        <p className="st-notice" aria-live="polite">
          {s.notice}
        </p>
      )}

      <div className="st-tabs" role="tablist" aria-label={tr("tabs.aria")}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`st-tab-${t.key}`}
            aria-selected={isOn(t.tab)}
            aria-controls="st-panel"
            data-lex-opens={t.tab.kind === "change" ? `proposal-${t.tab.id}` : undefined}
            className={`st-tab${isOn(t.tab) ? " on" : ""}`}
            onClick={() => setState({ ...s, tab: t.tab })}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id="st-panel" role="tabpanel" tabIndex={-1}>
        {current && (
          <ChangeSheet p={current} s={s} setState={setState} post={post} tr={tr} locale={locale} />
        )}

        {tab.kind === "measured" && (
          <SiteAuditSheet audit={last} notice={checkNotice ?? (checking ? null : failed)} />
        )}

        {tab.kind === "audit" && audit && (
          <SheetCard
            title={tr("auditTab.title")}
            meta={tr("auditTab.label", { day: dayWord(audit.checked_at, locale) })}
            foot={
              <>
                {rich.rich("auditTab.foot", {
                  link: (chunks) => <Link href="/blindspots">{chunks}</Link>,
                })}
              </>
            }
          >
            <table className="rt st-table">
              <thead>
                <tr>
                  <th scope="col">{tr("auditTab.what")}</th>
                  <th scope="col">{tr("auditTab.onSite")}</th>
                </tr>
              </thead>
              <tbody>
                {audit.notes.map((n) => (
                  <tr key={n.code}>
                    <th scope="row" data-label={tr("auditTab.check")}>
                      {n.label}
                    </th>
                    <td data-label={tr("auditTab.onSite")}>
                      <span className={`word ${n.found_on ? "ok" : "drift"}`}>
                        {n.found_on ? tr("auditTab.shown") : tr("auditTab.notFound")}
                      </span>
                      {n.found_on && <span className="src"> · {bareUrl(n.found_on)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {audit.unreadable.length > 0 && (
              <ul className="st-unread">
                {audit.unreadable.map((u) => (
                  <li key={u.url}>
                    {tr("auditTab.unreadable", { url: bareUrl(u.url), reason: u.reason })}
                  </li>
                ))}
              </ul>
            )}
          </SheetCard>
        )}

        {tab.kind === "propose" && (
          <SheetCard title={tr("propose.label")} foot={tr("propose.foot")}>
            <form
              className="st-form"
              onSubmit={(e) => {
                e.preventDefault();
                void post({ url: s.url, find: s.find, replace: s.replace }, tr("notice.proposed"));
              }}
            >
              <label className="cs-label" htmlFor="st-url">
                {tr("propose.url")}
              </label>
              <input
                id="st-url"
                className="st-input"
                placeholder={tr("propose.urlPlaceholder")}
                value={s.url}
                onChange={(e) => setState({ ...s, url: e.target.value })}
              />
              <label className="cs-label" htmlFor="st-find">
                {tr("propose.find")}
              </label>
              <input
                id="st-find"
                className="st-input"
                value={s.find}
                onChange={(e) => setState({ ...s, find: e.target.value })}
              />
              <label className="cs-label" htmlFor="st-replace">
                {tr("propose.replace")}
              </label>
              <input
                id="st-replace"
                className="st-input"
                value={s.replace}
                onChange={(e) => setState({ ...s, replace: e.target.value })}
              />
              <div>
                <button
                  className="prop-btn"
                  disabled={s.busy || !s.url.trim() || !s.find.trim() || !s.replace.trim()}
                >
                  {s.busy ? (
                    tr("propose.reading")
                  ) : (
                    <>
                      {tr("propose.preview")} <span aria-hidden="true">→</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </SheetCard>
        )}
      </div>

      <PresenceSection />

      <ToolIntro tool="site">
        <p>{tr("fine")}</p>
      </ToolIntro>
    </main>
  );
}

type Ready = Extract<State, { phase: "ready" }>;

function ChangeSheet({
  p,
  s,
  setState,
  post,
  tr,
  locale,
}: {
  p: SiteProposal;
  s: Ready;
  setState: (next: State) => void;
  post: (payload: Record<string, unknown>, done: string) => Promise<void>;
  tr: Tr;
  locale: AppLocale;
}) {
  const d = p.action.detail;
  const tone = STATUS_TONE[p.status];
  const evidence = p.scenario?.assumptions ?? [];
  const canApply = p.status === "approved" && !d.manual_instructions && !p.execution;
  const canUndo = p.execution?.status === "succeeded";
  return (
    <section
      className="cs st-sheet"
      aria-labelledby={`st-title-${p.id}`}
      data-lex={`proposal-${p.id}`}
    >
      <header className="cs-head">
        <div>
          <p className="cs-label">
            {p.originating_finding
              ? tr("change.fromFinding", { finding: p.originating_finding })
              : tr("change.proposedOn", { day: dayWord(p.created_at, locale) })}{" "}
            · {d.platform_word ?? d.platform.platform}
          </p>
          <h2 className="cs-title" id={`st-title-${p.id}`}>
            {tr("tabs.change", { page: tabName(p, tr) })}
          </h2>
        </div>
        <div className="cs-meta st-flags">
          <span className={`word ${tone}`}>{tr(`status.${p.status}`)}</span>
          {p.execution?.status === "undone" && (
            <span className="word low">
              {p.execution.undone_by ? tr("change.undoneByYou") : tr("change.autoRolledBack")}
            </span>
          )}
        </div>
      </header>

      {d.site_preview ? (
        <>
          <div className="st-preview-bar">
            <span className="cs-label">
              {tr("change.realPage")} · {bareUrl(d.url)}
            </span>
            <button
              type="button"
              className="prop-btn st-small"
              aria-pressed={s.phone}
              onClick={() => setState({ ...s, phone: !s.phone })}
            >
              {s.phone ? tr("change.desktopWidth") : tr("change.phoneWidth")}
            </button>
          </div>
          <div className="st-frames">
            {(["before_html", "after_html"] as const).map((side) => (
              <div key={side} className="st-frame-col">
                <p className="st-frame-head">
                  <span className="st-frame-word">
                    {side === "before_html" ? tr("change.now") : tr("change.proposed")}
                  </span>
                </p>
                <div className={`st-frame-clip${s.phone ? " phone" : ""}`}>
                  <iframe
                    className={`st-frame${s.phone ? " phone" : ""}`}
                    sandbox=""
                    title={
                      side === "before_html" ? tr("change.frameNow") : tr("change.frameProposed")
                    }
                    srcDoc={d.site_preview?.[side]}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        d.preview_note && (
          <div className="st-platform">
            <p className="st-note">{d.preview_note}</p>
          </div>
        )
      )}

      <div className="st-changes st-say">
        <div>
          <p className="cs-label">{tr("change.nowSays")}</p>
          <p className="st-quote">{tr("change.quoted", { text: d.find })}</p>
        </div>
        <div>
          <p className="cs-label">{tr("change.willSay")}</p>
          <p className="st-quote">
            <span className="marked">{tr("change.quoted", { text: d.replace })}</span>
          </p>
        </div>
        {(evidence.length > 0 || p.scenario?.base_case?.statement) && (
          <Fold className="st-fix-more">
            {p.scenario?.base_case?.statement && <p>{p.scenario.base_case.statement}</p>}
            <ul className="st-evidence">
              {evidence.map((a) => (
                <li key={a.statement}>
                  {a.statement}
                  {a.sensitivity && (
                    <span className="src">
                      {" "}
                      · {tr("change.sensitivity", { value: a.sensitivity })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </div>

      <div className="st-platform">
        <p className="st-note">
          {/* The line names the platform and what can be changed; a code before it said it twice. */}
          {d.platform_line}
        </p>
        {p.blocked_by_limit && (
          <p className="st-note">{tr("change.blocked", { why: p.blocked_by_limit })}</p>
        )}
        {(d.manual_limits ?? []).map((q) => (
          <p key={q} className="st-note">
            {tr("change.yourLimit", { limit: q })}
          </p>
        ))}
        {d.manual_instructions && (
          <>
            <p className="cs-label st-gap">{tr("change.manual")}</p>
            <ol className="st-steps">
              {d.manual_instructions.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </>
        )}
      </div>

      <div className="st-expect">
        <p className="cs-label">{tr("change.ifApproved")}</p>
        <ul className="st-promises">
          <li>{tr("change.promise.only")}</li>
          {p.reversibility && p.reversibility.level !== "hard" ? (
            <li>{tr("change.promise.undo")}</li>
          ) : p.reversibility ? (
            <li>{p.reversibility.if_you_change_your_mind}</li>
          ) : null}
          <li>{tr("change.promise.rollback")}</li>
        </ul>
      </div>

      {(p.status === "pending" || canApply || canUndo) && (
        <footer className="st-actions">
          {/* Answered right here, through the queue's own decision card. */}
          {p.status === "pending" && <InPlaceDecision id={p.id} />}
          {canApply && (
            <button
              type="button"
              className="next st-wide"
              disabled={s.busy}
              onClick={() =>
                void post({ action: "apply", proposal_id: p.id }, tr("notice.applied"))
              }
            >
              {tr("change.apply")} <span aria-hidden="true">→</span>
            </button>
          )}
          {canUndo && (
            <button
              type="button"
              className="prop-btn st-wide"
              disabled={s.busy}
              onClick={() =>
                void post({ action: "undo", execution_id: p.execution?.id }, tr("notice.undone"))
              }
            >
              {tr("change.undo")}
            </button>
          )}
        </footer>
      )}
    </section>
  );
}
