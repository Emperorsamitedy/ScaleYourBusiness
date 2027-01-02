// Reading the accounts ScaleX posts to — TASKS-TEDI 189.
//
// Once right after the sign-in, then once a day, and when somebody presses for
// it: what the business really gave, its followers and figures day by day, who
// follows in groups, and every post, the ones made by hand too. Reads only,
// through the posting service's fixed list, and every run has a hard number of
// calls: what didn't fit is read by the next one.
//
// A post ScaleX made is never filed as the business's own, whichever of its two
// ids the service gives for it: its figures stay with the run that has always
// read them (lib/content/posting-service-readback). A figure the platform
// didn't give is never written as 0 (rule 5).

import { and, eq, gte, inArray, isNull, lt, lte, notInArray, or, sql } from "drizzle-orm";
import type { DbTx } from "../../db";
import { db } from "../../db";
import {
  businessProfiles,
  connections,
  contentItems,
  executions,
  ownPosts,
  socialAccounts,
} from "../../db/schema";
import type { Observation } from "../connectors/provider";
import { upsertObservations } from "../connectors/service";
import { logSafeError } from "../core/log-safe";
import { serviceObservations } from "../content/posting-service-readback";
import { postingServiceEnv } from "../env";
import type { ExecutionConnectionRow } from "../execution/connections";
import { pauseExecutionConnection } from "../execution/pause";
import { SERVICE_PROVIDER } from "../execution/posting-service-route";
import { serviceSignInEnded } from "../execution/providers/posting-service";
import type {
  PostingServiceClient,
  ServiceAccountPost,
  ServiceFollowerGroup,
  ServicePlatform,
} from "../posting-service/client";
import { PostingServiceError, postingServiceClient } from "../posting-service/client";
import { tellTeam } from "../posting-service/team";
import type { SocialAccountRow } from "./accounts";
import { ensureSocialAccount, socialAccountOf } from "./accounts";
import type { Areas } from "./areas";
import { areasSaid, areasWithin, storedAreas } from "./areas";
import { callsAMinute, pacer, serviceAccounts, sharedPacer } from "./pace";

const DAY_MS = 86_400_000;

export const SOCIAL_READ = {
  /** Calls one run may make: the first reading, and every other. */
  first_calls: 30,
  daily_calls: 12,
  /** How far back posts are read, and the days every run reads again. */
  history_days: 365,
  recent_days: 28,
  max_pages: 10,
  /** Account figures: everything the platforms keep, then the last days, which settle late. */
  first_figure_days: 89,
  daily_figure_days: 7,
  /** Instagram through a Facebook sign-in gives a month at a time. */
  instagram_window_days: 30,
  sync_polls: 5,
  sync_poll_ms: 12_000,
  claim_ms: 10 * 60_000,
  /** Pressed for again sooner than this after the last reading ended: nothing is asked. */
  asked_apart_ms: 3 * 60_000,
  words_max: 2200,
} as const;

/** Groups of followers kept per kind, and how long a group's name may be. */
const GROUPS_MAX = 50;
const BUCKET_MAX = 80;

export type ReadStop =
  /** This run's calls are used up: the next one goes on. */
  | "budget"
  | "sign_in_ended"
  | "service_busy"
  | "team"
  /** Another run is reading this account now. */
  | "reading"
  /** Pressed for again right after the last reading: that one's answer stands. */
  | "too_soon"
  /** Nothing is connected there, or its ids can't be read. */
  | "not_connected";

export interface AccountReadReport {
  /** The account's posts were really read: what last_read_at, and "read" on the screen, stand for. */
  read: boolean;
  areas: Areas | null;
  posts_seen: number;
  own_posts_new: number;
  observations: number;
  calls: number;
  stopped: ReadStop | null;
  history: "waiting" | "reading" | "done";
}

/* ── pure ──────────────────────────────────────────────────────────── */

export interface OurPosts {
  platform_ids: ReadonlySet<string>;
  service_ids: ReadonlySet<string>;
  /**
   * Those that went out through the business's own sign-in, where that one
   * doesn't read them any more: their figures come with the account's list
   * (TASKS-TEDI 191). By the platform's id.
   */
  handed_over?: ReadonlySet<string>;
  /** An Instagram post's short code to the id it went out under there (instagramCode). */
  codes?: ReadonlyMap<string, string>;
}

/** Pure: the code in an Instagram post's address: the same post, whoever gave its number. */
export const instagramCode = (url: string | null): string | null =>
  /^https:\/\/(?:www\.)?instagram\.com\/(?:[^/]+\/)?(?:p|reel|tv)\/([\w-]+)/.exec(url ?? "")?.[1] ??
  null;

/** Takes out every post ScaleX made, by the platform's id, the service's, or its address. */
export function splitPosts<
  T extends { platform_post_id: string | null; post_id: string | null; url?: string | null },
>(rows: readonly T[], ours: OurPosts): { own: T[]; scalex: T[] } {
  const own: T[] = [];
  const scalex: T[] = [];
  for (const listed of rows) {
    // Under the id it went out with, which everything kept of it goes by.
    const id = ours.codes?.get(instagramCode(listed.url ?? null) ?? "");
    const row = id === undefined ? listed : { ...listed, platform_post_id: id };
    const made =
      (row.platform_post_id !== null && ours.platform_ids.has(row.platform_post_id)) ||
      (row.post_id !== null && ours.service_ids.has(row.post_id));
    (made ? scalex : own).push(row);
  }
  return { own, scalex };
}

/** The account's own figures a platform gives by day, and the key each is kept under. */
export const ACCOUNT_METRICS: Readonly<
  Record<ServicePlatform, readonly { name: string; key: AccountMetricKey }[]>
> = {
  instagram: [{ name: "reach", key: "account.reach.daily" }],
  facebook: [
    { name: "page_media_view", key: "account.views.daily" },
    { name: "page_total_media_view_unique", key: "account.reach.daily" },
  ],
  tiktok: [
    { name: "video_views", key: "account.views.daily" },
    { name: "profile_views", key: "account.profile_views.daily" },
  ],
};
type AccountMetricKey =
  "account.reach.daily" | "account.views.daily" | "account.profile_views.daily";

/** Who follows, by what each platform says. */
const BREAKDOWNS: Readonly<Record<ServicePlatform, readonly string[]>> = {
  instagram: ["age", "gender", "country", "city"],
  tiktok: ["age", "gender", "country", "city"],
  facebook: ["country", "city"],
};

/**
 * Each group's share of the followers, in percent. A count is divided by the
 * followers, or by what the groups add up to when those aren't known. A figure
 * whose unit the service doesn't say is left out, never guessed.
 */
export function followerShares(
  groups: readonly ServiceFollowerGroup[],
  followers: number | null,
): { breakdown: string; bucket: string; percent: number }[] {
  const sums = new Map<string, number>();
  for (const g of groups) sums.set(g.breakdown, (sums.get(g.breakdown) ?? 0) + g.value);
  const kept = new Map<string, number>();
  return [...groups]
    .sort((a, b) => b.value - a.value)
    .flatMap((g) => {
      const whole = followers !== null && followers > 0 ? followers : (sums.get(g.breakdown) ?? 0);
      const percent =
        g.unit === "percent"
          ? g.value
          : g.unit === "share"
            ? g.value * 100
            : g.unit === "count" && whole > 0
              ? (g.value / whole) * 100
              : null;
      const n = kept.get(g.breakdown) ?? 0;
      if (percent === null || percent < 0 || percent > 100 || n >= GROUPS_MAX) return [];
      kept.set(g.breakdown, n + 1);
      return [
        {
          breakdown: g.breakdown,
          bucket: g.bucket.slice(0, BUCKET_MAX),
          percent: Math.round(percent * 100) / 100,
        },
      ];
    });
}

const dayOf = (d: Date): string => d.toISOString().slice(0, 10);
const daysBefore = (now: Date, days: number): string =>
  dayOf(new Date(now.getTime() - days * DAY_MS));

/** Days split into windows no longer than `size`, newest first. Both ends inclusive. */
export function windowsOf(now: Date, days: number, size: number): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (let end = 0; end < days; end += size) {
    out.push({
      from: daysBefore(now, Math.min(days, end + size) - 1),
      to: daysBefore(now, end),
    });
  }
  return out;
}

/* ── one run ───────────────────────────────────────────────────────── */

class BudgetSpent extends Error {
  constructor() {
    super("this run's calls are used up");
    this.name = "BudgetSpent";
  }
}

/** The client, counted: no call past the budget, and each one paced. */
function counted(
  client: PostingServiceClient,
  budget: number,
  before: () => Promise<void>,
): { client: PostingServiceClient; used: () => number } {
  let used = 0;
  const spend = async (): Promise<void> => {
    if (used >= budget) throw new BudgetSpent();
    used += 1;
    await before();
  };
  return {
    used: () => used,
    client: new Proxy(client, {
      get(target, name) {
        const value: unknown = Reflect.get(target, name);
        if (typeof value !== "function") return value;
        return async (...args: unknown[]): Promise<unknown> => {
          await spend();
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    }),
  };
}

/** A failure that ends the run, or null when only this step is lost. */
function stopFor(error: unknown): ReadStop | null {
  if (error instanceof BudgetSpent) return "budget";
  if (!(error instanceof PostingServiceError)) return null;
  switch (error.kind) {
    case "reconnect":
      return "sign_in_ended";
    case "team":
      return "team";
    case "rate_limited":
    case "unavailable":
    case "no_answer":
      return "service_busy";
    default:
      return null;
  }
}

/** Take the account for this run. Null while another run has it, or within `apart_ms` of the last one. */
async function claim(id: string, now: Date, apart_ms: number): Promise<SocialAccountRow | null> {
  const [row] = await db
    .update(socialAccounts)
    .set({ read_claimed_until: new Date(now.getTime() + SOCIAL_READ.claim_ms).toISOString() })
    .where(
      and(
        eq(socialAccounts.id, id),
        or(
          isNull(socialAccounts.read_claimed_until),
          lte(socialAccounts.read_claimed_until, new Date(now.getTime() - apart_ms).toISOString()),
        ),
      ),
    )
    .returning();
  return row ?? null;
}

type HeldConsent = Pick<ExecutionConnectionRow, "id" | "encrypted_secret">;

/** Whether the connection is still on the sign-in this run started with. Held until the transaction ends. */
async function sameSignIn(tx: DbTx, held: HeldConsent): Promise<boolean> {
  const [row] = await tx
    .select({ secret: connections.encrypted_secret })
    .from(connections)
    .where(eq(connections.id, held.id))
    .for("update");
  return row !== undefined && row.secret === held.encrypted_secret;
}

/**
 * Keep what the platform allows, unless somebody signed in again since: that
 * sign-in's own answer stands. It counts as read only where the service named it.
 */
async function keepAreas(
  id: string,
  held: HeldConsent,
  areas: Areas,
  said: boolean,
  now: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (!(await sameSignIn(tx, held))) return;
    await tx
      .update(socialAccounts)
      .set({ areas, ...(said ? { areas_read_at: now.toISOString() } : {}) })
      .where(and(eq(socialAccounts.id, id), eq(socialAccounts.connection_id, held.id)));
  });
}

/**
 * The end of a run: what it came to, and the account is free again. False,
 * with nothing changed, when somebody signed in again meanwhile and `held` is
 * given: the reading asked for by that sign-in found the account taken, so
 * this run has one more thing to do.
 */
async function release(
  id: string,
  held: HeldConsent | null,
  set: Partial<typeof socialAccounts.$inferInsert>,
  ended: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (held !== null && !(await sameSignIn(tx, held))) return false;
    await tx
      .update(socialAccounts)
      .set({ ...set, read_claimed_until: ended.toISOString() })
      .where(eq(socialAccounts.id, id));
    return true;
  });
}

/** Every post of ScaleX's on this platform, whatever became of it. */
async function ourPosts(accountId: string, platform: ServicePlatform): Promise<OurPosts> {
  const rows = await db
    .select({
      platform_id: contentItems.platform_post_id,
      url: contentItems.platform_url,
      service_id: sql<string | null>`${contentItems.publish_attempt}->>'service_post_id'`,
      status: contentItems.status,
      sent_by: executions.provider,
    })
    .from(contentItems)
    .leftJoin(executions, eq(executions.id, contentItems.publish_execution_id))
    .innerJoin(businessProfiles, eq(businessProfiles.id, contentItems.profile_id))
    .where(
      and(
        eq(businessProfiles.account_id, accountId),
        or(
          eq(contentItems.platform, platform),
          // Sent, and the platform not written down yet.
          sql`${contentItems.publish_attempt}->>'service_post_id' IS NOT NULL`,
        ),
      ),
    );
  // The own sign-in that reads how its posts do: Meta's and TikTok's do, Instagram's own never did.
  const [reads] = await db
    .select({ id: connections.id })
    .from(connections)
    .where(
      and(
        eq(connections.account_id, accountId),
        eq(connections.purpose, "execute"),
        eq(connections.provider, platform === "tiktok" ? "tiktok_publish" : "meta_publish"),
        eq(connections.status, "connected"),
      ),
    );
  return {
    platform_ids: new Set(rows.flatMap((r) => r.platform_id ?? [])),
    service_ids: new Set(rows.flatMap((r) => r.service_id ?? [])),
    handed_over: new Set(
      rows.flatMap((r) =>
        r.status === "published" &&
        r.service_id === null &&
        (reads === undefined || r.sent_by === "instagram_publish")
          ? (r.platform_id ?? [])
          : [],
      ),
    ),
    codes: new Map(
      rows.flatMap((r) => {
        const code = instagramCode(r.url);
        return code === null || r.platform_id === null ? [] : [[code, r.platform_id] as const];
      }),
    ),
  };
}

/**
 * Keep the posts made by hand, and the figures of each. One that stands on the
 * account but is somebody else's isn't the business's own: it is left out, and
 * taken out if it was kept before the service said so.
 */
async function keepPosts(
  account: SocialAccountRow,
  connection: ExecutionConnectionRow,
  rows: readonly ServiceAccountPost[],
  ours: OurPosts,
): Promise<{ fresh: number; observations: number }> {
  const platform = account.platform as ServicePlatform;
  const { own, scalex } = splitPosts(rows, ours);
  const others = own.filter((p) => p.by_owner === false).flatMap((p) => p.platform_post_id ?? []);
  const posts = new Map(
    own.flatMap((p) => {
      if (p.by_owner === false) return [];
      const at = p.published_at === null ? NaN : Date.parse(p.published_at);
      return p.platform_post_id === null || Number.isNaN(at)
        ? []
        : [[p.platform_post_id, { post: p, at: new Date(at).toISOString() }] as const];
    }),
  );
  // Also one whose id ScaleX only learnt after it was listed here.
  const not_theirs = [...ours.platform_ids, ...others];
  if (not_theirs.length > 0) {
    await db
      .delete(ownPosts)
      .where(
        and(
          eq(ownPosts.profile_id, account.profile_id),
          eq(ownPosts.platform, platform),
          inArray(ownPosts.platform_post_id, not_theirs),
        ),
      );
  }
  const handed = scalex.flatMap((post) =>
    post.platform_post_id !== null && ours.handed_over?.has(post.platform_post_id)
      ? serviceObservations(platform, post.platform_post_id, post)
      : [],
  );
  if (posts.size === 0) {
    return {
      fresh: 0,
      observations: await upsertObservations(connection.id, connection.provider, handed),
    };
  }
  const known = new Set(
    (
      await db
        .select({ id: ownPosts.platform_post_id })
        .from(ownPosts)
        .where(
          and(
            eq(ownPosts.profile_id, account.profile_id),
            eq(ownPosts.platform, platform),
            inArray(ownPosts.platform_post_id, [...posts.keys()]),
          ),
        )
    ).map((r) => r.id),
  );
  await db
    .insert(ownPosts)
    .values(
      [...posts].map(([id, { post, at }]) => ({
        account_id: account.account_id,
        profile_id: account.profile_id,
        platform,
        account_key: account.account_key,
        platform_post_id: id,
        external_post_id: post.external_post_id,
        url: post.url,
        words: post.words?.slice(0, SOCIAL_READ.words_max) ?? null,
        media_kind: post.media_kind,
        video_seconds: post.video_seconds === null ? null : Math.round(post.video_seconds),
        is_ad: post.is_ad,
        published_at: at,
      })),
    )
    .onConflictDoUpdate({
      target: [ownPosts.profile_id, ownPosts.platform, ownPosts.platform_post_id],
      set: {
        account_key: sql`excluded.account_key`,
        external_post_id: sql`excluded.external_post_id`,
        url: sql`coalesce(excluded.url, ${ownPosts.url})`,
        words: sql`excluded.words`,
        media_kind: sql`coalesce(excluded.media_kind, ${ownPosts.media_kind})`,
        video_seconds: sql`coalesce(excluded.video_seconds, ${ownPosts.video_seconds})`,
        is_ad: sql`excluded.is_ad`,
        gone_at: null,
      },
    });
  const observations: Observation[] = [
    ...handed,
    ...[...posts].flatMap(([id, { post }]) =>
      // An ad's figures were paid for: kept apart, and compared with nothing.
      post.is_ad ? [] : serviceObservations(platform, id, post),
    ),
  ];
  return {
    fresh: [...posts.keys()].filter((id) => !known.has(id)).length,
    observations: await upsertObservations(connection.id, connection.provider, observations),
  };
}

export interface ReadArgs {
  connectionId: string;
  /** The most calls this run may make. Left out: what the first reading, or a daily one, gets. */
  budget?: number;
  /**
   * Somebody has just signed in or pressed for it: the platform itself is asked
   * what it allows. Pressed for, it waits its time after the last reading.
   */
  asked?: "signed_in" | "pressed";
  now?: Date;
  client?: PostingServiceClient;
  sleep?: (ms: number) => Promise<void>;
  /** Waited for before each call: the daily run shares the service's calls a minute. */
  before?: () => Promise<void>;
}

/** Read one connected account. A failure is in the report, never thrown for the platform's sake. */
export async function readSocialAccount(args: ReadArgs): Promise<AccountReadReport> {
  const now = args.now ?? new Date();
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const report: AccountReadReport = {
    read: false,
    areas: null,
    posts_seen: 0,
    own_posts_new: 0,
    observations: 0,
    calls: 0,
    stopped: null,
    history: "waiting",
  };
  const [connection] = await db
    .select()
    .from(connections)
    .where(
      and(
        eq(connections.id, args.connectionId),
        eq(connections.purpose, "execute"),
        eq(connections.status, "connected"),
      ),
    );
  const row = connection ? await ensureSocialAccount(connection, now) : null;
  if (!connection || row === null) return { ...report, stopped: "not_connected" };
  const apart = args.asked === "pressed" ? SOCIAL_READ.asked_apart_ms : 0;
  const account = await claim(row.id, now, apart);
  if (account === null) {
    const stored = (await socialAccountOf(connection.id)) ?? row;
    const at = (value: string | null): number => (value === null ? NaN : Date.parse(value));
    const ended = at(stored.read_claimed_until);
    const too_soon = apart > 0 && ended <= now.getTime();
    return {
      ...report,
      // The last one that ended is the one that read the posts, or it isn't.
      read: too_soon && at(stored.last_read_at) === ended,
      areas: storedAreas(stored.areas),
      history: stored.history_state as AccountReadReport["history"],
      stopped: too_soon ? "too_soon" : "reading",
    };
  }

  // Nothing of it was ever read: also when the first try got nowhere.
  const first = account.history_state === "waiting";
  const platform = account.platform as ServicePlatform;
  const service = args.client ?? postingServiceClient;
  const before_call = args.before ?? (async () => undefined);
  const { client, used } = counted(
    service,
    args.budget ?? (first ? SOCIAL_READ.first_calls : SOCIAL_READ.daily_calls),
    before_call,
  );
  const id = account.service_account_id;
  report.history = account.history_state as AccountReadReport["history"];
  const kept: Partial<typeof socialAccounts.$inferInsert> = {};
  /** Somebody signed in again while this run was reading. */
  let signed_in_again = false;
  let posts_read = false;

  /** One step on its own. Null when it didn't work; the run ends where nothing else would either. */
  const step = async <T>(name: string, work: () => Promise<T>): Promise<T | null> => {
    if (report.stopped !== null) return null;
    try {
      return await work();
    } catch (error) {
      // No such account there any more: signed out, as far as the business is concerned.
      const gone =
        name === "health" && error instanceof PostingServiceError && error.kind === "not_found";
      report.stopped = gone ? "sign_in_ended" : stopFor(error);
      if (report.stopped === "team" && error instanceof PostingServiceError) {
        await tellTeam(account.account_id, error, now);
      }
      if (report.stopped !== "budget") {
        console.error(
          JSON.stringify({
            event: "social_read_step_failed",
            step: name,
            account_id: account.account_id,
            connection_id: connection.id,
            ...logSafeError(error),
          }),
        );
      }
      return null;
    }
  };
  /** What the new sign-in gave, asked once: its own reading found the account taken. */
  const lookAgain = async (): Promise<void> => {
    const [now_held] = await db
      .select({ connection: connections, areas: socialAccounts.areas })
      .from(socialAccounts)
      .innerJoin(connections, eq(connections.id, socialAccounts.connection_id))
      .where(and(eq(socialAccounts.id, account.id), eq(connections.status, "connected")));
    if (!now_held) return;
    // The one call beyond the run's number.
    const once = counted(service, 1, before_call);
    try {
      const health = await once.client.accountHealth({ account_id: id, ask_platform: true });
      const areas = areasWithin(
        health.areas,
        storedAreas(now_held.areas),
        now_held.connection.granted_scopes,
      );
      await keepAreas(account.id, now_held.connection, areas, areasSaid(health.areas, areas), now);
      report.areas = areas;
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "social_read_step_failed",
          step: "health_again",
          account_id: account.account_id,
          connection_id: now_held.connection.id,
          ...logSafeError(error),
        }),
      );
    } finally {
      report.calls += once.used();
    }
  };
  const endSignIn = async (): Promise<void> => {
    await pauseExecutionConnection({
      accountId: account.account_id,
      provider: SERVICE_PROVIDER[platform],
      failure: { owner_sentence: serviceSignInEnded(platform), code: null },
      source: "readback",
    });
  };

  try {
    const before = storedAreas(account.areas);
    const health = await step("health", () =>
      client.accountHealth({ account_id: id, ask_platform: first || args.asked !== undefined }),
    );
    const areas =
      health === null ? before : areasWithin(health.areas, before, connection.granted_scopes);
    if (health !== null) {
      await keepAreas(account.id, connection, areas, areasSaid(health.areas, areas), now);
      if (health.needs_reconnection) report.stopped = "sign_in_ended";
    }
    report.areas = areas;
    // Without the figures' permission there is nothing more to read here.
    const allowed = areas.analytics !== "missing" && areas.analytics !== "not_requested";

    const job =
      allowed && first
        ? await step("sync", () =>
            client.externalSync({ account_id: id, key: `sync-${account.id}-${dayOf(now)}` }),
          )
        : null;
    let synced = !first;

    if (allowed) {
      const today = dayOf(now);
      const dims = { platform, social_account: account.account_key };
      const keep = async (rows: Observation[]): Promise<void> => {
        report.observations += await upsertObservations(connection.id, connection.provider, rows);
      };
      const followers = await step("followers", async () => {
        const days = await client.accountFollowers({
          account_id: id,
          from: daysBefore(now, SOCIAL_READ.daily_figure_days - 1),
          to: today,
        });
        await keep(
          days.map((d) => ({
            metric_key: "account.followers.daily",
            period_date: d.date,
            dimensions: dims,
            value_num: d.followers,
            observed_at: now.toISOString(),
          })),
        );
        return [...days].sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.followers ?? null;
      });
      const days = first ? SOCIAL_READ.first_figure_days : SOCIAL_READ.daily_figure_days;
      const windows = windowsOf(
        now,
        days,
        platform === "instagram" ? SOCIAL_READ.instagram_window_days : days,
      );
      // Each on its own: a figure one platform refuses leaves the other one read.
      const asked =
        platform === "facebook"
          ? ACCOUNT_METRICS.facebook.map((m) => [m])
          : [ACCOUNT_METRICS[platform]];
      for (const metrics of asked) {
        for (const window of windows) {
          await step("account_figures", async () => {
            const read = await client.accountInsights({
              account_id: id,
              metrics: metrics.map((m) => m.name),
              ...window,
            });
            await keep(
              read.flatMap((d) =>
                metrics.flatMap((m) => {
                  const value = d.figures[m.name];
                  return value === undefined
                    ? []
                    : [
                        {
                          metric_key: m.key,
                          period_date: d.date,
                          dimensions: dims,
                          value_num: value,
                          observed_at: now.toISOString(),
                        },
                      ];
                }),
              ),
            );
          });
        }
      }
      if (first || now.getUTCDay() === 1) {
        await step("who_follows", async () => {
          let groups: ServiceFollowerGroup[];
          try {
            groups = await client.followerGroups({
              account_id: id,
              breakdowns: BREAKDOWNS[platform],
            });
          } catch (error) {
            // Under the platform's hundred followers: nothing to say, and no failure.
            if (error instanceof PostingServiceError && error.kind === "too_few") return;
            throw error;
          }
          await keep(
            followerShares(groups, followers).map((g) => ({
              metric_key: "account.follower_share.daily",
              period_date: today,
              dimensions: { ...dims, breakdown: g.breakdown, bucket: g.bucket },
              value_num: g.percent,
              observed_at: now.toISOString(),
            })),
          );
        });
      }

      if (job !== null) {
        for (let i = 0; i < SOCIAL_READ.sync_polls && report.stopped === null; i += 1) {
          await sleep(SOCIAL_READ.sync_poll_ms);
          const read = await step("sync", () => client.jobRead(job.id));
          synced = read?.status === "succeeded";
          if (synced || read?.status === "failed") break;
        }
      }

      const ours = await ourPosts(account.account_id, platform);
      const start = daysBefore(now, SOCIAL_READ.history_days);
      /** Posts from `to` back to `from`; true once all of it is read. */
      const readBack = async (from: string, to: string, history: boolean): Promise<boolean> => {
        let cursor: string | null = null;
        const seen = new Set<string>();
        for (let page = 0; page < SOCIAL_READ.max_pages; page += 1) {
          const at: string | null = cursor;
          const read = await step("posts", async () => {
            const read = await client.accountPosts({ account_id: id, from, to, cursor: at });
            const done = await keepPosts(account, connection, read.posts, ours);
            posts_read = true;
            report.posts_seen += read.posts.length;
            report.own_posts_new += done.fresh;
            report.observations += done.observations;
            for (const p of read.posts) if (p.platform_post_id) seen.add(p.platform_post_id);
            const oldest = read.posts
              .flatMap((p) => p.published_at ?? [])
              .sort()
              .at(0);
            if (history && oldest !== undefined) {
              // The place to go on from: the day itself is read again, so nothing is left out.
              kept.history_from = dayOf(new Date(oldest));
            }
            return read;
          });
          if (read === null) return false;
          if (read.next_cursor === null) {
            await markGone(account, from, to, seen, now);
            return true;
          }
          cursor = read.next_cursor;
        }
        return false;
      };

      const historyDone = report.history === "done";
      if (!first) {
        const wide = historyDone && now.getUTCDay() === 0;
        await readBack(wide ? start : daysBefore(now, SOCIAL_READ.recent_days), today, false);
      }
      if (!historyDone && report.stopped === null) {
        const all = await readBack(start, account.history_from ?? today, true);
        report.history = all && synced ? "done" : "reading";
        // Still being fetched at the service: what came so far isn't all there is.
        if (!synced) kept.history_from = null;
      }
      kept.history_state = report.history;
    }
  } finally {
    report.calls = used();
    // A list of posts that was refused, or never asked for, isn't a reading.
    report.read = posts_read && (report.stopped === null || report.stopped === "budget");
    const ended = args.now ?? new Date();
    const set = { ...kept, ...(report.read ? { last_read_at: ended.toISOString() } : {}) };
    if (!(await release(account.id, connection, set, ended))) {
      signed_in_again = true;
      await lookAgain();
      await release(account.id, null, set, ended);
    }
  }
  // Said of the earlier sign-in, it says nothing of the new one.
  if (report.stopped === "sign_in_ended" && !signed_in_again) await endSignIn();
  console.log(
    JSON.stringify({
      event: "social_read",
      account_id: account.account_id,
      connection_id: connection.id,
      provider: connection.provider,
      read: report.read,
      posts: report.posts_seen,
      new: report.own_posts_new,
      observations: report.observations,
      calls: report.calls,
      stopped: report.stopped,
      history: report.history,
    }),
  );
  return report;
}

/**
 * Posts of a whole window that the list no longer has: gone from the platform.
 * The first and the last day are left out, for a day there may begin at
 * another hour. Only after a list that had posts on it was read to its end.
 */
async function markGone(
  account: SocialAccountRow,
  from: string,
  to: string,
  seen: ReadonlySet<string>,
  now: Date,
): Promise<void> {
  if (seen.size === 0) return;
  await db
    .update(ownPosts)
    .set({ gone_at: now.toISOString() })
    .where(
      and(
        eq(ownPosts.profile_id, account.profile_id),
        eq(ownPosts.platform, account.platform),
        // Another account's posts aren't on this one's list, and aren't gone for it.
        eq(ownPosts.account_key, account.account_key),
        isNull(ownPosts.gone_at),
        gte(ownPosts.published_at, new Date(Date.parse(from) + DAY_MS).toISOString()),
        lt(ownPosts.published_at, `${to}T00:00:00.000Z`),
        notInArray(ownPosts.platform_post_id, [...seen]),
      ),
    );
}

/* ── every account, once a day ─────────────────────────────────────── */

/** No account is begun after this long: the run has five minutes in all. */
export const LAST_START_MS = 240_000;

export interface SocialReadRun {
  accounts: number;
  read: number;
  failed: number;
  /** Left for tomorrow, when they come first. */
  left: number;
}

/** One account after another, the one read longest ago first. */
export async function runSocialReads(
  opts: {
    client?: PostingServiceClient;
    accountIds?: readonly string[];
    now?: Date;
    sleep?: (ms: number) => Promise<void>;
    /** For tests: the clock the run is held to. */
    clock?: () => number;
  } = {},
): Promise<SocialReadRun> {
  const run: SocialReadRun = { accounts: 0, read: 0, failed: 0, left: 0 };
  if (opts.client === undefined && postingServiceEnv() === null) return run;
  const clock = opts.clock ?? (() => Date.now());
  const started = clock();
  const rows = await db
    .select({ id: connections.id, account_id: connections.account_id })
    .from(connections)
    .leftJoin(socialAccounts, eq(socialAccounts.connection_id, connections.id))
    .where(
      and(
        inArray(connections.provider, Object.values(SERVICE_PROVIDER)),
        eq(connections.purpose, "execute"),
        eq(connections.status, "connected"),
        opts.accountIds ? inArray(connections.account_id, [...opts.accountIds]) : undefined,
      ),
    )
    .orderBy(sql`${socialAccounts.last_read_at} ASC NULLS FIRST`, connections.created_at);
  run.accounts = rows.length;
  const before = opts.client ? pacer(callsAMinute(await serviceAccounts())) : await sharedPacer();
  for (const [i, row] of rows.entries()) {
    if (clock() - started > LAST_START_MS) {
      run.left = rows.length - i;
      break;
    }
    try {
      const { read, stopped } = await readSocialAccount({
        connectionId: row.id,
        before,
        ...(opts.client ? { client: opts.client } : {}),
        ...(opts.now ? { now: opts.now } : {}),
        ...(opts.sleep ? { sleep: opts.sleep } : {}),
      });
      if (read || stopped === "reading") run.read += 1;
      else run.failed += 1;
      // The team's bill or key, or the service being down, is the same for everybody.
      if (stopped === "team") {
        run.left = rows.length - i - 1;
        break;
      }
    } catch (error) {
      run.failed += 1;
      console.error(
        JSON.stringify({
          event: "social_read_failed",
          account_id: row.account_id,
          connection_id: row.id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return run;
}
