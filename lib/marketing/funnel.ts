// The content funnel (TASKS-MARKETING M-8): the marketing plan's pieces in
// three stages, people see you, people trust you, people buy. It is a reading
// of the plan, never a second one: a piece's stage is the job the plan gave
// it, the offer, the channels and the ad are the plan's own.
//
// Counted, each from one source: views of the posts ScaleX published, visits
// to the business's site, and orders. A figure nobody counts is null with what
// would count it, never a zero and never somebody else's average. The step
// where most people stop is told only from this business's own counts, and
// only where chance is an unlikely reason for the difference. Pure.

import { PIECE_JOBS } from "../content/jobs";
import type { MarketingPlanBody, PieceJob } from "./types";

export const FUNNEL = {
  /** The days counted: the same four weeks as a plan. */
  days: 28,
  /** A source's newest day may be this old: some report a day or two late. */
  late_days: 3,
  /** An assumption: fewer people than this at the start of a step say nothing about it. */
  enough: 100,
  /** Two steps differ when chance alone would show it at most one time in ten (one-sided). */
  sure_z: 1.2816,
  /** Reviews this recent are counted: older ones say little about the business today. */
  review_days: 90,
} as const;

/** Why a stage has no count: what is missing, or what has to happen first. */
export type Uncounted = "no_posts" | "connect" | "soon" | "not_read" | "no_site";

export interface StageCount {
  count: number;
  /** The accounts it was counted by, as the owner knows them. */
  sources: readonly string[];
}

/** Views, and of how many of the posts: a post nobody read is unknown, not one with no views. */
export interface ViewCount extends StageCount {
  seen?: { read: number; posts: number };
}

/** One of the plan's pieces as the calendar holds it. */
export interface FunnelPiece {
  job: PieceJob;
  /** ISO day it is planned for. */
  date: string;
  out: boolean;
  /** An email goes out from the Customers screen, so the calendar can't say one is late. */
  email: boolean;
}

export interface FunnelInputs {
  body: MarketingPlanBody;
  running: boolean;
  today: string;
  window: { from: string; to: string };
  pieces: readonly FunnelPiece[];
  views: ViewCount | Uncounted;
  /** Visits to the site, and how many of them came from social media where that is known. */
  visits: (StageCount & { from_posts: number | null }) | Uncounted;
  /** `online`: every one of them was placed on the site, so they can be held against its visits. */
  sales: (StageCount & { kind: "orders" | "bookings"; online: boolean }) | Uncounted;
  /** The site's own address, without the https. */
  website: string | null;
  /** The owner named something they can show as proof. */
  proof: boolean;
  /** Real reviews on record from the last FUNNEL.review_days. */
  reviews: number;
  /** Customers who agreed to marketing emails and can be written to. */
  agreed: number;
}

/** done, still to do, held back until something else is there, or the owner's own habit nobody can count. */
export type MeanState = "done" | "todo" | "held" | "habit";
export interface FunnelMean {
  /** Its words: marketingPlan.funnel.mean.<say>. */
  say: string;
  state: MeanState;
  values?: Readonly<Record<string, string | number>>;
  href?: string;
}

export interface FunnelStage {
  key: PieceJob;
  planned: number;
  out: number;
  /** The day of the next piece still to go out. */
  next: string | null;
  count: number | null;
  why: Uncounted | null;
  /** Set when only some of the posts were read: the count is of those alone. */
  seen: { read: number; posts: number } | null;
  means: readonly FunnelMean[];
}

/** Of `of` people at the start of a step, `through` went on. */
export interface FunnelStep {
  through: number;
  of: number;
}
export type StepKey = "look" | "buy";

export interface FunnelView {
  window: { from: string; to: string };
  stages: readonly FunnelStage[];
  /** Visits that came from social media, inside the visits. */
  from_posts: number | null;
  sales_kind: "orders" | "bookings";
  look: FunnelStep | null;
  buy: FunnelStep | null;
  /** Where most people stop; "even" when the two steps can't be told apart. */
  stop: StepKey | "even" | null;
  /** The one sentence: marketingPlan.funnel.title.<title>. */
  title: "empty" | "start" | "counted" | StepKey | "even";
  next: { say: string; href: string } | null;
  sources: readonly string[];
}

const HREF = {
  content: "/content",
  site: "/site",
  reviews: "/reviews",
  customers: "/customers",
  proof: "/intake?ask=12.2b",
  address: "/intake?ask=2.1.2.1",
  offer: "/intake?ask=3.2",
  profile: "/connections?guide=page",
  // Meta's permission and the posting service's read how a post did; the page opens the one in use.
  views: "/connections?focus=cn-write-title-social",
  visits: "/connections?tab=read&focus=cn-src-ga4",
  sales: "/connections?tab=read",
} as const;

/** Pure: a step both ends of which were counted; null when more went through than started. */
export function stepOf(through: number | null, of: number | null): FunnelStep | null {
  return through === null || of === null || of <= 0 || through > of ? null : { through, of };
}

/** Pure: the step where the smaller share goes on, "even" when chance could explain it, null when too few. */
export function whereMostStop(look: FunnelStep | null, buy: FunnelStep | null): FunnelView["stop"] {
  if (!look || !buy || look.of < FUNNEL.enough || buy.of < FUNNEL.enough) return null;
  const share = (s: FunnelStep) => s.through / s.of;
  // The spread is taken on both steps together, so a step nobody passed has one too.
  const both = (look.through + buy.through) / (look.of + buy.of);
  const spread = Math.sqrt(both * (1 - both) * (1 / look.of + 1 / buy.of));
  if (Math.abs(share(look) - share(buy)) <= FUNNEL.sure_z * spread) return "even";
  return share(look) < share(buy) ? "look" : "buy";
}

/**
 * Pure: a share as "3 in 100", or in 1,000 where a hundred is too coarse; n is
 * 0 for under one. The step shown beside it is said out of the same number.
 */
export function inHow(s: FunnelStep, beside: FunnelStep | null = null): { n: number; per: number } {
  const share = s.through / s.of;
  const coarse = [s, beside].some((x) => x && x.through > 0 && x.through / x.of < 0.01);
  const per = coarse ? 1000 : 100;
  return { n: Math.round(share * per), per };
}

function meansOf(f: FunnelInputs): Record<PieceJob, FunnelMean[]> {
  const { body } = f;
  const { main = null, second = null } = body.channels?.value ?? {};
  const pace = (main?.per_week ?? 0) + (second?.per_week ?? 0);
  const late = f.pieces.filter((p) => !p.out && !p.email && p.date < f.today).length;
  const made = f.running && f.pieces.length > 0;
  const offer = body.offer?.value.name;
  const ad = body.funnel?.ad ?? (body.money?.value.test_budget ? "planned" : "none");
  return {
    get_noticed: [
      ...(pace > 0
        ? [
            made && late > 0
              ? { say: "late", state: "todo" as const, values: { count: late }, href: HREF.content }
              : {
                  say: "pace",
                  state: made ? ("done" as const) : ("todo" as const),
                  values: { count: pace },
                  ...(made ? {} : { href: HREF.content }),
                },
          ]
        : []),
    ],
    build_trust: [
      f.proof
        ? { say: "proof", state: "done" }
        : { say: "proofNone", state: "todo", href: HREF.proof },
      f.reviews > 0
        ? { say: "reviews", state: "done", values: { count: f.reviews }, href: HREF.reviews }
        : { say: "reviewsNone", state: "todo", href: HREF.reviews },
      { say: "profile", state: "habit", href: HREF.profile },
      { say: "comments", state: "habit" },
    ],
    ask_for_the_sale: [
      offer === undefined
        ? { say: "offerNone", state: "todo", href: HREF.offer }
        : { say: "offer", state: "done", values: { offer } },
      f.website === null
        ? { say: "linkNone", state: "todo", href: HREF.address }
        : { say: "link", state: "done", values: { site: f.website } },
      f.agreed > 0
        ? { say: "email", state: "done", values: { count: f.agreed }, href: HREF.customers }
        : { say: "emailNone", state: "todo", href: HREF.customers },
      ad === "held"
        ? { say: "adHeld", state: "held" }
        : ad === "planned"
          ? { say: "ad", state: "todo", href: HREF.content }
          : { say: "adNone", state: "held" },
    ],
  };
}

/** Pure: the one next thing, the plan's own pieces first, then the weakest step, then what isn't counted. */
function nextOf(f: FunnelInputs, stop: FunnelView["stop"], out: number): FunnelView["next"] {
  if (f.running && f.pieces.length === 0) return { say: "calendar", href: HREF.content };
  if (f.running && out === 0) return { say: "first", href: HREF.content };
  if (stop === "look" || stop === "even") {
    return f.website === null
      ? { say: "address", href: HREF.address }
      : { say: "link", href: HREF.content };
  }
  if (stop === "buy") return { say: "site", href: HREF.site };
  if (f.visits === "no_site") return { say: "address", href: HREF.address };
  if (f.views === "connect") return { say: "views", href: HREF.views };
  if (f.visits === "connect") return { say: "visits", href: HREF.visits };
  if (f.sales === "connect") return { say: "sales", href: HREF.sales };
  return f.running ? { say: "post", href: HREF.content } : null;
}

/** Pure: the plan as a funnel. The same inputs always give the same picture. */
export function funnelOf(f: FunnelInputs): FunnelView {
  const read = <T extends StageCount>(c: T | Uncounted): T | null =>
    typeof c === "string" ? null : c;
  const [views, visits, sales] = [read(f.views), read(f.visits), read(f.sales)];
  const seen = views?.seen && views.seen.read < views.seen.posts ? views.seen : null;
  // Views of some of the posts would make the share of people who go on look bigger than it is.
  const look = seen ? null : stepOf(visits?.from_posts ?? null, views?.count ?? null);
  const buy = sales?.online ? stepOf(sales.count, visits?.count ?? null) : null;
  const stop = whereMostStop(look, buy);
  const counted = [
    { got: views, from: f.views },
    { got: visits, from: f.visits },
    { got: sales, from: f.sales },
  ];
  const means = meansOf(f);
  const stages = PIECE_JOBS.map((key, i): FunnelStage => {
    const mine = f.pieces.filter((p) => p.job === key);
    const { got, from } = counted[i]!;
    return {
      key,
      // A calendar drawn up in two halves holds fewer pieces than the plan: the plan's number stands.
      planned: Math.max(f.body.jobs[key], mine.length),
      out: mine.filter((p) => p.out).length,
      next:
        mine
          .filter((p) => !p.out && p.date >= f.today)
          .map((p) => p.date)
          .sort()[0] ?? null,
      count: got?.count ?? null,
      why: typeof from === "string" ? from : null,
      seen: i === 0 ? seen : null,
      means: means[key],
    };
  });
  const out = stages.reduce((n, s) => n + s.out, 0);
  const anything = counted.some((c) => c.got !== null);
  return {
    window: f.window,
    stages,
    from_posts: visits?.from_posts ?? null,
    sales_kind: sales?.kind ?? "orders",
    look,
    buy,
    stop,
    title:
      stop ??
      (f.body.funnel?.account === "empty" && out === 0 ? "empty" : anything ? "counted" : "start"),
    next: nextOf(f, stop, out),
    sources: [...new Set(counted.flatMap((c) => c.got?.sources ?? []))],
  };
}
