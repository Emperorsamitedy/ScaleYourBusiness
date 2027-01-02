// Reads what the funnel is drawn from (./funnel): the plan's pieces on the
// calendar, the views of the posts ScaleX published, one analytics
// connection's visits, and one connection's sales. Read-only, no model.

import { and, eq, gte, inArray, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  connections,
  contactSuppressions,
  contacts,
  contentItems,
  metricObservations,
  reviews,
} from "../../db/schema";
import { sourceLabel } from "../charts/load";
import { isPieceJob } from "../content/jobs";
import { siteLink } from "../content/links";
import { PROOF_KEY } from "../content/marketing-answers";
import { ownWordsIn } from "../core/enum-value";
import { isOwnersAnswer } from "../core/source-ref";
import { emailHashCandidates } from "../crm/contacts";
import { repr } from "../profile/factsheet";
import { readCurrentField } from "../profile/field-store";
import { SIM } from "../simulate/model";
import { POST_READER, loadPostSnapshots } from "../trust/post-readback";
import { shiftDay } from "../trust/series";
import type { FunnelInputs, FunnelPiece, FunnelView, Uncounted, ViewCount } from "./funnel";
import { FUNNEL, funnelOf } from "./funnel";
import { showsProof } from "./plan-words";
import type { MarketingPlanBody } from "./types";

/** Shops whose every order is placed on the business's site, so they can be held against its visits. */
const SITE_SHOPS = new Set(["shopify", "woocommerce"]);
const PLATFORM_NAME: Readonly<Record<string, string>> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};

/** One connection's own days of one figure. */
interface Series {
  connection_id: string;
  provider: string;
  metric: string;
  values: Map<string, number>;
  /** The part of each day's visits that came from unpaid social media. */
  social: Map<string, number>;
}

/** Pure: a source's last day when it is fresh enough to be counted to, else null. */
export function lastDay(values: ReadonlyMap<string, number>, yesterday: string): string | null {
  const last = [...values.keys()]
    .filter((d) => d <= yesterday)
    .sort()
    .at(-1);
  return last !== undefined && last >= shiftDay(yesterday, -FUNNEL.late_days) ? last : null;
}

/** Pure: the total over the window, or null when a day in it was never read (a gap is not a zero). */
export function totalOver(
  values: ReadonlyMap<string, number>,
  window: { from: string; to: string },
): number | null {
  let total = 0;
  for (let d = window.from; d <= window.to; d = shiftDay(d, 1)) {
    const v = values.get(d);
    if (v === undefined) return null;
    total += v;
  }
  return Math.round(total);
}

async function loadSeries(accountId: string, from: string, to: string): Promise<Series[]> {
  const rows = await db
    .select({
      connection_id: connections.id,
      provider: connections.provider,
      metric: metricObservations.metric_key,
      day: metricObservations.period_date,
      value: metricObservations.value_num,
      dimensions: metricObservations.dimensions,
    })
    .from(metricObservations)
    .innerJoin(connections, eq(connections.id, metricObservations.connection_id))
    .where(
      and(
        eq(connections.account_id, accountId),
        inArray(connections.purpose, ["measure", "import"]),
        inArray(metricObservations.metric_key, [
          "sessions.daily",
          "orders.daily",
          "appointments_completed.daily",
        ]),
        gte(metricObservations.period_date, from),
        lte(metricObservations.period_date, to),
      ),
    );
  const out = new Map<string, Series>();
  for (const r of rows) {
    const key = `${r.connection_id}|${r.metric}`;
    const s = out.get(key) ?? {
      connection_id: r.connection_id,
      provider: r.provider,
      metric: r.metric,
      values: new Map<string, number>(),
      social: new Map<string, number>(),
    };
    out.set(key, s);
    // Answered without a figure: the day stays a gap.
    if (r.value === null) continue;
    const v = Number(r.value);
    if (r.dimensions?.channel_ref === SIM.social_channel_ref) s.social.set(r.day, v);
    // Business-wide rows only: one sliced by product or channel would count twice.
    if (!Object.keys(r.dimensions ?? {}).every((k) => k === "currency")) continue;
    s.values.set(r.day, (s.values.get(r.day) ?? 0) + v);
  }
  return [...out.values()].filter((s) => s.values.size > 0);
}

/** Pure: the one source a stage is counted by: a shop on the site first, then the one with most days. */
export function oneSource(all: readonly Series[], metric: string): Series | null {
  const rank = (s: Series) => (SITE_SHOPS.has(s.provider) ? 1_000 : 0) + s.values.size;
  return (
    all
      .filter((s) => s.metric === metric)
      .sort((a, b) => rank(b) - rank(a) || a.connection_id.localeCompare(b.connection_id))[0] ??
    null
  );
}

async function loadPieces(profileId: string, body: MarketingPlanBody): Promise<FunnelPiece[]> {
  const rows = await db
    .select({
      id: contentItems.id,
      kind: contentItems.kind,
      status: contentItems.status,
      date: contentItems.scheduled_for,
      job: sql<string | null>`${contentItems.provenance}->'item'->>'job'`,
    })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.profile_id, profileId),
        // Taken down again: neither out nor still to go.
        ne(contentItems.status, "withdrawn"),
        gte(contentItems.scheduled_for, body.from),
        lte(contentItems.scheduled_for, body.to),
        sql`${contentItems.provenance}->'item'->>'job' IS NOT NULL`,
        sql`${contentItems.provenance}->>'made_from' IS NULL`,
      ),
    );
  if (rows.length === 0) return [];
  // A video slot is out when the video made from it is.
  const made = await db
    .select({ from: sql<string>`${contentItems.provenance}->>'made_from'` })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.profile_id, profileId),
        eq(contentItems.status, "published"),
        sql`${contentItems.provenance}->>'made_from' IS NOT NULL`,
      ),
    );
  const outBy = new Set(made.map((m) => m.from));
  return rows.flatMap((r) =>
    isPieceJob(r.job) && r.date !== null
      ? [
          {
            job: r.job,
            date: r.date,
            out: r.status === "published" || outBy.has(r.id),
            email: r.kind === "email",
          },
        ]
      : [],
  );
}

/** Views of the posts that went out in the window, each at its newest reading. */
async function loadViews(
  accountId: string,
  profileId: string,
  window: { from: string; to: string },
): Promise<ViewCount | Uncounted> {
  const posts = await db
    .select({ platform: contentItems.platform, id: contentItems.platform_post_id })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.profile_id, profileId),
        eq(contentItems.status, "published"),
        isNotNull(contentItems.published_at),
        gte(contentItems.published_at, `${window.from}T00:00:00Z`),
        lte(contentItems.published_at, `${window.to}T23:59:59.999Z`),
      ),
    );
  if (posts.length === 0) {
    const [publishing] = await db
      .select({ id: connections.id })
      .from(connections)
      .where(
        and(
          eq(connections.account_id, accountId),
          eq(connections.purpose, "execute"),
          eq(connections.status, "connected"),
          inArray(connections.provider, [
            "meta_publish",
            "instagram_publish",
            "tiktok_publish",
            "instagram_service",
            "facebook_service",
            "tiktok_service",
          ]),
        ),
      )
      .limit(1);
    return publishing ? "no_posts" : "connect";
  }
  let views = 0;
  let read = 0;
  const sources: string[] = [];
  for (const platform of ["instagram", "facebook", "tiktok"] as const) {
    const ids = posts.flatMap((p) => (p.platform === platform && p.id ? [p.id] : []));
    const snapshots = await loadPostSnapshots(accountId, platform, ids);
    for (const days of snapshots.values()) {
      // Each reading is the post's total so far, so the newest one is the count.
      const newest = [...days]
        .filter(([, f]) => f.views !== null)
        .sort(([a], [b]) => a.localeCompare(b))
        .at(-1);
      if (!newest) continue;
      views += newest[1].views!;
      read += 1;
      if (!sources.includes(PLATFORM_NAME[platform]!)) sources.push(PLATFORM_NAME[platform]!);
    }
  }
  if (read > 0) return { count: views, sources, seen: { read, posts: posts.length } };
  // "Soon" only where something reads the views: Instagram's own sign-in gives likes and comments, never views.
  const readers = await db
    .select({ provider: connections.provider })
    .from(connections)
    .where(
      and(
        eq(connections.account_id, accountId),
        eq(connections.purpose, "execute"),
        eq(connections.status, "connected"),
        inArray(connections.provider, Object.values(POST_READER).flat()),
      ),
    );
  return posts.some((p) =>
    readers.some(
      (c) =>
        c.provider !== "instagram_publish" &&
        p.platform !== null &&
        (POST_READER[p.platform] ?? []).includes(c.provider),
    ),
  )
    ? "soon"
    : "not_read";
}

/** Customers who agreed to marketing emails, have an address and never asked to stop. */
async function agreedCount(accountId: string): Promise<number> {
  const [people, stopped] = await Promise.all([
    db
      .select({ email: contacts.email })
      .from(contacts)
      .where(
        and(
          eq(contacts.account_id, accountId),
          eq(contacts.consent_status, "explicit_consent"),
          isNotNull(contacts.email),
        ),
      ),
    db
      .select({ hash: contactSuppressions.email_hash })
      .from(contactSuppressions)
      .where(eq(contactSuppressions.account_id, accountId)),
  ]);
  if (stopped.length === 0) return people.length;
  const no = new Set(stopped.map((s) => s.hash));
  return people.filter((p) => !emailHashCandidates(p.email!).some((h) => no.has(h))).length;
}

export async function loadFunnel(args: {
  accountId: string;
  profileId: string;
  body: MarketingPlanBody;
  running: boolean;
  now?: Date;
}): Promise<FunnelView> {
  const { accountId, profileId, body, running } = args;
  const now = args.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const yesterday = shiftDay(today, -1);
  const series = await loadSeries(
    accountId,
    shiftDay(yesterday, -(FUNNEL.days + FUNNEL.late_days)),
    yesterday,
  );
  const visitsFrom = oneSource(series, "sessions.daily");
  const orders = oneSource(series, "orders.daily");
  const salesFrom = orders ?? oneSource(series, "appointments_completed.daily");
  // Everything is counted to the same day: the newest one that every fresh source has.
  const ends = [visitsFrom, salesFrom].flatMap((s) => (s ? [lastDay(s.values, yesterday)] : []));
  const to = ends.filter((d): d is string => d !== null).sort()[0] ?? yesterday;
  const window = { from: shiftDay(to, -(FUNNEL.days - 1)), to };

  const [pieces, views, agreed, website, proof, recent] = await Promise.all([
    loadPieces(profileId, body),
    loadViews(accountId, profileId, window),
    agreedCount(accountId),
    readCurrentField<unknown>(profileId, "presence.website_url"),
    readCurrentField<unknown>(profileId, PROOF_KEY),
    db
      .select({ id: reviews.id })
      .from(reviews)
      .where(
        and(
          eq(reviews.profile_id, profileId),
          gte(reviews.reviewed_at, shiftDay(today, -FUNNEL.review_days)),
          or(isNotNull(reviews.stars), isNotNull(reviews.text)),
        ),
      ),
  ]);
  const site = isOwnersAnswer(website) ? siteLink(website.value) : null;

  let visits: FunnelInputs["visits"];
  if (visitsFrom) {
    const count = totalOver(visitsFrom.values, window);
    // Analytics leaves out a channel nobody came by, so a day without one is none, not a gap.
    const social = [...visitsFrom.social]
      .filter(([d]) => d >= window.from && d <= window.to)
      .reduce((n, [, v]) => n + v, 0);
    visits =
      count === null
        ? "soon"
        : { count, from_posts: Math.round(social), sources: [sourceLabel(visitsFrom.provider)] };
  } else visits = site === null ? "no_site" : "connect";

  let sales: FunnelInputs["sales"] = "connect";
  if (salesFrom) {
    const count = totalOver(salesFrom.values, window);
    sales =
      count === null
        ? "soon"
        : {
            count,
            kind: orders ? "orders" : "bookings",
            online: orders !== null && SITE_SHOPS.has(salesFrom.provider),
            sources: [sourceLabel(salesFrom.provider)],
          };
  }

  return funnelOf({
    body,
    running,
    today,
    window,
    pieces,
    views,
    visits,
    sales,
    website: site === null ? null : new URL(site).hostname.replace(/^www\./, ""),
    proof: isOwnersAnswer(proof) && showsProof(ownWordsIn(proof.value) ?? repr(proof.value)),
    reviews: recent.length,
    agreed,
  });
}
