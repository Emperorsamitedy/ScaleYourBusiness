// What the marketing plan is chosen from (TASKS-MARKETING M-1): the current
// facts, read once through the profile snapshot, the economics' own cost on
// each sale, and which of the business's measured posts did well. Reads only;
// no model is called and no fact is written.

import { and, count as countRows, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../db";
import { accounts, businessProfiles, contentItems, marketingPlans } from "../../db/schema";
import { isMeasuredSource } from "../connectors/measured";
import { listGoals } from "../content/goals";
import { isLessonPlatform } from "../content/lessons";
import { lessonsFor } from "../content/lessons-load";
import type { ChannelView } from "../content/plan";
import { listChannels } from "../content/plan";
import { OTHER_CODE, enumCode, ownWordsIn } from "../core/enum-value";
import { isOwnersKind, kindFor, kindsFor, wordsFor } from "../core/own-words";
import type { Money } from "../core/money";
import { isIsoCurrency } from "../core/money";
import { isOwnersAnswer } from "../core/source-ref";
import { computeEconomics, perSaleMinor, uncountedSaleCosts } from "../economics/unit-economics";
import type { SnapshotView } from "../profile/snapshot";
import { ensureSnapshot, readSnapshot } from "../profile/snapshot";
import { storedPlan } from "./stored";
import { closeTwice } from "./chance";
import type { ChannelInput, Known, LastTest, OfferInput, PlanInputs, SegmentInput } from "./plan";

/** No question writes this yet (M-4); the plan keeps a modest pace until one does. */
export const HOURS_KEY = "marketing.hours_weekly";

/** The longest a person's own words run in the plan. */
const WORDS_MAX = 200;

/** Platforms' own names, the same in every language. */
const PLATFORM_NAME: Readonly<Record<string, string>> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  facebook: "Facebook",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  pinterest: "Pinterest",
  whatsapp: "WhatsApp",
  messenger: "Messenger",
};

const words = (v: unknown): string | null => {
  const text = typeof v === "string" ? v : ownWordsIn(v);
  const tidy = text?.replace(/\s+/g, " ").trim() ?? "";
  return tidy === "" ? null : tidy;
};
/** The codes of a choice of several; null when it holds none. "other" says nothing, so it is none. */
const platformCodes = (v: unknown): readonly string[] | null => {
  const codes = (Array.isArray(v) ? v : [])
    .flatMap((x) => enumCode(x) ?? [])
    .filter((c) => c !== OTHER_CODE);
  return codes.length > 0 ? codes : null;
};
const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const percent = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= -100 && v <= 100 ? v : null;
const amount = (v: unknown): Money | null => {
  const m = v as { amount_minor?: unknown; currency?: unknown } | null;
  return m !== null &&
    typeof m === "object" &&
    Number.isSafeInteger(m.amount_minor) &&
    typeof m.currency === "string" &&
    isIsoCurrency(m.currency)
    ? { amount_minor: m.amount_minor as number, currency: m.currency }
    : null;
};

/** Pure: a reader over the snapshot: the owner's answers and measurements, never a guess of ours. */
export function factReader(view: Pick<SnapshotView, "facts">) {
  return function known<T>(key: string, read: (v: unknown) => T | null): Known<T> | null {
    const f = view.facts.get(key);
    if (!f || f.value === null) return null;
    const measured = isMeasuredSource(f.source);
    if (!isOwnersAnswer(f) && !(f.status === "inferred" && measured)) return null;
    const value = read(f.value);
    return value === null ? null : { value, key, measured };
  };
}

function websiteName(url: string | null): string | null {
  if (url === null) return null;
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(
      /^www\./,
      "",
    );
  } catch {
    return null;
  }
}

/** Pure: a channel as the person knows it: their own words, the platform's name, or the site's address. */
export function channelName(
  c: Pick<ChannelView, "type" | "platform" | "label" | "words">,
  website: string | null,
): string {
  if (c.words !== undefined) return c.words;
  if (c.platform !== null && PLATFORM_NAME[c.platform]) return PLATFORM_NAME[c.platform]!;
  if (c.type === "website") return websiteName(website) ?? c.label;
  return c.label;
}

/** M-6: the newest plan whose test was read. An ad that never ran says nothing, so it isn't one. */
async function lastTest(profileId: string): Promise<LastTest | null> {
  const [found] = await db
    .select({ body: marketingPlans.body, result: marketingPlans.result })
    .from(marketingPlans)
    .where(and(eq(marketingPlans.profile_id, profileId), isNotNull(marketingPlans.result)))
    .orderBy(desc(marketingPlans.created_at))
    .limit(1);
  const row = found && storedPlan(found);
  if (!row?.result || !row.body.test || row.result.verdict === "not_run") return null;
  return {
    what: row.body.test.value.what,
    offer_id: row.body.offer?.value.offer_id ?? null,
    main_channel: row.body.channels?.value.main.channel ?? null,
    verdict: row.result.verdict,
    ...(closeTwice(row.body.test.value, row.result) ? { twice: true as const } : {}),
  };
}

/** M-8: posts and videos published through ScaleX that are still up. */
async function publishedPosts(profileId: string): Promise<number> {
  const [row] = await db
    .select({ n: countRows() })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.profile_id, profileId),
        eq(contentItems.status, "published"),
        inArray(contentItems.kind, ["post", "video"]),
      ),
    );
  return row?.n ?? 0;
}

/** Everything the plan is chosen from, for one business, as of `now`. */
export async function planInputs(profileId: string, now: Date = new Date()): Promise<PlanInputs> {
  const [profile] = await db
    .select({ currency: accounts.reporting_currency })
    .from(businessProfiles)
    .innerJoin(accounts, eq(accounts.id, businessProfiles.account_id))
    .where(eq(businessProfiles.id, profileId));
  if (!profile) throw new Error("no such business");
  const view = await readSnapshot((await ensureSnapshot(profileId)).id);
  const known = factReader(view);
  const text = (key: string) => known(key, words)?.value ?? null;
  const code = (key: string) => known(key, enumCode)?.value ?? null;
  /** A choice as it was given: in the owner's own words where there are some, else its code. */
  const said = (key: string) => known(key, (v) => ownWordsSaidIn(key) ?? enumCode(v));
  const ownWordsSaidIn = (key: string) =>
    wordsFor(key, view.facts)?.replace(/\s+/g, " ").slice(0, WORDS_MAX) ?? null;
  /** The same, only when it is in their own words. */
  const inWords = (key: string) => known(key, () => ownWordsSaidIn(key));
  const alive = (spine: string) =>
    view.entities.filter((e) => e.spine === spine).sort((a, b) => a.id.localeCompare(b.id));
  const living = (spine: string) => new Set(alive(spine).map((e) => e.id));

  const economics = computeEconomics(view, profile.currency);
  const perSale = economics.costs_per_sale?.value ?? null;
  const uncounted = uncountedSaleCosts(economics) !== null;
  const offers = alive("offers").map((e): OfferInput => {
    const of = `offers.${e.id}`;
    const price = known(`${of}.price`, amount);
    const saleWords = inWords(`${of}.lifecycle`)?.value ?? null;
    const sale = saleWords === null ? null : kindFor(`${of}.lifecycle`, view.facts);
    return {
      id: e.id,
      name: text(`${of}.name`) ?? "",
      kind: e.kind,
      lifecycle: saleWords === null ? code(`${of}.lifecycle`) : (sale?.code ?? null),
      ...(saleWords === null || isOwnersKind(sale) ? {} : { sale_words: saleWords }),
      price,
      cost: known(`${of}.cost_to_deliver`, amount),
      margin_stated: known(`${of}.margin_stated`, percent),
      sale_costs_minor:
        perSale && price && price.value.currency === perSale.per_item.currency
          ? perSaleMinor(perSale, price.value.amount_minor)
          : 0,
      ...(uncounted ? { sale_costs_uncounted: true as const } : {}),
      volume: known(`${of}.volume_period`, count),
      main_customer: known(`${of}.main_customer_segment`, words),
    };
  });

  const segments = alive("customer_segments").flatMap((e): SegmentInput[] => {
    const of = `customers.${e.id}`; // where the interview files a group's answers
    const who = known(`${of}.name`, words) ?? known(`${of}.who_they_are`, words);
    if (!who) return [];
    return [
      {
        id: e.id,
        key: who.key,
        text: who.value.slice(0, WORDS_MAX),
        spend: known(`${of}.average_spend`, amount),
        frequency: said(`${of}.purchase_frequency`),
      },
    ];
  });

  const website = text("presence.website_url");
  const liveChannels = living("channels");
  const channels = await Promise.all(
    (await listChannels(profileId))
      .filter((c) => liveChannels.has(c.channel_id))
      .map(async (c): Promise<ChannelInput> => {
        const lessons =
          c.type === "social_organic" && isLessonPlatform(c.platform)
            ? await lessonsFor(profileId, c.platform)
            : null;
        return {
          channel_id: c.channel_id,
          type: c.type,
          platform: c.platform,
          name: channelName(c, website),
          words: c.words ?? null,
          near: c.near ?? null,
          monthly_sales: known(`channels.${c.channel_id}.monthly_sales`, count),
          posts_did_well: lessons !== null && lessons.helped.length > lessons.backfired.length,
        };
      }),
  );

  const liveGoals = living("goals");
  const sellsTo = code("customers.type");
  // Who buys, in their own words: either description of them will do, and the words themselves are one.
  const buyers = inWords("customers.type");
  const typical = buyers
    ? (known("customers.demographics", words) ?? known("customers.b2b_profile", words) ?? buyers)
    : known(sellsTo === "b2b" ? "customers.b2b_profile" : "customers.demographics", words);
  const marketsOn = kindsFor("marketing.platforms", view.facts).flatMap((k) =>
    k.basis === "confirmed" ? [k.code] : [],
  );
  const revenue = code("revenue.generates_revenue");
  return {
    today: now.toISOString().slice(0, 10),
    goals: (await listGoals(profileId)).flatMap((g) =>
      liveGoals.has(g.goal_id) && g.statement !== null
        ? [{ id: g.goal_id, statement: g.statement, area: g.area }]
        : [],
    ),
    segments,
    sells_to: sellsTo,
    typical_customer: typical && { ...typical, value: typical.value.slice(0, WORDS_MAX) },
    customers_visit:
      known("presence.customers_visit", (v) => (typeof v === "boolean" ? v : null))?.value === true,
    offers: offers.filter((o) => o.name !== ""),
    best_seller_id: code("offers.best_seller_id"),
    refund_policy: text("revenue.payment.refund_policy"),
    channels,
    discovery: text("customers.discovery_path"),
    best_post: text("marketing.best_performing_content"),
    primary_id: code("channels.primary_id"),
    underperforming_id: code("channels.underperforming_id"),
    primary_words: inWords("channels.primary_id")?.value ?? null,
    underperforming_words: inWords("channels.underperforming_id")?.value ?? null,
    hours_per_week: known(HOURS_KEY, count),
    posts_now: said("marketing.content_frequency")?.value ?? null,
    markets_on:
      known("marketing.platforms", (v) => {
        const codes = [...(platformCodes(v) ?? []), ...marketsOn];
        return codes.length > 0 ? codes : null;
      })?.value ?? null,
    markets_on_words: inWords("marketing.platforms")?.value ?? null,
    holds_back: inWords("goals.growth_blocker"),
    business_margin: known("costs.gross_margin", percent),
    ceiling: known("marketing.monthly_ad_ceiling", amount)?.value ?? null,
    advertising: code("marketing.advertising_status"),
    do_not_repeat: text("goals.do_not_repeat"),
    orders_monthly: known("revenue.order_count_monthly", count),
    last: await lastTest(profileId),
    pages: {
      creates: known("marketing.creates_content", (v) => (typeof v === "boolean" ? v : null)),
      published: await publishedPosts(profileId),
    },
    has_sales: revenue === null ? null : revenue === "yes" || revenue === "previously",
  };
}
