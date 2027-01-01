"use client";

// The app's one navigation. The owner's redesign of 2026-11-18, after he
// used the interactive pass (docs/DASHBOARD-OVERHAUL.md, "The owner's third
// round", L3): "the nav bar's contents are a bit messy", "up to 4 max" may
// sit at the top, the rail should fold "with all tabs having their own
// icons", and "there's no clear way to go back" from the screens that
// filled the window.
//
// So: a bar across the top with the wordmark, the business, and four
// places (Home, Decisions, Insights, Grow); then search (Ctrl+K), the bell
// and the emergency stop, in the same place on every screen. Under it, on
// the left, a rail that lists the open place's screens, each with its own
// icon, and folds to icons and back. The tab strip is gone, so the top and
// the rail never say the same thing twice.
//
// 2026-11-23, the owner: "history, how it works, and all those things that
// are under the business's name has to be on the left bar", "something that
// you contract and extend", and "I don't want the drop down menu". So "Your
// business" (the fact sheet, connections, the statement, history and the
// settings) is no longer a menu behind the business's name, which is now
// only its name: it is the rail on Home, listed in full, and the last
// section of every other place's rail, with switching business and signing
// out at the rail's foot. The rail folds from a tab at the middle of its
// edge. Lex is no longer a button in the bar: its face floats at the middle
// of the right edge and opens Lex beside the page (LexPanel.tsx). On a
// phone the four places are a bar along the bottom with "More", and the
// open place's screens are one row that scrolls sideways.
//
// 2026-12-25, asked for by the person testing the live product: one left
// column, the same place and width on every page of the frame, its names
// always written out. It no longer folds, on its own or by hand: the tab on
// its edge and the remembered fold are gone. The queue and the report keep
// their own columns in the room beside it (app/report.css, app/queue.css).
// Its list scrolls without a drawn scrollbar and its foot stays at the
// bottom of the screen. "Your business" is said with the business's own name.
//
// 2026-12-27, asked for by the same person (TASKS-TEDI 13, 24, 86 and 87):
// the left column is the business's own menu, the same list on every page. A
// place with screens of its own (Decisions, Insights, Grow) lists them in a
// second, narrower column beside it (SideColumn), under a title each where
// there is more than one group. Every screen this business has is listed:
// nothing waits behind a "more". Where there is no room for a second column
// it is a row above the page (app/shell.css).
//
// The menu's data did not change: GROUPS is still six groups, each screen
// in exactly one, and PLACES says which groups make a place. The landing,
// the interview, sign-in, the operator panel and a stranger's shared report
// never show any of it.
//
// The shell is interactive (docs/DASHBOARD-OVERHAUL.md B): the counts stay
// live, a thin cobalt bar shows while the next screen loads, "Ask Lex" opens
// the conversation as a side sheet on any screen (LexPanel.tsx), and the
// keyboard works (Shortcuts.tsx).

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { LogOut, Menu as MenuIcon, Repeat, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import type en from "../../messages/en.json";
import { usePathname, useRouter } from "next/navigation";
import type { NavCounts } from "../../app/api/nav/route";
import { DeepLinkMark } from "../sheet/DeepLinkMark";
import { AccessProvider } from "../auth/RoleContext";
import type { NavAccess } from "../../app/api/nav/route";
import type { SizeBand, SizeFeatureKey } from "../../lib/core/size-features";
import { showsFor } from "../../lib/core/size-features";
import { signInPath } from "../../lib/auth/return-to";
import { roleAllows } from "../../lib/auth/role-actions";
import { EmergencyStop } from "../execution/EmergencyStop";
import { useStopped } from "../execution/useStopped";
import { LexFace, lexState } from "../brand/LexFace";
import { Logo } from "../brand/Mark";
import { LanguageToggle } from "../locale/LanguageToggle";
import { useLaterWords } from "../locale/Words";
import { InPlaceLink } from "../ui/InPlaceLink";
import { Kbd } from "../ui/Kbd";
import { Sheet } from "../ui/Sheet";
import { ToastProvider, useToast } from "../ui/Toast";
import { CommandPalette, rememberScreen } from "./CommandPalette";
import type { PaletteScreen } from "./CommandPalette";
import { LaterSheet } from "./LaterSheet";
import { LexHost, inlineComposer } from "./LexPanel";
import { NoteFab } from "./NoteFab";
import { Notifications } from "./Notifications";
import { RouteProgress } from "./RouteProgress";
import { type AttentionItem, needAt } from "./attention";
import { Shortcuts } from "./Shortcuts";
import {
  BusinessNameProvider,
  ConnectRemindersProvider,
  NavCountsProvider,
  NavRefreshProvider,
  PageAgain,
  RelatedProvider,
  ReviewOpenerProvider,
  useLex,
  useLexBusy,
  useLexWaiting,
  useNavRefresh,
} from "./NavContext";
import type { ReviewOpener } from "./NavContext";
import { PlaceIcon, ScreenIcon } from "./nav-icons";
import { useBarFit } from "./useBarFit";
import { usePutAway } from "./usePutAway";
import { useStepAside } from "./useStepAside";
// Keeps the browser's offer to install ScaleX until Settings asks for it.
import "../watch/install";
import "../../app/shell.css";

// Fetched when a decision is first opened in place from Lex or the
// conversation page: the sheet, the proposal's body and the queue's styles
// are not every screen's to carry.
const ReviewSheet = dynamic(() => import("../proposals/ReviewSheet").then((m) => m.ReviewSheet), {
  ssr: false,
});

export interface Item {
  href: string;
  /** The English label; the screen shows the catalogue's (nav.item.<feature>), which a test holds equal in English. */
  label: string;
  /** Its row in the size-feature table (lib/core/size-features.ts). */
  feature: SizeFeatureKey;
  /** The place's front page: listed first in its column, above the titled groups. */
  front?: boolean;
  count?: (c: NavCounts, words?: CountWords) => string | null;
  /**
   * What the count counts, where the number alone would not say: read out in
   * its place and shown on hover (nav.count.<this>).
   */
  counts?: "questions";
  /**
   * Feature 34: whether the screen exists for this business at all, read
   * from data the menu's counts carry (never an if on a business type). An
   * item with this shows only once the counts say yes.
   */
  appliesTo?: (c: NavCounts) => boolean;
  /**
   * Pages of this screen that live at an address of their own: the shadow
   * summary is opened from "What I may do" and belongs to it. A path under
   * the item's own address needs no entry here.
   */
  pages?: readonly string[];
  /**
   * 2026-12-25: a page of Settings. Settings opens it, and search and its own
   * address still find it; the menu does not list it.
   */
  inSettings?: boolean;
}

export interface Group {
  key: string;
  label: string;
  items: Item[];
}

const n = (v: number) => (v > 0 ? String(v) : null);

/** A count said in words — "1 to fix" — in English unless a translator is given. */
export type CountWords = (kind: "fixing", count: number) => string;
const ENGLISH_COUNT: CountWords = (_kind, count) => `${count} to fix`;

/**
 * P3-24b: a connection that needs fixing needs the owner, so the count beside
 * Connections says so ("1 to fix", for there is no room for more) until it is
 * put right; otherwise it is the connected count, as before.
 */
export function connectionsCount(
  c: Pick<NavCounts, "connections" | "needs_reconnect">,
  words: CountWords = ENGLISH_COUNT,
) {
  const fixing = c.needs_reconnect ?? 0;
  return fixing > 0 ? words("fixing", fixing) : n(c.connections);
}

/**
 * P4-11: tickets waiting for a person outrank everything else on Support;
 * otherwise the support proposals waiting for approval. A number alone, as
 * beside every other screen: the red light and its spoken words say it is
 * waiting, and "4 open" left no room for the screen's own name (2026-12-27).
 */
export function supportCount(c: Pick<NavCounts, "support_open" | "by_module">) {
  return n(c.support_open ?? 0) ?? n(c.by_module.support ?? 0);
}

export const GROUPS: readonly Group[] = [
  {
    key: "today",
    label: "Today",
    // Before the first diagnosis, Home is Getting started (/start, ux-spec §7.0).
    items: [{ href: "/home", label: "Home", feature: "nav.home", pages: ["/start"] }],
  },
  {
    key: "approve",
    label: "To approve",
    items: [
      {
        href: "/proposals",
        label: "Waiting for you",
        feature: "nav.proposals",
        count: (c) => n(c.pending),
      },
      {
        href: "/ladder",
        label: "What Lex may do",
        feature: "nav.ladder",
        pages: ["/shadow"],
      },
    ],
  },
  {
    key: "insights",
    label: "Insights",
    items: [
      {
        href: "/report",
        label: "Report",
        feature: "nav.report",
        // A finding being solved that waits for them: a question, or a plan to start.
        count: (c) => n(c.solving?.length ?? 0),
      },
      { href: "/charts", label: "Charts", feature: "nav.charts" },
      {
        href: "/watch",
        label: "Watching",
        feature: "nav.watch",
        count: (c) => (c.watch ? `${c.watch.day}/${c.watch.of}` : null),
      },
      {
        href: "/progress",
        label: "Goals",
        feature: "nav.goals",
        count: (c) => n(c.goals),
      },
      { href: "/cash", label: "Cash flow", feature: "nav.cash" },
      { href: "/hours", label: "Trading hours", feature: "nav.hours" },
      {
        href: "/team",
        label: "Team cover",
        feature: "nav.team",
        // P5-18 (rule 28): off by default; only the owner's switch on /watch shows it.
        appliesTo: (c) => c.team === true,
      },
      { href: "/patterns", label: "Seasons & bundles", feature: "nav.patterns" },
      // P6-05: payments SYB prepares and the owner pays in their own bank.
      // Owner only (least privilege, the owner's decision of 2026-11-09): a
      // manager or a viewer never sees it, as /api/payments refuses them.
      {
        href: "/payments",
        label: "Payments",
        feature: "nav.payments",
        appliesTo: (c) => c.access !== undefined && roleAllows(c.access.role, "payments.read"),
      },
      {
        href: "/stock",
        label: "Stock",
        feature: "nav.stock",
        appliesTo: (c) => c.stock === true,
        count: (c) => n(c.by_module.stock ?? 0),
      },
      { href: "/blindspots", label: "Missing from your site", feature: "nav.blindspots" },
      { href: "/competitors", label: "Competitors", feature: "nav.competitors" },
      {
        href: "/benchmarks",
        label: "Similar businesses",
        feature: "nav.benchmarks",
      },
    ],
  },
  {
    key: "grow",
    label: "Grow",
    items: [
      // 2026-11-23, the owner: Grow's screens "can't really be comprehended
      // easily". The place opens on a page that says what each tool does.
      { href: "/grow", label: "All tools", feature: "nav.grow", front: true },
      { href: "/plan", label: "Marketing plan", feature: "nav.plan" },
      {
        href: "/content",
        label: "Posts",
        feature: "nav.content",
        count: (c) => n(c.by_module.content ?? 0),
      },
      // The growth studio is this tool's second tab (2026-11-23): one place for ads and videos.
      {
        href: "/studio",
        label: "Ads and videos",
        feature: "nav.studio",
        pages: ["/growth"],
      },
      {
        href: "/site",
        label: "Website",
        feature: "nav.site",
        count: (c) => n(c.by_module.site ?? 0),
      },
      { href: "/simulate", label: "Test an idea", feature: "nav.simulate" },
    ],
  },
  {
    key: "customers",
    label: "Keep customers",
    items: [
      { href: "/customers", label: "Customer list", feature: "nav.customers" },
      // Idea 45: every business has reviews somewhere, so it always shows.
      { href: "/reviews", label: "Reviews", feature: "nav.reviews" },
      {
        href: "/carts",
        label: "Abandoned carts",
        feature: "nav.carts",
        // Idea 47: only with a store connection that reads carts (Shopify today).
        appliesTo: (c) => c.carts === true,
      },
      {
        href: "/pipeline",
        label: "Business deals",
        feature: "nav.pipeline",
        appliesTo: (c) => c.pipeline === true,
        count: (c) => n(c.by_module.pipeline ?? 0),
      },
      {
        href: "/support",
        label: "Messages",
        feature: "nav.support",
        count: supportCount,
      },
    ],
  },
  {
    key: "business",
    label: "Your business",
    items: [
      {
        href: "/profile",
        label: "Fact sheet",
        feature: "nav.factsheet",
        // What is left for the person to answer, as the fact sheet itself lists it.
        count: (c) => n(c.open_questions ?? 0),
        counts: "questions",
      },
      {
        href: "/connections",
        label: "Connected platforms",
        feature: "nav.connections",
        count: connectionsCount,
      },
      { href: "/statement", label: "Monthly statement", feature: "nav.statement" },
      { href: "/history", label: "History", feature: "nav.history" },
      { href: "/mode", label: "How Lex works", feature: "nav.mode" },
      { href: "/partner", label: "Partner console", feature: "nav.partner" },
      { href: "/billing", label: "Plan and billing", feature: "nav.billing" },
      // 2026-12-25: one entry for every setting (it was five): the weekly
      // summary, warnings, phone notifications and areas on the page itself,
      // the rest as its pages below.
      { href: "/settings", label: "Settings", feature: "nav.settings" },
      // L-1: the language you read, and the business's language and currency.
      {
        href: "/settings/language",
        label: "Language and currency",
        feature: "nav.language",
        inSettings: true,
      },
      {
        href: "/settings/team",
        label: "Team access",
        feature: "nav.team_access",
        // Idea 52: who can sign in — there is a team once someone has signed up.
        appliesTo: (c) => c.access?.signed_in === true,
        inSettings: true,
      },
      {
        href: "/settings/mandates",
        label: "Accountants and agencies",
        feature: "nav.mandates",
        inSettings: true,
      },
      {
        href: "/settings/data",
        label: "Delete this business",
        feature: "nav.erasure",
        inSettings: true,
      },
    ],
  },
];

/** The journey (ux-spec §7.0): the places whose screens read the business's data. */
const WAITING_GROUPS: ReadonlySet<string> = new Set(["approve", "insights", "grow", "customers"]);

/**
 * Pure: whether a screen waits for the business's first diagnosis. It is
 * listed, dimmed and not a link, so a new owner sees what is coming
 * without opening empty screens. The report itself is the step that ends
 * the wait. Counts still loading (null) or from before this field wait for nothing.
 */
export function waitsForSetUp(
  groupKey: string,
  item: Pick<Item, "href">,
  counts: Pick<NavCounts, "set_up"> | null,
): boolean {
  return counts?.set_up === false && WAITING_GROUPS.has(groupKey) && item.href !== "/report";
}

/**
 * Pure: the groups as a business of this size sees them — items the
 * size-feature table hides are left out, and a group left empty drops.
 * A null band (nothing stated, no headcount) shows every item. With
 * `counts` given, an item that exists only for some businesses (appliesTo)
 * shows when they say it applies; null counts (still loading) hide it.
 */
export function visibleGroups(band: SizeBand | null, counts?: NavCounts | null): Group[] {
  const applies = (i: Item) =>
    i.appliesTo === undefined || counts === undefined || (counts !== null && i.appliesTo(counts));
  return GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => showsFor(i.feature, band) && applies(i)),
  })).filter((g) => g.items.length > 0);
}

const LOOSE_ROUTES = ["/chat"];

const matches = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** Pure: whether a path is this item's screen: its address, a page under it, or one it names. */
export function onItem(path: string, item: Pick<Item, "href" | "pages">): boolean {
  return matches(path, item.href) || (item.pages ?? []).some((p) => matches(path, p));
}

/** Pure: the items a menu lists for a group: all but the pages of Settings. */
export function menuItems(group: Group): Item[] {
  return group.items.filter((i) => !i.inSettings);
}

/** Screens that already carry the emergency stop in their own body. */
const OWN_STOP: readonly string[] = []; // /site (2026-11-23) and /content (2026-12-27) gave theirs up: the bar carries it

/** Pure: whether the bar across the top carries the emergency stop on this path. */
export function stripStop(path: string): boolean {
  return !OWN_STOP.some((r) => matches(path, r));
}

/** Pure: the group a path belongs to, or null when it isn't an owner screen. */
export function groupFor(path: string): Group | null {
  if (path.startsWith("/support/test")) return null; // the stand-in for an owner's own site
  return GROUPS.find((g) => g.items.some((i) => onItem(path, i))) ?? null;
}

/** Pure: the screen a group opens on: its first. */
export function groupHome(group: Pick<Group, "items">): string {
  return group.items[0]?.href ?? "/home";
}

/** Pure: whether a path is inside the frame: the bar across the top and the column on the left. */
export function showsNav(path: string): boolean {
  return groupFor(path) !== null || LOOSE_ROUTES.some((r) => matches(path, r));
}

/* ── the places ── */

export type PlaceKey = "home" | "decisions" | "insights" | "grow" | "business";

export interface Place {
  key: PlaceKey;
  /** The groups of GROUPS whose screens make this place, in order. */
  groups: readonly string[];
  /** One of the four across the top; "business" is behind the business's name. */
  top: boolean;
}

/**
 * The four places across the top (the owner: "up to 4 max"), and the one
 * behind the business's name. Customers sits inside Grow.
 */
export const PLACES: readonly Place[] = [
  { key: "home", groups: ["today"], top: true },
  { key: "decisions", groups: ["approve"], top: true },
  { key: "insights", groups: ["insights"], top: true },
  { key: "grow", groups: ["grow", "customers"], top: true },
  { key: "business", groups: ["business"], top: false },
];

/** Pure: the place a path belongs to; the conversation page belongs to Home. */
export function placeFor(path: string): PlaceKey | null {
  if (LOOSE_ROUTES.some((r) => matches(path, r))) return "home";
  const g = groupFor(path);
  if (!g) return null;
  return PLACES.find((p) => p.groups.includes(g.key))?.key ?? null;
}

/** Pure: a place's groups as this business sees them, in the place's own order. */
export function placeGroups(place: PlaceKey, groups: readonly Group[]): Group[] {
  const p = PLACES.find((x) => x.key === place);
  return p ? p.groups.flatMap((k) => groups.filter((g) => g.key === k)) : [];
}

/** Pure: the screen a place opens on — its first group's first screen. */
export function placeHome(place: PlaceKey, groups: readonly Group[]): string {
  const first = placeGroups(place, groups)[0];
  return first ? groupHome(first) : "/home";
}

/** The titles in the second column (nav.section.<this>, or the group's own name for "customers"). */
export type SectionKey = "marketing" | "customers" | "doing" | "running" | "compare";

/** One group of screens in the second column. */
export interface SideSection {
  key: string;
  /** Its title; null for a place's front page, and where the place has one group only. */
  title: SectionKey | null;
  /** The group its screens come from, which says whether they wait for the first diagnosis. */
  group: string;
  items: Item[];
}

/** Insights' screens in three groups an owner would look under, six at most in each. */
export const INSIGHT_SECTIONS: readonly { key: SectionKey; hrefs: readonly string[] }[] = [
  { key: "doing", hrefs: ["/report", "/charts", "/watch", "/progress"] },
  {
    key: "running",
    hrefs: ["/cash", "/payments", "/stock", "/hours", "/team", "/patterns"],
  },
  { key: "compare", hrefs: ["/benchmarks", "/competitors", "/blindspots"] },
];

/**
 * Pure: what the second column lists on a place: every screen of the place
 * this business has, its front page first. Empty on Home and on the business's
 * own pages, whose screens are the main column.
 */
export function sideSections(place: PlaceKey, groups: readonly Group[]): SideSection[] {
  if (place === "home" || place === "business") return [];
  const own = placeGroups(place, groups);
  const front = own.flatMap((g) =>
    g.items
      .filter((i) => i.front)
      .map((i) => ({ key: "front", title: null, group: g.key, items: [i] })),
  );
  const rest = own.flatMap((g): SideSection[] => {
    const items = menuItems(g).filter((i) => !i.front);
    if (g.key === "insights")
      return INSIGHT_SECTIONS.map((s) => ({
        key: s.key,
        title: s.key,
        group: g.key,
        items: s.hrefs.flatMap((href) => items.filter((i) => i.href === href)),
      }));
    const title = g.key === "grow" ? "marketing" : g.key === "customers" ? "customers" : null;
    return [{ key: g.key, title, group: g.key, items }];
  });
  return [...front, ...rest].filter((s) => s.items.length > 0);
}

/**
 * Pages worth opening from one that sits in another place, so the columns do
 * not list them together (TASKS-TEDI 24).
 */
export const NEAR: Readonly<Record<string, readonly string[]>> = {
  "/report": ["/simulate"],
  "/progress": ["/simulate"],
  "/simulate": ["/report", "/progress"],
};

/**
 * Pure: the screens of other places that go with this one, as this business
 * sees them: `groups` are already its own, and a screen still waiting for the
 * first diagnosis is no link.
 */
export function nearItems(
  path: string,
  groups: readonly Group[],
  counts: Pick<NavCounts, "set_up"> | null,
): Item[] {
  return (NEAR[path] ?? []).flatMap((href) =>
    groups.flatMap((g) =>
      g.items.filter((i) => i.href === href && !waitsForSetUp(g.key, i, counts)),
    ),
  );
}

/** How often the menu's counts are read again while the tab is visible. */
const COUNTS_EVERY_MS = 60_000;
/** A window that regains focus reads again, but not more often than this. */
const FOCUS_GAP_MS = 10_000;

/**
 * The menu's counts. Read on every move (so a decision just made is
 * reflected), and, on an owner screen (`live`), again every minute while
 * the tab is visible, when the window regains focus, and whenever a screen
 * asks through `useNavRefresh()` (docs/DASHBOARD-OVERHAUL.md B4).
 */
function useCounts(path: string, live: boolean): { counts: NavCounts | null; refresh: () => void } {
  const [counts, setCounts] = useState<NavCounts | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  // A stranger's page (a shared report, idea 51) never asks for the owner's counts.
  const shared = path.startsWith("/shared/");

  useEffect(() => {
    if (shared) return;
    let alive = true;
    void fetch("/api/nav", { cache: "no-store" })
      .then(async (res) => {
        // No session and no interview under way: there is nothing of anyone's
        // to show on an owner screen. The visitor signs in and comes back
        // here (Home has always done this on the server; every other screen
        // drew the frame around nothing). A failed read is not a 401 and
        // sends nobody anywhere.
        if (res.status === 401 && live && alive) {
          window.location.replace(signInPath(path));
          return null;
        }
        return res.ok ? ((await res.json()) as NavCounts) : null;
      })
      .then((c) => {
        if (alive && c) setCounts(c);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [path, tick, shared, live]);

  useEffect(() => {
    if (!live || shared) return;
    let last = Date.now();
    const again = () => {
      if (document.visibilityState !== "visible") return;
      last = Date.now();
      refresh();
    };
    const every = window.setInterval(again, COUNTS_EVERY_MS);
    const onFocus = () => {
      if (Date.now() - last >= FOCUS_GAP_MS) again();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(every);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [live, shared, refresh]);

  return { counts, refresh };
}

/** The catalogue key of a menu item's label: its size-feature key without "nav.". */
export type NavItemKey = keyof (typeof en)["nav"]["item"];
export type NavGroupKey = keyof (typeof en)["nav"]["group"];
export const itemKey = (i: Pick<Item, "feature">): NavItemKey => i.feature.slice(4) as NavItemKey;

/** Pure: which of the role lines applies — none before sign-up. */
export function roleKey(access: NavAccess | null | undefined): NavAccess["role"] | null {
  if (!access || !access.signed_in) return null;
  return access.role;
}

const ROLE_LINE: Record<NavAccess["role"], string> = {
  owner: "You're an owner here",
  manager: "You're a manager here",
  viewer: "You're a viewer here: you can read, and press stop",
};

/** Pure: the quiet line under the menu saying who you are here, in English (nav.role.* on screen). */
export function roleLine(access: NavAccess | null | undefined): string | null {
  const key = roleKey(access);
  return key === null ? null : ROLE_LINE[key];
}

type NavT = ReturnType<typeof useTranslations<"nav">>;

/** A place's name: Home is the Home screen's own word, the rest are the groups'. */
function placeName(t: NavT, place: PlaceKey): string {
  if (place === "home") return t("item.home");
  if (place === "decisions") return t("place.decisions");
  if (place === "insights") return t("group.insights");
  if (place === "grow") return t("group.grow");
  return t("group.business");
}

function SignOut({ className, role }: { className: string; role?: "menuitem" | undefined }) {
  const t = useTranslations("nav");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      role={role}
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
        router.push("/login");
      }}
    >
      <LogOut size={17} strokeWidth={1.75} aria-hidden="true" />
      <span>{busy ? t("signingOut") : t("signOut")}</span>
    </button>
  );
}

/** The number beside a screen, with what it counts said in full where the number alone would not tell. */
export function ItemCount({
  item,
  count,
  need = null,
}: {
  item: Pick<Item, "counts">;
  count: string | null;
  /** Something behind it needs the owner (attention.ts): the small red light. */
  need?: AttentionItem | null;
}) {
  const t = useTranslations("nav");
  if (count === null) return null;
  const said = need
    ? t(`bell.${need.key}`, { count: need.count })
    : item.counts
      ? t(`count.${item.counts}`, { count: Number(count) })
      : null;
  if (said === null) return <span className="sx-item-count">{count}</span>;
  return (
    <span className={need ? "sx-item-count is-needed" : "sx-item-count"} title={said}>
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{said}</span>
    </span>
  );
}

/**
 * What sits behind the business's name: the screens of "Your business",
 * the other businesses this person belongs to (idea 52, plain form posts to
 * /api/auth/switch, names only), who they are here, and the way out. One
 * list, drawn as a menu on a desk and as a sheet on a phone.
 */
function BusinessLinks({
  as,
  group,
  path,
  counts,
  words,
  access,
}: {
  as: "menu" | "sheet";
  group: Group | null;
  path: string;
  counts: NavCounts | null;
  words: CountWords;
  access: NavAccess | null;
}) {
  const t = useTranslations();
  const item = as === "menu" ? "ui-menu-item sx-menu-item" : "sx-sheet-item";
  const role = as === "menu" ? ("menuitem" as const) : undefined;
  const others =
    access && access.businesses.length > 1 ? access.businesses.filter((b) => !b.current) : [];
  const who = roleKey(access);
  return (
    <>
      {(group ? menuItems(group) : []).map((i) => {
        const active = onItem(path, i);
        const c = counts && i.count ? i.count(counts, words) : null;
        if (group && waitsForSetUp(group.key, i, counts)) {
          return (
            <span
              key={i.href}
              role={role}
              className={`${item} sx-waits`}
              aria-disabled="true"
              title={t("journey.waits")}
            >
              <ScreenIcon href={i.href} size={17} />
              <span className="sx-item-label">{t(`nav.item.${itemKey(i)}`)}</span>
            </span>
          );
        }
        return (
          <Link
            key={i.href}
            href={i.href}
            role={role}
            className={item}
            aria-current={active ? "page" : undefined}
          >
            <ScreenIcon href={i.href} size={17} />
            <span className="sx-item-label">{t(`nav.item.${itemKey(i)}`)}</span>
            <ItemCount item={i} count={c} need={needAt(counts, i.href)} />
          </Link>
        );
      })}
      {others.length > 0 && (
        <form method="post" action="/api/auth/switch" className="sx-switch">
          <p className="ui-menu-label">{t("nav.switchBusiness")}</p>
          {others.map((b) => (
            <button
              key={b.account_id}
              type="submit"
              role={role}
              name="account_id"
              value={b.account_id}
              className={item}
            >
              <Repeat size={17} strokeWidth={1.75} aria-hidden="true" />
              <span className="sx-item-label">{b.name ?? t("common.businessUnnamed")}</span>
            </button>
          ))}
        </form>
      )}
      <div className="sx-menu-foot">
        {who && <p className="sx-who">{t(`nav.role.${who}`)}</p>}
        <SignOut className={item} role={role} />
      </div>
    </>
  );
}

/**
 * Lex's face afloat at the middle of the right edge (above the bar on a
 * phone), wherever the page has no composer of its own: where Lex is always
 * found (the owner, 2026-11-23: "the icon has to be floating ... on the
 * right"). It gives way to Lex beside the page, which it opens, and on a phone
 * to the page while someone reads down it (app/shell.css).
 */
function LexFab({ path, stopped }: { path: string; stopped: boolean | null }) {
  const t = useTranslations("nav");
  const lex = useLex();
  const busy = useLexBusy();
  const waiting = useLexWaiting();
  const aside = useStepAside();
  if (inlineComposer(path) !== null) return null;
  return (
    <InPlaceLink
      href="/chat"
      className="sx-fab"
      data-aside={(aside && !waiting) || undefined}
      aria-label={waiting ? t("answered") : t("ask")}
      title={waiting ? t("answered") : undefined}
      onOpen={() => lex.open()}
    >
      <LexFace size={46} state={lexState({ stopped: stopped === true, working: busy })} />
      {/* An answer that came while Lex was closed (components/nav/LexPanel arrivedUnseen). */}
      {waiting && <span className="sx-answer" aria-hidden="true" />}
    </InPlaceLink>
  );
}

/**
 * A decision opened in place from anywhere in the frame: Lex's pop-up and the
 * conversation page, where "Open" used to leave for the decision's own page
 * (the review's round 1). One sheet for the whole frame, read from the server
 * only when it is first wanted. Home keeps its own, which lives in its
 * address. The answer is recorded by the sheet through the queue's own
 * endpoint (rule 12); this only closes it, says so and reads the counts again.
 */
function FrameReview({
  path,
  stopped,
  children,
}: {
  path: string;
  stopped: boolean | null;
  children: ReactNode;
}) {
  const t = useTranslations("home");
  const nav = useTranslations("nav");
  const refresh = useNavRefresh();
  const toast = useToast();
  const [open, setOpen] = useState<{ id: string; after: (() => void) | null } | null>(null);
  const opener = useCallback<ReviewOpener>(
    (id, after) => setOpen({ id, after: after ?? null }),
    [],
  );
  // A decision opened over one page is not carried to the next.
  useEffect(() => setOpen(null), [path]);
  return (
    <ReviewOpenerProvider value={opener}>
      {children}
      {open && (
        <LaterSheet title={nav("item.proposals")} onClose={() => setOpen(null)}>
          <ReviewSheet
            id={open.id}
            halted={stopped === true}
            returnTo={path}
            onClose={() => setOpen(null)}
            onAnswered={(_id, answer) => {
              const after = open.after;
              setOpen(null);
              toast(answer === "approve" ? t("toast.approved") : t("toast.declined"));
              refresh();
              after?.();
            }}
          />
        </LaterSheet>
      )}
    </ReviewOpenerProvider>
  );
}

/** "Ctrl" or, on a Mac, "⌘": known only in the browser, so the server says Ctrl. */
function ModKey() {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return <Kbd>{mac ? "⌘" : "Ctrl"}</Kbd>;
}

/** One line of a column: the screen's icon, name and count, or the same dimmed while it waits for the first diagnosis. */
function ColumnItem({
  item,
  group,
  path,
  counts,
  words,
  icon,
}: {
  item: Item;
  group: string;
  path: string;
  counts: NavCounts | null;
  words: CountWords;
  icon: number;
}) {
  const t = useTranslations();
  const label = t(`nav.item.${itemKey(item)}`);
  if (waitsForSetUp(group, item, counts)) {
    return (
      <li>
        <span className="sx-item sx-waits" aria-disabled="true" title={t("journey.waits")}>
          <ScreenIcon href={item.href} size={icon} />
          <span className="sx-item-label">{label}</span>
        </span>
      </li>
    );
  }
  return (
    <li>
      <Link
        href={item.href}
        className="sx-item"
        aria-current={onItem(path, item) ? "page" : undefined}
      >
        <ScreenIcon href={item.href} size={icon} />
        <span className="sx-item-label">{label}</span>
        <ItemCount
          item={item}
          count={counts && item.count ? item.count(counts, words) : null}
          need={needAt(counts, item.href)}
        />
      </Link>
    </li>
  );
}

/**
 * The main column: the business's own menu, the same list in the same place
 * on every page of the frame. The foot under the list stays where it is.
 */
export function Rail({
  title,
  group,
  path,
  counts,
  words,
  access,
}: {
  /** The column's name, spoken and never drawn: the business's own, which the bar above shows. */
  title: string;
  /** The business's screens; null only if this business sees none. */
  group: Group | null;
  path: string;
  counts: NavCounts | null;
  words: CountWords;
  access: NavAccess | null;
}) {
  return (
    <nav className="sx-rail" aria-label={title}>
      <div className="sx-rail-list">
        {group && (
          <ul>
            {menuItems(group).map((i) => (
              <ColumnItem
                key={i.href}
                item={i}
                group={group.key}
                path={path}
                counts={counts}
                words={words}
                icon={18}
              />
            ))}
          </ul>
        )}
      </div>
      <RailFoot access={access} />
    </nav>
  );
}

/**
 * The second column, right of the main one: the open place's own screens in
 * their groups, all of them. Where there is no room for it, and on a phone, it
 * is one row above the page that scrolls sideways.
 */
export function SideColumn({
  title,
  sections,
  path,
  counts,
  words,
}: {
  /** The place's name, spoken and never drawn: the bar above shows it lit. */
  title: string;
  sections: readonly SideSection[];
  path: string;
  counts: NavCounts | null;
  words: CountWords;
}) {
  const t = useTranslations("nav");
  const side = useRef<HTMLElement>(null);
  // As a row, the open screen is brought into view.
  useEffect(() => {
    const nav = side.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth) return;
    const at = nav.querySelector<HTMLElement>("[aria-current]");
    if (!at) return;
    const a = at.getBoundingClientRect();
    const n = nav.getBoundingClientRect();
    nav.scrollLeft += a.left - n.left - (n.width - a.width) / 2;
  }, [path]);
  return (
    <nav className="sx-side" aria-label={title} ref={side}>
      {sections.map((s) => {
        const heading =
          s.title === null
            ? null
            : s.title === "customers"
              ? t("group.customers")
              : t(`section.${s.title}`);
        return (
          <div key={s.key} className="sx-side-group">
            {heading && (
              <p className="sx-rail-sec" aria-hidden="true">
                {heading}
              </p>
            )}
            <ul aria-label={heading ?? undefined}>
              {s.items.map((i) => (
                <ColumnItem
                  key={i.href}
                  item={i}
                  group={s.group}
                  path={path}
                  counts={counts}
                  words={words}
                  icon={16}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/**
 * The main column's foot: the other businesses this person belongs to (idea
 * 52, plain form posts to /api/auth/switch, names only), who they are here,
 * and the way out.
 */
function RailFoot({ access }: { access: NavAccess | null }) {
  const t = useTranslations();
  const others =
    access && access.businesses.length > 1 ? access.businesses.filter((b) => !b.current) : [];
  const who = roleKey(access);
  return (
    <div className="sx-rail-foot">
      {others.length > 0 && (
        <form method="post" action="/api/auth/switch" className="sx-switch">
          <p className="sx-rail-sec">{t("nav.switchBusiness")}</p>
          <ul>
            {others.map((b) => {
              const name = b.name ?? t("common.businessUnnamed");
              return (
                <li key={b.account_id}>
                  <button
                    type="submit"
                    name="account_id"
                    value={b.account_id}
                    className="sx-item"
                    title={name}
                  >
                    <Repeat size={18} strokeWidth={1.75} aria-hidden="true" />
                    <span className="sx-item-label">{name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </form>
      )}
      {who && <p className="sx-who sx-rail-sec">{t(`nav.role.${who}`)}</p>}
      <SignOut className="sx-item sx-signout" />
    </div>
  );
}

export function AppFrame({ children }: { children: ReactNode }) {
  const t = useTranslations("nav");
  const words: CountWords = (kind, count) => t(`count.${kind}`, { count });
  const path = usePathname() ?? "/";
  const framed = showsNav(path);
  // What opens over a page has its words fetched as soon as the page is up.
  const { want } = useLaterWords();
  useEffect(() => {
    if (framed) want();
  }, [framed, want]);
  const { counts, refresh } = useCounts(path, framed);
  const reminders = usePutAway(counts?.to_connect ?? [], refresh);
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const stopped = useStopped(framed);
  // The bar folds until what it holds fits, in any language (useBarFit.ts).
  const bar = useRef<HTMLElement>(null);
  useBarFit(bar, framed);
  // The palette's "Recent": the owner screens visited, latest first.
  useEffect(() => {
    if (groupFor(path)) rememberScreen(path);
  }, [path]);
  const access = counts?.access ?? null;
  // What the business's own section is called everywhere: its name, once one is known.
  const name = counts?.business ?? t("group.business");
  const groups = visibleGroups(counts?.size_band?.band ?? null, counts);
  const screens: PaletteScreen[] = groups.flatMap((g) =>
    g.items.map((i) => ({
      href: i.href,
      label: t(`item.${itemKey(i)}`),
      group: g.key === "business" ? name : t(`group.${g.key as NavGroupKey}`),
      // The group's own word still finds its screens where the business's name stands in for it.
      keywords: `${i.label} ${g.label} ${t(`group.${g.key as NavGroupKey}`)}`,
    })),
  );
  if (!framed) {
    return (
      <AccessProvider value={access}>
        <DeepLinkMark />
        {children}
      </AccessProvider>
    );
  }

  const place = placeFor(path);
  const business = placeGroups("business", groups)[0] ?? null;
  const sections = place ? sideSections(place, groups) : [];
  const near = nearItems(path, groups, counts).map((i) => ({
    href: i.href,
    label: t(`item.${itemKey(i)}`),
  }));
  const pending = counts && counts.pending > 0 ? String(counts.pending) : null;

  return (
    <ToastProvider>
      <NavRefreshProvider value={refresh}>
        <AccessProvider value={access}>
          <FrameReview path={path} stopped={stopped}>
            <LexHost
              path={path}
              business={counts?.business ?? null}
              facts={counts ? counts.facts : null}
            >
              <div className="app-frame sx">
                <header className="sx-top" ref={bar}>
                  <Link href="/home" className="sx-logo" aria-label="ScaleX">
                    <Logo onDark />
                  </Link>
                  <span className="sx-sep" aria-hidden="true" />
                  {/* The name opens the business's own page, as the places beside it open theirs. */}
                  <Link href={placeHome("business", groups)} className="sx-biz" title={name}>
                    <span className="sx-biz-name">{name}</span>
                  </Link>
                  <nav className="sx-places" aria-label={t("label")}>
                    {PLACES.filter((p) => p.top).map((p) => (
                      <Link
                        key={p.key}
                        href={placeHome(p.key, groups)}
                        className="sx-place"
                        title={placeName(t, p.key)}
                        aria-current={place === p.key ? "page" : undefined}
                      >
                        <PlaceIcon place={p.key} />
                        <span>{placeName(t, p.key)}</span>
                        {p.key === "decisions" && pending && (
                          <span className="sx-count">{pending}</span>
                        )}
                      </Link>
                    ))}
                  </nav>
                  <span className="sx-gap" />
                  <button
                    type="button"
                    className="sx-search"
                    aria-haspopup="dialog"
                    aria-expanded={palette}
                    aria-label={t("search")}
                    title={t("search")}
                    onClick={() => setPalette(true)}
                  >
                    <Search size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span className="sx-search-word">{t("search")}</span>
                    <span className="sx-search-keys" aria-hidden="true">
                      <ModKey />
                      <Kbd>K</Kbd>
                    </span>
                  </button>
                  {/* The owner, 2026-11-20: a button in the top right corner between Hungarian and English. */}
                  <LanguageToggle className="sx-lang" />
                  <Notifications counts={counts} connect={reminders} />
                  {stripStop(path) && <EmergencyStop variant="masthead" />}
                </header>
                <RouteProgress path={path} />
                <div className="sx-body">
                  <Rail
                    title={name}
                    group={business}
                    path={path}
                    counts={counts}
                    words={words}
                    access={access}
                  />
                  <div className="sx-page">
                    {place && sections.length > 0 && (
                      <SideColumn
                        title={placeName(t, place)}
                        sections={sections}
                        path={path}
                        counts={counts}
                        words={words}
                      />
                    )}
                    <div className="app-main">
                      <DeepLinkMark />
                      <BusinessNameProvider value={counts?.business ?? null}>
                        <ConnectRemindersProvider value={reminders}>
                          <RelatedProvider value={near}>
                            <NavCountsProvider value={counts}>
                              <PageAgain>{children}</PageAgain>
                            </NavCountsProvider>
                          </RelatedProvider>
                        </ConnectRemindersProvider>
                      </BusinessNameProvider>
                    </div>
                  </div>
                </div>
                <nav className="sx-bar" aria-label={t("dock")}>
                  {PLACES.filter((p) => p.top).map((p) => (
                    <Link
                      key={p.key}
                      href={placeHome(p.key, groups)}
                      className="sx-bar-item"
                      aria-current={place === p.key ? "page" : undefined}
                    >
                      <PlaceIcon place={p.key} size={21} />
                      <span>{placeName(t, p.key)}</span>
                      {p.key === "decisions" && pending && (
                        <span className="sx-bar-count">{pending}</span>
                      )}
                    </Link>
                  ))}
                  <button
                    type="button"
                    className="sx-bar-item"
                    aria-haspopup="dialog"
                    aria-expanded={more}
                    aria-current={place === "business" ? "page" : undefined}
                    onClick={() => setMore(true)}
                  >
                    <MenuIcon size={21} strokeWidth={1.75} aria-hidden="true" />
                    <span>{t("more")}</span>
                  </button>
                </nav>
                <LexFab path={path} stopped={stopped} />
                {inlineComposer(path) === null && <NoteFab />}
              </div>
              <Sheet open={more} onClose={() => setMore(false)} title={name}>
                <div className="sx-sheet-list">
                  <BusinessLinks
                    as="sheet"
                    group={business}
                    path={path}
                    counts={counts}
                    words={words}
                    access={access}
                  />
                </div>
              </Sheet>
              <CommandPalette
                open={palette}
                onClose={() => setPalette(false)}
                path={path}
                screens={screens}
                access={access}
                onHelp={() => setHelp(true)}
              />
              <Shortcuts onPalette={() => setPalette((o) => !o)} help={help} onHelp={setHelp} />
            </LexHost>
          </FrameReview>
        </AccessProvider>
      </NavRefreshProvider>
    </ToastProvider>
  );
}
