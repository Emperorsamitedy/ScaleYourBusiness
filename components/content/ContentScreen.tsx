"use client";

// The content queue — Phase 3 Session C, in the owner's instrument
// design (2026-10-17). Top to bottom: one sentence counted from the
// queue; a strip per channel (planned vs posted, from the queue itself —
// no invented targets); the draft queue as a ruled table beside the open
// draft's record (caption, what it was written from, its disclosure; a shot
// list opens as the filming sheet, D110), with what is approved and ready to
// draft just above;
// then the goals the content serves, and when and where posts and ads run.
// The two plan buttons at the top right put PROPOSALS in the approval queue
// rather than doing anything. The emergency stop is in the bar, as on
// every screen.
//
// P3-21e: it is also the publishing queue — each item's state on its way
// out, the platform's link once it is live, and Withdraw, which runs the
// stored undo through the engine. Nothing is ever published FROM this
// screen: an item goes out after its own yes in the queue, at its time,
// through the runner. While the Session D real-write gate is off the
// queue's card says so.
//
// P3-54: a publish-ready item with its image or clip offers "Run this as an
// ad" — it makes ONE proposal in the queue (budget, duration, audience,
// scenarios), never a send. Approved, the runner creates the ad on Meta,
// paused; going live is a second, separate proposal.
//
// P3-24b: an item held by a write connection that paused itself reads
// `failed` with the one sentence ("I couldn't post — the connection
// expired…") and offers Reconnect, which goes to /connections; the
// reconnect puts it back in the queue.
//
// L-3c (TASKS-LANGUAGES.md): the screen's own words are the "content"
// catalogue; dates and counts in the reader's locale. A draft's title,
// caption and disclosure, a goal's statement, a channel's label and every
// sentence the server sends (publish notes, last errors, the arithmetic)
// are shown as they are.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import "../../app/content.css";
import { FilmSheet } from "./FilmSheet";
import { GoalRow } from "./GoalRow";
import { EditorWay } from "./EditorWay";
import { MediaPanel } from "./MediaPanel";
import { OwnPosts } from "./OwnPosts";
import type { OwnPostCard } from "../../lib/content/own-posts";
import type { TikTokItemStateLike } from "./TikTokPostForm";
import { TikTokPostForm } from "./TikTokPostForm";
import { HBars } from "../charts/Viz";
import { Fold } from "../sheet/Fold";
import { PageHead, SheetCard } from "../sheet/PageHead";
import type { PostsContext } from "../../lib/content/context";
import type { FilmSheetData } from "../../lib/content/film";
import { isPieceJob } from "../../lib/content/jobs";
import { minorUnitExponent } from "../../lib/core/money";
import {
  channelWord,
  disclosureWords,
  itemTitle,
  shotListText,
} from "../../lib/content/shown-words";
import { ToolIntro } from "../grow/ToolIntro";
import { AccountSettings } from "../social-settings/AccountSettings";
import { YourStyle } from "../style/YourStyle";
import { followedWords } from "../style/followed";
import type { StyleFollowed } from "../../lib/style/rules";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import { askedOpen, openAt } from "../../lib/nav/new-tab";
import type { AppLocale } from "../../lib/i18n/locales";
import { rangeOf } from "../../lib/i18n/range";
import { intlTag } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import {
  type AdStateLike,
  type ContentStatus,
  type DayMark,
  type MediaState,
  type PerformanceLike,
  adLine,
  aiMediaWord,
  bodyLabel,
  calendarStrip,
  channelStrips,
  contentHeadline,
  isOpenSlot,
  learnedWords,
  mediaWord,
  nextSubject,
  panelKey,
  performanceBars,
  performanceLine,
  platformWord,
  noWithdraw,
  publishLine,
  stateWord,
  tileMedia,
  withdrawAsk,
  CALL_CONTINUES,
  CALL_TONE,
  WINNER_MIN_BASELINE,
  OPEN_PIECE,
  pieceHref,
  beforePosts,
  leadsTo,
  type Leads,
} from "./content-view";
import { slotLink } from "../studio/studio-view";
import { Logo } from "../brand/Mark";
import type { MarketView } from "./MarketBar";
import { AdCountryPick, PostingClockLine, SellToLine } from "./MarketBar";

/** Whether a goal's own words already give its target figure: it is said once. */
function saysFigure(statement: string | null, target: string): boolean {
  const digits = (s: string) => s.replace(/\D/g, "");
  const wanted = digits(target);
  return wanted !== "" && digits(statement ?? "").includes(wanted);
}

interface Goal {
  goal_id: string;
  statement: string | null;
  horizon: string | null;
  target_value: string | null;
}

interface Suggestion {
  statement: string;
  source: string;
}

interface ContentItem {
  id: string;
  kind: "post" | "email" | "shot_list" | "video";
  channel_label: string;
  scheduled_for: string | null;
  title: string;
  body: string;
  disclosure: string;
  goal_id: string | null;
  media_path: string | null;
  provenance: {
    evidence?: string[];
    /** The calendar slot it was made for; `angle` on a video slot (lib/content/plan). */
    item?: { focus?: string; angle?: string; job?: string };
    shots?: unknown[];
    brief_id?: string;
    /** The shot list or post a video was made from. */
    made_from?: string;
    media?: { origin?: string; is_ai_generated?: boolean };
    /** Posts that learn: the business's own judged posts the draft had in view, by id. */
    lessons?: { platform?: string; helped?: string[]; backfired?: string[] };
    /** What the draft did with the owner's confirmed taste ("Your style"). */
    style?: StyleFollowed;
  } | null;
  /* P3-20d — the publish state, straight from the row. */
  status: ContentStatus;
  platform: string | null;
  platform_post_id: string | null;
  platform_url: string | null;
  published_at: string | null;
  publish_proposal_id: string | null;
  /** Whether its run kept an undo; false = the screen says where it is taken down. */
  can_withdraw?: boolean;
  /** Its id at the posting service, when it went out that way. */
  publish_attempt?: { service_post_id?: string } | null;
  last_error: string | null;
  /** P3-24b: set when the item waits for a paused connection to be reconnected. */
  paused_connection_id?: string | null;
  /** TASKS-TEDI 182: why it won't go out as things stand, or that it was a practice run. */
  held?: string | null;
  practised?: boolean;
}

/** HW-5: the winner rule's call on one published video (lib/content/winners). */
interface VideoCallLike {
  call: string;
  age_days: number | null;
  arithmetic: string;
  /** The hook line it was made from, when a brief wrote it. */
  hook?: string | null;
}

interface Producible {
  id: string;
  summary: string;
  /** A shot list: running it opens the filming sheet. */
  film?: boolean;
}

type State =
  | { phase: "loading" }
  | { phase: "failed" }
  | { phase: "signedout" }
  | {
      phase: "ready";
      goals: Goal[];
      suggestions: Suggestion[];
      items: ContentItem[];
      producible: Producible[];
      /** P3-21a: item id → why it isn't headed for publishing. */
      publishNotes: Record<string, string>;
      /** What an evidence key is called in the reader's language. */
      evidenceWords: Record<string, string>;
      /** L-4c: the items whose note Connections fixes — a flag from the server, not a word match. */
      publishConnect: readonly string[];
      connectAt: Readonly<Record<string, string>>;
      /** The Session D real-write gate: false until the two-week test completes. */
      realWrites: boolean;
      /** YYYY-MM-DD the watch ends, while it runs: nothing is proposed before then (rule 15). */
      watchingUntil: string | null;
      /** P3-23b: item id → its measured figures and verdict, published items only. */
      performance: Record<string, PerformanceLike>;
      /** HW-5 (D101): video item id → its call under the winner rule. */
      videoCalls: Record<string, VideoCallLike>;
      /** D108: where the buyers are and the clock posts are planned on. */
      market: MarketView | null;
      /** TASKS-TEDI 160: video ideas rising this week; null when there is nothing to say. */
      moving: { rising: number; where: "trade" | "near" | "any" | "general" } | null;
      /** TASKS-TEDI 189: the newest posts the owner made by hand. */
      ownPosts: OwnPostCard[];
      /** D108: the country the open item's ad would be shown in; "" = every sell-to country. */
      adCountry: string;
      /** P3-54: item id → whether it can run as an ad, and where its ad stands. */
      ads: Record<string, AdStateLike>;
      /** 2026-11-08: item id → its TikTok post settings and whether they may still change. */
      tiktok: Record<string, TikTokItemStateLike>;
      /** P3-52/53: footage, renders and the AI fallback, for the items that can take media. */
      media: MediaState | null;
      /** D110: shot list id → what to film, and what the cutting room's fields start with. */
      film: Record<string, FilmSheetData>;
      /** 2026-11-30: before any post exists, what Lex would plan them around. */
      context: PostsContext | null;
      /** The item whose Withdraw is waiting on a second click. */
      confirmWithdraw: string | null;
      busy: boolean;
      notice: string | null;
      /** Where the notice above leads: the suggestion it speaks of. Nothing for any other notice. */
      leads: Leads | null;
      /** The plan waiting for a yes, by its proposal. */
      planWaiting: string | null;
      newGoal: string;
      open: string | null;
    };

/** A goal's horizon code ("3_months") in words; an unknown code shows as it is. */
function horizonWord(horizon: string, tr: Tr): string {
  const m = /^(\d+)_months$/.exec(horizon);
  return m ? tr("goals.horizon", { months: Number(m[1]) }) : horizon;
}

/** A calendar day, not an instant — rendered in UTC so a negative offset doesn't shift it. */
function dayWord(iso: string, locale: AppLocale = "en"): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(intlTag(locale), {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function shortDay(iso: string, locale: AppLocale = "en"): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(intlTag(locale), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Monday to Sunday, one narrow letter each (1 January 2024 was a Monday). */
function weekdayInitials(locale: AppLocale): string[] {
  return Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(intlTag(locale), {
      weekday: "narrow",
      timeZone: "UTC",
    }),
  );
}

/** The calendar strip's marks in the small visuals' grammar (app/viz.css). */
const MARK_TONE: Readonly<Record<DayMark, string>> = {
  posted: "vz-ink",
  planned: "vz-hollow",
  overdue: "vz-drift",
};
const MARK_ORDER: readonly DayMark[] = ["posted", "planned", "overdue"];

/** The id that produced a "channels.<id>.type" style key, if any. */
const EVIDENCE = /^(channels|goals)\.([0-9a-f-]{36})\.(\w+)$/;

/** "1 November" from YYYY-MM-DD, read as a calendar day (no time zone shift). */
function watchDay(day: string, locale: AppLocale = "en"): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString(intlTag(locale), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

/** "€72,543": a season's total, whole units, in the reader's language. */
function seasonMoney(minor: number, currency: string | null, locale: AppLocale): string {
  if (!currency) return num(minor, 0, locale);
  return new Intl.NumberFormat(intlTag(locale), {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(minor / 10 ** minorUnitExponent(currency));
}

/**
 * Before any post exists (2026-11-30, the owner: screens that open empty
 * "look fake"): what Lex would plan the posts around, each line from a
 * screen the owner can open, and where it came from.
 */
function PostsContextCard({ c, locale }: { c: PostsContext; locale: AppLocale }) {
  const p = useTr("content.plain").tr;
  const pr = useTranslations("content.plain");
  const b = (x: ReactNode) => <b>{x}</b>;
  const lines: { key: string; body: ReactNode; from: string }[] = [];
  if (c.busy) {
    lines.push({
      key: "busy",
      body: pr.rich(c.busy.now ? "busy.now" : "busy.ahead", {
        weeks: c.busy.weeks,
        start: shortDay(c.busy.start, locale),
        end: shortDay(c.busy.end, locale),
        times: num(
          Math.round(c.busy.index * 10) / 10,
          Number.isInteger(Math.round(c.busy.index * 10) / 10) ? 0 : 1,
          locale,
        ),
        total: seasonMoney(c.busy.total_minor, c.busy.currency, locale),
        b,
      }),
      from: p("from.seasons"),
    });
  }
  const [top, next] = c.sellers;
  if (top) {
    lines.push({
      key: "seller",
      body: pr.rich(next ? "seller.withNext" : "seller.one", {
        name: top.name,
        sold: num(top.sold, 0, locale),
        next: next?.name ?? "",
        nextSold: next ? num(next.sold, 0, locale) : "",
        b,
      }),
      from: p("from.shopify"),
    });
  }
  if (c.ads.length > 0) {
    lines.push({
      key: "ads",
      body: pr.rich("ads.lasting", {
        name: c.ads[0]!.page_name,
        days: num(c.ads[0]!.running_days, 0, locale),
        hook: c.ads[0]!.hook,
        b,
      }),
      from: c.ads_read_at
        ? p("from.ads", { day: shortDay(c.ads_read_at, locale) })
        : p("from.adsUndated"),
    });
  }
  if (c.quiet) {
    lines.push({
      key: "quiet",
      body: pr.rich("quiet.after", {
        start: shortDay(c.quiet.start, locale),
        end: shortDay(c.quiet.end, locale),
        under: num(Math.round((1 - c.quiet.index) * 100), 0, locale),
        b,
      }),
      from: p("from.seasons"),
    });
  }
  if (lines.length === 0) return null;
  return (
    <SheetCard title={p("knows")}>
      <ul className="ct-knows">
        {lines.map((l) => (
          <li key={l.key}>
            <p>{l.body}</p>
            <span>{l.from}</span>
          </li>
        ))}
      </ul>
    </SheetCard>
  );
}

/** After a cut starts, for about five minutes. */
const CUT_POLL = { every_ms: 10_000, max_polls: 30 } as const;

export function ContentScreen() {
  const [state, setState] = useState<State>({ phase: "loading" });
  /** Tile sources that didn't load: such an item gets no tile rather than an empty one. */
  const [unloadable, setUnloadable] = useState<ReadonlySet<string>>(new Set());
  const detailRef = useRef<HTMLElement | null>(null);
  const { tr, locale } = useTr("content");
  const common = useTr("common").tr;
  const plainWords = useTr("content.plain");
  const styleTr = useTr("style").tr;
  const stored = useTr("content.stored").tr;
  const day = (iso: string) => dayWord(iso, locale);
  const short = (iso: string) => shortDay(iso, locale);
  const kindWord = (kind: ContentItem["kind"]) => tr(`kind.${kind}`);
  /** M-4: what a calendar's piece is for, as one word; nothing on a piece that has no job. */
  const jobWord = (item: ContentItem) => {
    const job = item.provenance?.item?.job;
    return isPieceJob(job) ? ` · ${tr(`job.${job}`)}` : null;
  };
  const titleOf = (item: ContentItem) => itemTitle(item, tr);

  const load = useCallback(async () => {
    const failed = () =>
      setState((cur) =>
        cur.phase === "ready"
          ? { ...cur, busy: false, notice: common("unreachable") }
          : { phase: "failed" },
      );
    let content: {
      items: ContentItem[];
      producible: Producible[];
      publish_notes?: Record<string, string>;
      evidence_words?: Record<string, string>;
      publish_connect?: string[];
      connect_at?: Record<string, string>;
      real_writes?: boolean;
      watching_until?: string | null;
      plan_waiting?: string | null;
      performance?: Record<string, PerformanceLike>;
      video_calls?: Record<string, VideoCallLike>;
      market?: MarketView | null;
      moving?: { rising: number; where: "trade" | "near" | "any" | "general" } | null;
      own_posts?: OwnPostCard[];
      ads?: Record<string, AdStateLike>;
      tiktok?: Record<string, TikTokItemStateLike>;
      media?: MediaState;
      film?: Record<string, FilmSheetData>;
      context?: PostsContext | null;
    };
    let goals: { goals: Goal[]; suggestions: Suggestion[] };
    try {
      const [contentRes, goalsRes] = await Promise.all([
        fetch("/api/content"),
        fetch("/api/goals"),
      ]);
      if (contentRes.status === 401 || goalsRes.status === 401) {
        return setState({ phase: "signedout" });
      }
      if (!contentRes.ok || !goalsRes.ok) return failed();
      content = (await contentRes.json()) as typeof content;
      goals = (await goalsRes.json()) as typeof goals;
    } catch {
      return failed();
    }
    setState((cur) => ({
      phase: "ready",
      goals: goals.goals,
      suggestions: goals.suggestions,
      items: content.items,
      producible: content.producible,
      publishNotes: content.publish_notes ?? {},
      evidenceWords: content.evidence_words ?? {},
      publishConnect: content.publish_connect ?? [],
      connectAt: content.connect_at ?? {},
      realWrites: content.real_writes === true,
      watchingUntil: content.watching_until ?? null,
      planWaiting: content.plan_waiting ?? null,
      performance: content.performance ?? {},
      videoCalls: content.video_calls ?? {},
      market: content.market ?? null,
      moving: content.moving ?? null,
      ownPosts: content.own_posts ?? [],
      adCountry: cur.phase === "ready" ? cur.adCountry : "",
      ads: content.ads ?? {},
      tiktok: content.tiktok ?? {},
      media: content.media ?? null,
      film: content.film ?? {},
      context: content.context ?? null,
      confirmWithdraw: null,
      busy: false,
      notice: null,
      leads: null,
      newGoal: "",
      // A piece opened in a tab of its own is named in the address.
      open: cur.phase === "ready" ? cur.open : askedOpen(window.location.search, "item"),
    }));
  }, [common]);

  useEffect(() => {
    void load();
  }, [load]);

  // After "Cut it": look again every few seconds until the video is there. Only
  // the items and their media are renewed, so nothing half-typed is lost.
  const cutting =
    state.phase === "ready" &&
    Object.values(state.media?.footage ?? {}).some(
      (f) => f.render?.status === "queued" || f.render?.status === "rendering",
    );
  useEffect(() => {
    if (!cutting) return;
    let left = CUT_POLL.max_polls;
    const timer = setInterval(() => {
      if (left <= 0) return clearInterval(timer);
      left -= 1;
      void fetch("/api/content")
        .then(async (res) => {
          if (!res.ok) return;
          const fresh = (await res.json()) as {
            items: ContentItem[];
            media?: MediaState;
            evidence_words?: Record<string, string>;
          };
          setState((cur) =>
            cur.phase === "ready" && !cur.busy
              ? {
                  ...cur,
                  items: fresh.items,
                  media: fresh.media ?? cur.media,
                  evidenceWords: fresh.evidence_words ?? cur.evidenceWords,
                }
              : cur,
          );
        })
        .catch(() => undefined);
    }, CUT_POLL.every_ms);
    return () => clearInterval(timer);
  }, [cutting]);

  if (state.phase === "loading") {
    return (
      <main className="screen ct-screen">
        <PageHead title={tr("loading")} />
      </main>
    );
  }
  if (state.phase === "failed") {
    return (
      <main className="screen ct-screen">
        <PageHead
          title={common("unreachable")}
          aside={
            <button type="button" className="next" onClick={() => void load()}>
              {tr("again")}
            </button>
          }
        />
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
            <p className="auth-copy">{tr("signedOut.body")}</p>
            <Link className="next auth-cta" style={{ marginTop: 24 }} href="/start">
              {tr("signedOut.cta")}
            </Link>
          </section>
        </div>
      </main>
    );
  }

  const s = state;
  /** `open` names the suggestion it makes, so the notice leads to it. */
  const act = async (payload: Record<string, unknown>, doneNotice: string, open?: string) => {
    setState({ ...s, busy: true, notice: null });
    let ok = false;
    let j: {
      error?: string;
      item_ids?: string[];
      proposal_id?: string;
      waiting_proposal_id?: string;
    };
    try {
      const res = await fetch("/api/content", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      j = (await res.json()) as typeof j;
      ok = res.ok;
    } catch {
      j = { error: common("unreachable") };
    }
    if (!ok) {
      // One is waiting already: the refusal leads to it.
      const waits = j.waiting_proposal_id;
      const notice = waits ? tr("propose.planWaiting") : (j.error ?? tr("failed"));
      const leads = leadsTo(notice, waits, tr("propose.openPlan"));
      setState({ ...s, busy: false, notice, leads, planWaiting: waits ?? s.planWaiting });
      return null;
    }
    await load();
    const leads = leadsTo(doneNotice, j.proposal_id, open);
    setState((cur) => (cur.phase === "ready" ? { ...cur, notice: doneNotice, leads } : cur));
    return j;
  };

  const addGoal = async (statement: string) => {
    if (statement.trim() === "") return;
    setState({ ...s, busy: true, notice: null });
    try {
      const res = await fetch("/api/goals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ statement }),
      });
      if (!res.ok) {
        setState({ ...s, busy: false, notice: tr("failed") });
        return;
      }
    } catch {
      setState({ ...s, busy: false, notice: common("unreachable") });
      return;
    }
    // It is saved: the box empties even if the read after it fails, so it isn't added twice.
    setState({ ...s, busy: true, notice: null, newGoal: "" });
    await load();
  };

  /** Changes one goal, or takes it off; true once it is recorded. */
  const onGoal = async (init: RequestInit, query = ""): Promise<boolean> => {
    setState({ ...s, busy: true, notice: null });
    const res = await fetch(`/api/goals${query}`, init).catch(() => null);
    if (!res?.ok) {
      setState({ ...s, busy: false, notice: res ? tr("failed") : common("unreachable") });
      return false;
    }
    await load();
    return true;
  };

  const today = todayIso();
  const strips = channelStrips(s.items, today);
  const goalById = new Map(s.goals.map((g) => [g.goal_id, g]));
  const nextDate =
    s.items
      .filter((i) => i.status === "drafted" || i.status === "queued")
      .map((i) => i.scheduled_for)
      .filter((d): d is string => d !== null && d >= today)
      .sort()[0] ?? null;
  const plainTr = plainWords.tr;
  const empty = s.items.length === 0;
  const headline0 = contentHeadline(
    {
      items: s.items,
      producible: s.producible.length,
      blocked: Object.keys(s.publishNotes).length,
      nextDate: nextDate ? day(nextDate) : null,
    },
    tr,
  );
  const headline = !empty ? headline0 : plainTr(beforePosts(s.planWaiting).title);
  const leads = s.leads !== null && s.leads.notice === s.notice ? s.leads : null;

  // The open draft: the owner's pick, else the first one waiting on them, else the first draft.
  const open =
    s.items.find((i) => i.id === s.open) ??
    s.items.find((i) => i.status === "drafted" && i.publish_proposal_id !== null) ??
    s.items.find((i) => i.status === "drafted") ??
    s.items[0] ??
    null;

  const stripTitle = (channel: string, planned: number): string => {
    const kinds = new Set(
      s.items
        .filter((i) => i.channel_label === channel && i.status !== "withdrawn")
        .map((i) => i.kind),
    );
    const only = kinds.size === 1 ? [...kinds][0] : undefined;
    return tr(`strip.${only ?? "piece"}`, { count: planned });
  };

  const showDetail = () => {
    if (window.matchMedia("(max-width: 1099px)").matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start" }));
    }
  };
  const pick = (id: string) => {
    setState({ ...s, open: id });
    showDetail();
  };
  /** An approved plan becomes items; the first of them opens. */
  const produce = async (proposalId: string) => {
    const done = await act({ action: "produce", proposal_id: proposalId }, tr("propose.drafted"));
    const first = done?.item_ids?.[0];
    if (!first) return;
    setState((cur) => (cur.phase === "ready" ? { ...cur, open: first } : cur));
    showDetail();
  };

  const tiles = s.items.flatMap((item) => {
    const media = tileMedia(item);
    return media && !unloadable.has(media.src) ? [{ item, media }] : [];
  });
  const openTile = open ? tileMedia(open) : null;
  const openMedia = openTile && !unloadable.has(openTile.src) ? openTile : null;
  const calendar = calendarStrip(s.items, today);
  const calendarDays = calendar?.weeks.flat() ?? [];
  const itemById = new Map(s.items.map((i) => [i.id, i]));
  const marksDrawn = new Set(calendarDays.flatMap((d) => d.entries.map((e) => e.mark)));
  const markWord = (mark: DayMark) =>
    mark === "posted" ? tr("state.posted") : tr(`calendar.${mark}`);

  const evidenceLine = (key: string, item: ContentItem): string => {
    const m = EVIDENCE.exec(key);
    if (m?.[1] === "channels")
      return tr("evidence.channel", { channel: channelWord(item.channel_label, tr) });
    if (m?.[1] === "goals") {
      const g = m[2] ? goalById.get(m[2]) : undefined;
      return tr("evidence.goal", { goal: g?.statement ?? tr("evidence.goalUnknown") });
    }
    if (key.startsWith("account:"))
      return tr("evidence.account", { channel: channelWord(key.slice("account:".length), tr) });
    const words = s.evidenceWords[key] ?? tr("evidence.unnamed");
    // An ad, a finding or a post it learned from ("ad:…") is not a profile fact.
    return /^[a-z_]+:/.test(key) ? words : tr("evidence.fact", { fact: words });
  };
  const evidence = open?.provenance?.evidence ?? [];
  // Two keys of one thing (a channel's type and platform) are one line.
  const writtenFrom = open ? [...new Set(evidence.map((key) => evidenceLine(key, open)))] : [];
  const goalCited = evidence.some((key) => key === `goals.${open?.goal_id}.statement`);
  const servesGoal =
    !goalCited && open?.goal_id ? (goalById.get(open.goal_id)?.statement ?? null) : null;
  const learned = learnedWords(open?.provenance?.lessons, tr);
  const styleLine = followedWords(open?.provenance?.style, styleTr);
  const hasSources = writtenFrom.length > 0 || servesGoal !== null || learned !== null;
  const goalsShown = s.items.some((i) => i.goal_id && goalById.get(i.goal_id)?.statement);

  return (
    <main className="screen ct-screen">
      <PageHead
        title={headline}
        aside={
          <div className="ct-aside">
            <a className="ghost" href="#ct-goals">
              {tr("aside")}
            </a>
            {!s.watchingUntil && (
              <>
                <button
                  type="button"
                  className="ghost"
                  disabled={s.busy}
                  onClick={() =>
                    void act(
                      { action: "shotlist" },
                      tr("propose.shotlistDone"),
                      tr("propose.openShotlist"),
                    )
                  }
                >
                  {tr("propose.shotlist")}
                </button>
                <button
                  type="button"
                  className="next"
                  disabled={s.busy}
                  onClick={() =>
                    void act({ action: "plan" }, tr("propose.calendarDone"), tr("propose.openPlan"))
                  }
                >
                  {tr("propose.calendar")}
                </button>
              </>
            )}
          </div>
        }
      >
        {s.watchingUntil ? (
          <p className="ph-lede">
            {tr("propose.watching", { day: watchDay(s.watchingUntil, locale) })}
          </p>
        ) : (
          empty && (
            <p className="ph-lede">
              {plainTr(beforePosts(s.planWaiting).lede)}
              {s.planWaiting && !leads && (
                <>
                  {" "}
                  <Link href={`/proposals/${s.planWaiting}`}>{tr("propose.openPlan")}</Link>
                </>
              )}
            </p>
          )
        )}
      </PageHead>

      {s.notice && (
        <p className="ct-notice" aria-live="polite">
          {s.notice}
          {leads && (
            <>
              {" "}
              <Link href={leads.href}>{leads.word}</Link>
            </>
          )}
        </p>
      )}

      {s.moving && (
        <p className="ct-moving">
          <Link href={openAt("/studio", { focus: "st-moving" })}>
            {tr(`moving.${s.moving.where}`, { count: s.moving.rising })}
          </Link>
        </p>
      )}

      {empty && s.context && <PostsContextCard c={s.context} locale={locale} />}

      <YourStyle />

      {strips.length > 0 && (
        <ul className="ct-strips" aria-label={tr("strips.label")}>
          {strips.map((st) => {
            const pct = st.planned === 0 ? 0 : Math.round((st.posted / st.planned) * 100);
            const span =
              st.first && st.last
                ? st.first === st.last
                  ? short(st.first)
                  : rangeOf(short(st.first), short(st.last), locale)
                : tr("strips.undated");
            return (
              <li key={st.channel} className="ct-strip">
                <p className="ct-strip-label">
                  {channelWord(st.channel, tr)} · {span}
                </p>
                <p className="ct-strip-row">
                  <span className="ct-strip-title">{stripTitle(st.channel, st.planned)}</span>
                  <span className="ct-strip-fig">
                    {num(st.posted, 0, locale)} / {num(st.planned, 0, locale)}
                  </span>
                </p>
                <span
                  className={`ct-bar ${st.state}`}
                  role="img"
                  aria-label={tr("strips.bar", { posted: st.posted, planned: st.planned })}
                >
                  <span className="ct-bar-fill" style={{ width: `${pct}%` }} />
                </span>
                <p className="ct-strip-state">
                  {st.state === "behind"
                    ? tr("strips.behind", { count: st.overdue })
                    : st.state === "done"
                      ? tr("strips.done")
                      : st.next
                        ? tr("strips.next", { day: day(st.next) })
                        : tr("strips.onPace")}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {tiles.length > 0 && (
        <SheetCard title={tr("gallery.title")} className="ct-gallery">
          <ul className="ct-tiles">
            {tiles.map(({ item, media }) => {
              const w = stateWord(item, short, tr);
              const ai = aiMediaWord(item.provenance, media.kind, tr);
              const date = item.published_at ?? item.scheduled_for;
              const failed = () => setUnloadable((cur) => new Set(cur).add(media.src));
              return (
                <li key={item.id}>
                  <InPlaceLink
                    className="ct-tile"
                    href={pieceHref(item.id)}
                    aria-current={open?.id === item.id ? "true" : undefined}
                    onOpen={() => pick(item.id)}
                  >
                    <span className="ct-tile-frame" title={titleOf(item)}>
                      {media.kind === "video" ? (
                        // The fragment makes the first frame the poster where metadata alone draws none.
                        <video
                          src={`${media.src}#t=0.1`}
                          preload="metadata"
                          muted
                          playsInline
                          tabIndex={-1}
                          aria-hidden="true"
                          onError={failed}
                        />
                      ) : (
                        // A plain img: the store's own address, which next/image is not configured for.
                        <img
                          src={media.src}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          onError={failed}
                        />
                      )}
                    </span>
                    <span className="sr-only">{titleOf(item)}</span>
                    <span className="ct-tile-line">
                      {channelWord(item.channel_label, tr)} · {date ? short(date) : tr("anytime")}
                    </span>
                    <span className={`word boxed ${w.tone}`}>{w.word}</span>
                    {ai && <span className="ct-tile-ai">{ai}</span>}
                  </InPlaceLink>
                </li>
              );
            })}
          </ul>
        </SheetCard>
      )}

      {s.producible.length > 0 && (
        <SheetCard title={tr("propose.ready")} className="ct-ready">
          <ul className="ct-producible">
            {s.producible.map((p) => (
              <li key={p.id}>
                <span>{p.summary}</span>
                <button
                  type="button"
                  className="prop-btn"
                  disabled={s.busy}
                  onClick={() => void produce(p.id)}
                >
                  {p.film ? tr("propose.openFilm") : tr("propose.draft")}{" "}
                  <span aria-hidden="true">→</span>
                </button>
              </li>
            ))}
          </ul>
        </SheetCard>
      )}

      <div className="ct-grid">
        {/* The title already says when nothing is planned. */}
        {(s.items.length > 0 || calendar) && (
          <SheetCard
            title={tr("queue.label")}
            meta={s.realWrites ? undefined : tr("queue.off")}
            className="ct-queue"
            id="ct-calendar"
          >
            {calendar && (
              <div className="ct-cal">
                <p className="vz-cap">
                  {rangeOf(
                    short(calendarDays[0]?.date ?? today),
                    short(calendarDays[calendarDays.length - 1]?.date ?? today),
                    locale,
                  )}
                </p>
                <div className="ct-cal-grid" role="group" aria-label={tr("calendar.label")}>
                  {weekdayInitials(locale).map((initial, i) => (
                    <span key={i} className="ct-cal-wd" aria-hidden="true">
                      {initial}
                    </span>
                  ))}
                  {calendarDays.map((d) => (
                    <div
                      key={d.date}
                      className={`ct-cal-day${d.today ? " today" : ""}`}
                      title={day(d.date)}
                      aria-current={d.today ? "date" : undefined}
                    >
                      <span className="ct-cal-num" aria-hidden="true">
                        {num(Number(d.date.slice(8)), 0, locale)}
                      </span>
                      {d.entries.map((e) => {
                        const item = itemById.get(e.id);
                        if (!item) return null;
                        return (
                          <InPlaceLink
                            key={e.id}
                            className="ct-cal-pick"
                            href={pieceHref(e.id)}
                            title={titleOf(item)}
                            aria-label={`${titleOf(item)} · ${stateWord(item, short, tr).word}`}
                            aria-current={open?.id === e.id ? "true" : undefined}
                            onOpen={() => pick(e.id)}
                          >
                            <span className={MARK_TONE[e.mark]} aria-hidden="true" />
                          </InPlaceLink>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <ul className="vz-keys" aria-hidden="true">
                  {MARK_ORDER.filter((mark) => marksDrawn.has(mark)).map((mark) => (
                    <li key={mark}>
                      <span className={`vz-key ${MARK_TONE[mark]}`} />
                      {markWord(mark)}
                    </li>
                  ))}
                </ul>
                <ul className="sr-only">
                  {calendarDays
                    .filter((d) => d.entries.length > 0)
                    .map((d) => (
                      <li key={d.date}>
                        {day(d.date)}:{" "}
                        {d.entries
                          .map((e) => {
                            const item = itemById.get(e.id);
                            return `${item ? titleOf(item) : ""} (${markWord(e.mark)})`;
                          })
                          .join("; ")}
                      </li>
                    ))}
                </ul>
                {calendar.outside > 0 && (
                  <p className="ct-cal-more">
                    {tr("calendar.outside", { count: calendar.outside })}
                  </p>
                )}
              </div>
            )}
            {s.items.length > 0 && (
              <table className="rt ct-table">
                <thead>
                  <tr>
                    <th scope="col">{tr("col.draft")}</th>
                    {goalsShown && <th scope="col">{tr("col.goal")}</th>}
                    <th scope="col">{tr("col.state")}</th>
                    <th scope="col" className="num">
                      {tr("col.date")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {s.items.map((item) => {
                    const w = stateWord(item, short, tr);
                    const goal = item.goal_id ? goalById.get(item.goal_id) : undefined;
                    return (
                      <tr
                        key={item.id}
                        className={open?.id === item.id ? "on" : undefined}
                        data-lex={`item-${item.id}`}
                      >
                        <th scope="row" data-label={tr("col.draft")} data-lex-value="title">
                          <InPlaceLink
                            className="ct-pick"
                            href={pieceHref(item.id)}
                            aria-current={open?.id === item.id ? "true" : undefined}
                            onOpen={() => pick(item.id)}
                          >
                            {titleOf(item)}
                          </InPlaceLink>
                          <span className="src ct-sub">
                            {channelWord(item.channel_label, tr)}
                            {item.channel_label !== item.kind && ` · ${kindWord(item.kind)}`}
                            {jobWord(item)}
                          </span>
                        </th>
                        {goalsShown && (
                          <td data-label={goal?.statement ? tr("col.goal") : undefined}>
                            {goal?.statement}
                          </td>
                        )}
                        <td className="ct-state">
                          <span className={`word ${w.tone}`}>{w.word}</span>
                        </td>
                        <td data-label={tr("col.date")} className="num" data-lex-value="">
                          {item.scheduled_for ? short(item.scheduled_for) : tr("anytime")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </SheetCard>
        )}

        {open && (
          <section
            className="cs ct-detail"
            ref={detailRef}
            aria-label={tr("detail.aria", { id: titleOf(open) })}
          >
            <header className="cs-head">
              <div>
                <p className="cs-label">
                  {channelWord(open.channel_label, tr)}
                  {open.channel_label !== open.kind && ` · ${kindWord(open.kind)}`}
                  {jobWord(open)} · {open.scheduled_for ? day(open.scheduled_for) : tr("anytime")}
                </p>
                <h2 className="cs-title" id={OPEN_PIECE}>
                  {titleOf(open)}
                </h2>
              </div>
              <div className="cs-meta">
                <span className={`word ${stateWord(open, short, tr).tone}`}>
                  {stateWord(open, short, tr).word}
                </span>
              </div>
            </header>
            <div className="cs-body ct-detail-body">
              {open.media_path && (
                <div className="ct-media">
                  <p className="cs-label">
                    {tr("detail.media", { what: mediaWord(open.provenance, tr) })}
                  </p>
                  {openMedia?.kind === "video" && (
                    <video
                      key={openMedia.src}
                      src={`${openMedia.src}#t=0.1`}
                      preload="metadata"
                      controls
                      playsInline
                      aria-label={titleOf(open)}
                      onError={() => setUnloadable((cur) => new Set(cur).add(openMedia.src))}
                    />
                  )}
                  {openMedia?.kind === "image" && (
                    <img
                      src={openMedia.src}
                      alt={titleOf(open)}
                      decoding="async"
                      onError={() => setUnloadable((cur) => new Set(cur).add(openMedia.src))}
                    />
                  )}
                </div>
              )}
              <div className="ct-detail-text">
                {open.kind === "shot_list" && s.film[open.id] ? (
                  <FilmSheet film={s.film[open.id] as FilmSheetData} />
                ) : (
                  <>
                    <p className="cs-label">{bodyLabel(open.kind, tr)}</p>
                    <p className="ct-caption">
                      {/* A caption is shown word for word as it goes out; a shot list's note is read. */}
                      {open.kind === "shot_list" ? shotListText(open.body, stored) : open.body}
                    </p>
                    {isOpenSlot(open, s.media?.footage[open.id], s.items) && (
                      <Link
                        className="ct-next"
                        href={slotLink({
                          id: open.id,
                          focus: open.provenance?.item?.focus ?? "",
                          angle: open.provenance?.item?.angle,
                        })}
                      >
                        {tr("detail.ideas")} <span aria-hidden="true">→</span>
                      </Link>
                    )}
                  </>
                )}
                <p className="ct-label">{disclosureWords(open.disclosure, stored)}</p>
                {styleLine && <p className="ct-label">{styleLine}</p>}
                {hasSources && (
                  <Fold label={tr("detail.writtenFrom")}>
                    <ul className="ct-from">
                      {writtenFrom.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                      {servesGoal && <li>{tr("detail.serves", { goal: servesGoal })}</li>}
                      {learned && <li>{learned}</li>}
                    </ul>
                  </Fold>
                )}
              </div>
            </div>
            <footer className="ct-detail-foot">
              {s.publishNotes[open.id] && (
                <p className="ct-why">
                  {tr("detail.notPublishing", { why: s.publishNotes[open.id] ?? "" })}
                </p>
              )}
              {s.media?.superseded.includes(open.id) && (
                <p className="ct-why">{tr("detail.superseded")}</p>
              )}
              {s.media && s.media.footage[open.id] !== undefined && (
                <MediaPanel
                  key={panelKey(open.id, s.film[open.id])}
                  item={open}
                  media={s.media}
                  film={s.film[open.id] ?? null}
                  busy={s.busy}
                  setBusy={(busy) =>
                    setState((cur) => (cur.phase === "ready" ? { ...cur, busy } : cur))
                  }
                  onDone={async (notice) => {
                    await load();
                    setState((cur) => (cur.phase === "ready" ? { ...cur, notice } : cur));
                  }}
                  onPick={pick}
                />
              )}
              {s.media &&
                s.media.upload_mode !== "off" &&
                open.kind === "video" &&
                open.status === "drafted" &&
                s.media.footage[open.id] === undefined && (
                  <EditorWay key={`editor-${open.id}`} itemId={open.id} video busy={s.busy} />
                )}
              {s.tiktok[open.id] && (
                <TikTokPostForm
                  key={`tiktok-${open.id}`}
                  itemId={open.id}
                  state={s.tiktok[open.id] as TikTokItemStateLike}
                  aiGenerated={open.provenance?.media?.is_ai_generated === true}
                  busy={s.busy}
                  onSaved={async (notice) => {
                    await load();
                    setState((cur) => (cur.phase === "ready" ? { ...cur, notice } : cur));
                  }}
                />
              )}
              {open.status === "failed" && open.last_error && !open.practised && (
                <p className="ct-why">
                  <span className="word alarm">{tr("state.failed")}</span> {open.last_error}
                </p>
              )}
              {publishLine(open, s.realWrites, tr) && (
                <p className="ct-why">
                  {open.status === "publishing" && open.last_error && (
                    <>
                      <span className="word drift">{tr("state.unconfirmed")}</span>{" "}
                    </>
                  )}
                  {publishLine(open, s.realWrites, tr)}
                  {(open.status === "published" || open.status === "withdrawn") &&
                    open.platform_post_id && (
                      <span className="src ct-sub">
                        {tr("detail.platformId", {
                          platform: platformWord(open.platform, tr),
                          id: open.platform_post_id,
                        })}
                        {open.published_at &&
                          ` · ${tr("detail.posted", { day: day(open.published_at) })}`}
                      </span>
                    )}
                </p>
              )}
              {(() => {
                const perf = performanceLine(s.performance[open.id], tr, locale);
                if (!perf) return null;
                // This post's own figures only: two posts are never drawn on one scale.
                const bars = performanceBars(s.performance[open.id], tr, locale);
                return (
                  <>
                    {bars && (
                      <HBars
                        label={`${tr("perf.measured")} ${perf.word} ${perf.figures ?? ""}`.trim()}
                        rows={bars.rows.map((r) => ({ ...r, tone: bars.tone }))}
                      />
                    )}
                    <p className="ct-why">
                      {tr("perf.measured")}{" "}
                      <span className={`word boxed ${perf.tone}`}>{perf.word}</span>
                      {perf.figures && ` ${perf.figures}`}
                      <span className="src ct-sub">{perf.arithmetic}</span>
                    </p>
                  </>
                );
              })()}
              {(() => {
                // HW-5 (D101): the winner rule's call, against this business's own earlier videos.
                const vc = s.videoCalls[open.id];
                if (!vc || vc.age_days === null) return null;
                return (
                  <p className="ct-why">
                    {tr("call.label", { day: vc.age_days })}{" "}
                    <span className={`word boxed ${CALL_TONE[vc.call] ?? "low"}`}>
                      {tr(`call.word.${vc.call}`)}
                    </span>{" "}
                    {tr(`call.means.${vc.call}`, { count: WINNER_MIN_BASELINE })}
                    <span className="src ct-sub">{vc.arithmetic}</span>
                    {CALL_CONTINUES.has(vc.call) && (
                      <Link
                        className="ct-next"
                        href={`/studio?about=${encodeURIComponent(nextSubject(titleOf(open), vc.hook))}`}
                      >
                        {tr("call.next")} <span aria-hidden="true">→</span>
                      </Link>
                    )}
                  </p>
                );
              })()}
              {(() => {
                // P3-54: "Run this as an ad" — a proposal, never a send from this screen.
                const ad = adLine(s.ads[open.id], s.realWrites, tr);
                if (!ad) return null;
                return (
                  <p className="ct-why">
                    {ad.word && (
                      <>
                        <span className={`word boxed ${ad.tone}`}>{ad.word}</span>{" "}
                      </>
                    )}
                    {ad.text}
                  </p>
                );
              })()}
              {open.status === "published" && s.confirmWithdraw === open.id && (
                <p className="ct-why">
                  {tr(withdrawAsk(open), { platform: platformWord(open.platform, tr) })}
                </p>
              )}
              <div className="ct-actions">
                {open.status === "published" && open.platform_url && (
                  <a
                    className="prop-btn"
                    href={open.platform_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {tr("withdraw.openOn", { platform: platformWord(open.platform, tr) })}{" "}
                    <span aria-hidden="true">→</span>
                  </a>
                )}
                {/* TikTok's API has no delete: the post comes down in the TikTok app. */}
                {open.status === "published" && open.platform === "tiktok" && (
                  <p className="ct-why">{tr("tiktok.noDelete")}</p>
                )}
                {open.status === "published" && noWithdraw(open) && (
                  <p className="ct-why">{tr("withdraw.noDelete")}</p>
                )}
                {open.status === "published" &&
                  open.platform !== "tiktok" &&
                  !noWithdraw(open) &&
                  (s.confirmWithdraw === open.id ? (
                    <>
                      <button
                        type="button"
                        className="prop-btn"
                        disabled={s.busy}
                        onClick={() =>
                          void act(
                            { action: "withdraw", item_id: open.id },
                            tr("withdraw.done", { platform: platformWord(open.platform, tr) }),
                          )
                        }
                      >
                        {tr("withdraw.yes")}
                      </button>
                      <button
                        type="button"
                        className="prop-btn quiet"
                        disabled={s.busy}
                        onClick={() => setState({ ...s, confirmWithdraw: null })}
                      >
                        {tr("withdraw.keep")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="prop-btn"
                      disabled={s.busy}
                      onClick={() => setState({ ...s, confirmWithdraw: open.id })}
                    >
                      {tr("withdraw.button")}
                    </button>
                  ))}
                {(() => {
                  const ad = adLine(s.ads[open.id], s.realWrites, tr);
                  if (ad?.action === "run_ad") {
                    // D108: the place defaults to every country the business sells to; the owner may pick another.
                    const where = s.adCountry.trim();
                    return (
                      <>
                        {s.market && (
                          <AdCountryPick
                            market={s.market}
                            value={s.adCountry}
                            onChange={(c) => setState({ ...s, adCountry: c })}
                          />
                        )}
                        <button
                          type="button"
                          className="prop-btn"
                          disabled={s.busy}
                          onClick={() =>
                            void act(
                              {
                                action: "run_ad",
                                item_id: open.id,
                                ...(where !== ""
                                  ? { audience: { location: { country: where } } }
                                  : {}),
                              },
                              tr("ad.runDone"),
                            )
                          }
                        >
                          {tr("ad.run")}
                        </button>
                      </>
                    );
                  }
                  if (ad?.action === "go_live") {
                    const build = s.ads[open.id]?.build;
                    if (!build) return null;
                    return (
                      <button
                        type="button"
                        className="prop-btn"
                        disabled={s.busy}
                        onClick={() =>
                          void act({ action: "go_live", build_id: build.id }, tr("ad.goLiveDone"))
                        }
                      >
                        {tr("ad.goLive")}
                      </button>
                    );
                  }
                  if (ad?.action === "queue" && open.publish_proposal_id === null) {
                    return (
                      <Link className="prop-btn" href="/proposals">
                        {tr("ad.decide")} <span aria-hidden="true">→</span>
                      </Link>
                    );
                  }
                  return null;
                })()}
                {open.publish_proposal_id === null &&
                  open.status === "drafted" &&
                  (open.kind === "post" || open.kind === "video") &&
                  !s.publishNotes[open.id] && (
                    <button
                      type="button"
                      className="prop-btn"
                      disabled={s.busy}
                      onClick={() =>
                        void (async () => {
                          setState({ ...s, busy: true, notice: null });
                          const res = await fetch("/api/content/media", {
                            method: "POST",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({ action: "propose_publish", item_id: open.id }),
                          }).catch(() => null);
                          if (!res) {
                            setState({ ...s, busy: false, notice: common("unreachable") });
                            return;
                          }
                          const j = (await res.json().catch(() => ({}))) as {
                            error?: string;
                            proposed?: number;
                            reason?: string | null;
                          };
                          await load();
                          const notice = !res.ok
                            ? (j.error ?? tr("failed"))
                            : j.proposed
                              ? tr("publish.proposed")
                              : tr("publish.notProposed", {
                                  reason: j.reason ?? tr("publish.notQualify"),
                                });
                          setState((cur) => (cur.phase === "ready" ? { ...cur, notice } : cur));
                        })()
                      }
                    >
                      {tr("publish.propose")}
                    </button>
                  )}
                {open.publish_proposal_id !== null && open.status === "drafted" && (
                  <Link className="prop-btn ct-wide" href="/proposals">
                    {tr("action.decide")} <span aria-hidden="true">→</span>
                  </Link>
                )}
                {open.status === "failed" && open.paused_connection_id && (
                  <Link
                    className="prop-btn"
                    href={s.connectAt[open.platform ?? ""] ?? "/connections"}
                  >
                    {tr("action.reconnect")} <span aria-hidden="true">→</span>
                  </Link>
                )}
                {s.publishConnect.includes(open.id) && (
                  <Link
                    className="prop-btn"
                    href={s.connectAt[open.platform ?? ""] ?? "/connections"}
                  >
                    {tr("action.connections")} <span aria-hidden="true">→</span>
                  </Link>
                )}
              </div>
            </footer>
          </section>
        )}
      </div>

      <AccountSettings />

      <div className="ct-lower">
        <SheetCard title={tr("goals.title")} id="ct-goals">
          {s.goals.length === 0 ? (
            <p className="ct-empty">{tr("goals.empty")}</p>
          ) : (
            <ul className="ct-goal-list">
              {s.goals.map((g) => (
                <GoalRow
                  key={g.goal_id}
                  statement={g.statement}
                  meta={[
                    g.horizon ? horizonWord(g.horizon, tr) : null,
                    g.target_value && !saysFigure(g.statement, g.target_value)
                      ? tr("goals.target", { value: g.target_value })
                      : null,
                  ]
                    .filter((part) => part !== null)
                    .join(" · ")}
                  busy={s.busy}
                  onSave={(statement) =>
                    onGoal({
                      method: "PUT",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ goal_id: g.goal_id, statement }),
                    })
                  }
                  onRemove={() =>
                    onGoal({ method: "DELETE" }, `?goal_id=${encodeURIComponent(g.goal_id)}`)
                  }
                />
              ))}
            </ul>
          )}
          {s.suggestions.length > 0 && (
            <div className="ct-suggest">
              {s.suggestions.map((sug) => (
                <button
                  key={sug.source}
                  type="button"
                  className="prop-btn quiet"
                  disabled={s.busy}
                  onClick={() => void addGoal(sug.statement)}
                >
                  + {sug.statement}
                </button>
              ))}
            </div>
          )}
          <form
            className="ct-form"
            onSubmit={(e) => {
              e.preventDefault();
              void addGoal(s.newGoal);
            }}
          >
            <label className="cs-label" htmlFor="ct-new-goal">
              {tr("goals.inputLabel")}
            </label>
            <input
              id="ct-new-goal"
              className="ct-input"
              placeholder={tr("goals.placeholder")}
              value={s.newGoal}
              onChange={(e) => setState({ ...s, newGoal: e.target.value })}
            />
            <button className="prop-btn" disabled={s.busy || s.newGoal.trim() === ""}>
              {tr("goals.add")}
            </button>
          </form>
        </SheetCard>

        {s.market && (
          <SheetCard title={tr("market.title")}>
            <PostingClockLine
              market={s.market}
              busy={s.busy}
              onSave={(hour, zone) =>
                void act({ action: "posting_clock", hour, zone }, tr("market.saved"))
              }
            />
            <SellToLine market={s.market} />
          </SheetCard>
        )}

        <OwnPosts posts={s.ownPosts} />
      </div>

      <ToolIntro tool="posts">
        <p>{tr(s.realWrites ? "fine.on" : "fine.off")}</p>
      </ToolIntro>
    </main>
  );
}
