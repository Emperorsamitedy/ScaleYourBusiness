// Hard limits — Phase 3 Session A (P3-03), rule 14.
//
// 13.5's free text ("What would you never want the business to do?")
// lands in goals.owner_boundaries. It is parsed ONCE — Haiku, the
// extraction workload, same routing as the answer parser — into
// structured limits stored as the derived fact goals.hard_limits, with
// derived_from and method on the source (rule 6). Re-parse happens only
// when the boundaries fact itself changes; the parse never runs per
// proposal.
//
// At generation time the check is PURE CODE: the extraction sorts a rule
// under a code, and the rule's own words (./rule-words) say what it blocks.
// Blocked or silent only where every word was read; the rest is shown.
//
// A limit Haiku cannot map to a code is NEVER dropped: it becomes a
// "manual" limit that rides along on every proposal card for the human
// to weigh. Silent narrowing of the owner's words would be a quiet lie.

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import type { DbOrTx } from "../../db";
import { createField } from "../core/field";
import { confidence } from "../core/confidence";
import type { Confidence } from "../core/confidence";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { isOwnersAnswer } from "../core/source-ref";
import { ModelRefusalError, readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import type { LlmCallRecord } from "../llm/cost-log";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import { FACTS_AS_GIVEN } from "../llm/language";
import { rowToField, type FieldRecordRow } from "../profile/field-codec";
import { writeField } from "../profile/field-store";
import { businessProfiles, fieldRecords, watchActivity } from "../../db/schema";
import type { Ban, Banned } from "./rule-words";
import { readRule } from "./rule-words";

export const HARD_LIMITS_KEY = "goals.hard_limits";
export const BOUNDARIES_KEY = "goals.owner_boundaries";
export const LIMIT_EXTRACTION_METHOD = "haiku-limit-extraction-v1";
export const LIMIT_MODEL = "claude-haiku-5-5";

/**
 * An interpretation of the owner's own written boundary: below precise
 * owner input (0.75), well above an unconfirmed conversational guess
 * (0.45) — and every card shows the verbatim quote anyway.
 */
export const LIMIT_CONFIDENCE: Confidence = confidence(0.7);

/**
 * The closed set of action kinds proposal generation may emit (P3-04
 * imports this — the generator cannot invent a kind the limits cannot
 * see). Coarse on purpose: a kind exists here only if an owner boundary
 * could plausibly forbid it.
 */
export const ACTION_KINDS = [
  "price_increase",
  "price_decrease",
  "discount_or_promotion",
  "paid_ads_start_or_increase",
  "paid_ads_decrease_or_pause",
  "content_publishing",
  "cold_outreach",
  "channel_expansion",
  "offer_change",
  "operations_change",
  /** Phase 4 (P4-05): answers the business will give customers in public. */
  "support_knowledge",
  /** Phase 4 (P4-14): email to customers who gave explicit consent — not cold outreach. */
  "customer_email",
  /**
   * Phase 5 (P5-16): a follow-up on a deal that has gone quiet, drafted for
   * the owner to send themselves, to a contact with explicit consent — not
   * cold outreach.
   */
  "deal_followup",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

/**
 * Phase 5 (P5-03, rule 27): proposal kinds that only record the owner's
 * intent. No executor exists for them and the due runner leaves them
 * unrouted, so approving one writes the decision and nothing else. They sit
 * outside ACTION_KINDS on purpose: the diagnosis classifier and the alert
 * review can never emit one; only the module that owns it makes it, with
 * its arithmetic. They still pass through the hard-limit check, so the
 * owner's manual limits ride along, and a code that names one blocks it.
 */
export const NOTE_KINDS = [
  "stock_reorder_note",
  /**
   * Phase 6 (P6-05, rule 26 amended): a payment prepared for the owner to
   * make in their own bank. Approving it makes it ready for the bank: a
   * file and steps the owner takes there. SYB never pays it.
   */
  "prepared_payment",
] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
/**
 * Phase 6 (P6-04, rule 27 amended): a purchase order, made by the owner from
 * a reorder suggestion and, once approved, emailed to the supplier through
 * the engine. Outside ACTION_KINDS for the note kinds' reason: no classifier
 * or review can emit one, only lib/purchasing, from the owner's own request.
 */
export const ORDER_KINDS = [
  "purchase_order",
  /**
   * LX-O3 (the owner, 2026-11-29): a sent order's cancellation, emailed to
   * the same supplier through the engine once approved. Only lib/purchasing
   * makes one, from the owner's own request (lib/purchasing/cancel).
   */
  "purchase_order_cancel",
] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];
/**
 * I-45a lifted (2026-11-16): a reply the owner wrote or approved, posted under
 * a Google review through the engine. Outside ACTION_KINDS for the note
 * kinds' reason: only lib/review-desk/post makes one, from the owner's click.
 */
export const REPLY_KINDS = ["review_reply"] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];
/** Every kind a proposal can carry through the hard-limit check. */
export type ProposalKind = ActionKind | NoteKind | OrderKind | ReplyKind;

/** code → what the extraction is told it means. What each forbids is read from the rule's own words, below. */
export const LIMIT_TAXONOMY = {
  no_discounts: {
    description: "never discount, run sales, or issue coupons",
  },
  no_price_increase: {
    description: "never raise prices on existing customers or offers",
  },
  no_paid_ads: {
    description: "never buy paid advertising",
  },
  no_cold_outreach: {
    description: "never send cold emails or unsolicited messages",
  },
  no_new_platforms: {
    description: "never expand onto platforms the owner has ruled out",
  },
} as const;
export type LimitCode = keyof typeof LIMIT_TAXONOMY;

export interface HardLimit {
  /** A taxonomy code, or "other" for a boundary no code covers. */
  code: LimitCode | "other";
  /** The owner's words, verbatim — every surface shows these, not the code. */
  quote: string;
  /** auto: machine-checked at generation. manual: shown to the human, never auto-blocked. */
  enforcement: "auto" | "manual";
}

/* ── what a limit's own words say of one action (TASKS-TEDI 187) ── */

/** What a limit with a number or a platform in it is checked against; left out where nobody knows it. */
export interface LimitAbout {
  /** How many percent off the price this is. */
  percent?: number;
  /** The platforms it would be seen on; "website" is the business's own. */
  platforms?: readonly string[];
}

/** What each ban rules out; "may" is where it can be meant and code can't tell. */
const REACH: Readonly<Record<Banned, { forbids: ProposalKind[]; may?: ProposalKind[] }>> = {
  discount: { forbids: ["discount_or_promotion"], may: ["price_decrease", "offer_change"] },
  rise: { forbids: ["price_increase"], may: ["offer_change"] },
  ads: { forbids: ["paid_ads_start_or_increase"] },
  post: { forbids: ["content_publishing"], may: ["channel_expansion"] },
  cold: { forbids: ["cold_outreach"] },
  spam: { forbids: ["cold_outreach"], may: ["customer_email", "deal_followup"] },
  there: { forbids: ["channel_expansion", "content_publishing", "paid_ads_start_or_increase"] },
  fresh: {
    forbids: ["channel_expansion"],
    may: ["content_publishing", "paid_ads_start_or_increase"],
  },
};
/** The code a rule was filed under at extraction, and the bans that agree with it. */
const AGREES: Readonly<Record<LimitCode, readonly Banned[]>> = {
  no_discounts: ["discount"],
  no_price_increase: ["rise"],
  no_paid_ads: ["ads"],
  no_cold_outreach: ["cold", "spam"],
  no_new_platforms: ["there", "fresh", "post"],
};
/** Being seen on a platform: the kinds a place in the rule is compared with. */
const SEEN_ON = REACH.there.forbids;
const NOT_SOCIAL: ReadonlySet<string> = new Set(["google", "website"]);

type Says = "forbids" | "weigh" | "nothing";

function banSays(ban: Ban, kind: ProposalKind, about: LimitAbout): Says {
  const { forbids, may } = REACH[ban.what];
  const says = forbids.includes(kind) ? "forbids" : may?.includes(kind) ? "weigh" : "nothing";
  if (says === "nothing" || !SEEN_ON.includes(kind)) return says;
  const at = about.platforms;
  // A first website is a new page, and maybe not the platform they meant.
  if (ban.where === null) return ban.what === "fresh" && at?.includes("website") ? "weigh" : says;
  // A post is made for social media wherever it goes; an ad may be Google's.
  if (ban.where === "social" && at === undefined && kind === "content_publishing") return says;
  if (at === undefined) return "weigh";
  const there = (p: string) =>
    ban.where === "social" ? !NOT_SOCIAL.has(p) : ban.where!.includes(p);
  if (!at.some(there)) return ban.where.includes("elsewhere") ? "weigh" : "nothing";
  // Two new pages proposed together, and only one of them ruled out: theirs to weigh.
  return kind === "channel_expansion" && !at.every(there) ? "weigh" : says;
}

/**
 * Pure: what one machine-checked limit says of one action. "forbids" and
 * "nothing" are both given only where the whole rule was read (./rule-words):
 * as a plain ban or ceiling this action breaks, or as one that doesn't touch
 * it. Everything else is "weigh": the owner sees their words before their yes.
 */
function saysOf(
  limit: HardLimit & { code: LimitCode },
  kind: ProposalKind,
  about: LimitAbout,
): Says {
  const rule = readRule(limit.quote);
  if (rule === null) return "weigh";
  if (rule.kind === "ceiling") {
    if (limit.code !== "no_discounts") return "weigh";
    const says = banSays({ what: "discount", where: null }, kind, about);
    if (says !== "forbids") return says;
    if (about.percent === undefined) return "weigh";
    const within =
      about.percent < rule.percent || (rule.inclusive && about.percent === rule.percent);
    return within ? "nothing" : "forbids";
  }
  // Filed as one thing and read as another: one of the two is wrong.
  if (!rule.bans.some((b) => AGREES[limit.code].includes(b.what))) return "weigh";
  const said = rule.bans.map((ban) => banSays(ban, kind, about));
  if (said.includes("forbids")) return "forbids";
  return said.includes("weigh") || (rule.loose && SEEN_ON.includes(kind)) ? "weigh" : "nothing";
}

export type LimitVerdict =
  | { verdict: "pass"; manual: HardLimit[] }
  | { verdict: "blocked"; limit: HardLimit; manual: HardLimit[] };

/**
 * The deterministic check (rule 14). The first limit that forbids this action
 * blocks it; the ones the owner has to weigh ride along for the card,
 * whichever way the verdict goes: the manual ones, and any whose words say
 * more, or less plainly, than code reads.
 */
export function checkHardLimits(
  limits: readonly HardLimit[],
  kind: ProposalKind,
  about: LimitAbout = {},
): LimitVerdict {
  const said = limits.map((limit) => ({
    limit,
    says:
      limit.enforcement !== "auto" || limit.code === "other"
        ? ("weigh" as const)
        : saysOf({ ...limit, code: limit.code }, kind, about),
  }));
  const manual = said.filter((s) => s.says === "weigh").map((s) => s.limit);
  const blocked = said.find((s) => s.says === "forbids");
  return blocked
    ? { verdict: "blocked", limit: blocked.limit, manual }
    : { verdict: "pass", manual };
}

const META: readonly string[] = ["facebook", "instagram"];

/** Pure: how many percent a price cut takes off, as its card says it or from the two prices there. */
export function cutPercent(action: { kind: string; detail?: unknown }): number | undefined {
  if (action.kind !== "discount_or_promotion") return undefined;
  const detail = (action.detail ?? {}) as Record<string, unknown>;
  if (typeof detail.percent_off === "number") return detail.percent_off;
  const minor = (price: unknown) => (price as { amount_minor?: unknown } | null)?.amount_minor;
  const [before, after] = [minor(detail.before), minor(detail.after)];
  if (typeof before !== "number" || typeof after !== "number" || before <= 0) return undefined;
  // Whole percent: prices are whole cents, so a fifth off 1.99 is 20.1% by the cent.
  return Math.round(((before - after) / before) * 100);
}

/** Pure: what a stored proposal is checked against, read off its own card. */
export function aboutOf(action: { kind: string; detail?: unknown }): LimitAbout {
  const detail = (action.detail ?? {}) as Record<string, unknown>;
  const percent = cutPercent(action);
  const pages = (detail.presence as { missing?: unknown } | undefined)?.missing;
  const on =
    typeof detail.platform === "string"
      ? [detail.platform]
      : Array.isArray(pages)
        ? pages.map((page) => String((page as { kind?: unknown } | null)?.kind))
        : // A change to an ad names its platform unless it is Meta's.
          action.kind.startsWith("paid_ads") && typeof detail.change === "string"
          ? META
          : undefined;
  return { ...(percent === undefined ? {} : { percent }), ...(on ? { platforms: on } : {}) };
}

/** Owner-facing caption for a blocked proposal — what blocked_by_limit stores. */
export function limitCaption(limit: HardLimit): string {
  return `13.5: ${limit.quote}`;
}

/* ── extraction: free text → HardLimit[], once ── */

/** The LLM seam, injectable like the parser's — deterministic tests, live verify. */
export type LimitLlm = (args: {
  system: string;
  user: string;
  accountId: string;
}) => Promise<{ text: string; calls: LlmCallRecord[] }>;

const LIMIT_SCHEMA = {
  type: "object" as const,
  properties: {
    limits: {
      type: "array" as const,
      items: {
        type: "object" as const,
        properties: {
          code: { type: "string" as const },
          quote: { type: "string" as const },
        },
        required: ["code", "quote"],
        additionalProperties: false,
      },
    },
  },
  required: ["limits"],
  additionalProperties: false,
};

/** Exported for the live check (npm run verify:models). */
export const LIMIT_SYSTEM = `You extract hard limits from a small-business owner's answer to: "What would you never want the business to do, regardless of results?"

A hard limit is something the owner rules out absolutely. For each one, return:
- code: the best match from this list, or "other" if none genuinely fits:
${Object.entries(LIMIT_TAXONOMY)
  .map(([code, t]) => `  · ${code} — ${t.description}`)
  .join("\n")}
- quote: the owner's own words for that limit, verbatim from their answer.

A limit with a number ("never more than 20% off") or a named platform ("no Facebook ads") keeps its code, and its quote keeps that number or name. With any other condition on it ("never email at weekends"), it is "other".

Rules: never merge two limits into one; never invent a limit the owner did not state; if the answer states no limits ("nothing really", "can't think of any"), return an empty list. Return JSON only: {"limits": [{"code", "quote"}]}

${FACTS_AS_GIVEN}`;

/** One unreadable answer can't hold up the hourly run for everybody. */
const READ_TIMEOUT_MS = 45_000;

export const liveLimitLlm: LimitLlm = async ({ system, user, accountId }) => {
  const started = Date.now();
  const response = await anthropicClient().messages.create(
    {
      model: LIMIT_MODEL,
      // Room for medium-effort thinking ahead of the limits and their quotes.
      max_tokens: 3_000,
      system,
      output_config: {
        // Medium, not low: this is the one judgement behind rule 14 — which
        // action kinds the owner's words forbid — made once per answer and
        // then enforced by code, so a mis-mapping would quietly unblock
        // proposals. Parse-once, so the extra thinking costs almost nothing.
        effort: "medium",
        format: { type: "json_schema", schema: LIMIT_SCHEMA },
      },
      messages: [{ role: "user", content: user }],
    },
    { timeout: READ_TIMEOUT_MS, maxRetries: 1 },
  );
  const record = buildCallRecord({
    workload: "parser",
    account_id: accountId,
    model: LIMIT_MODEL,
    duration_ms: Date.now() - started,
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
      cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
    },
  });
  await recordLlmCall(record);
  // A refusal throws: no hard_limits fact is written from a decline.
  const { text, refusal } = readAnswer(response, record);
  if (refusal !== null) throw new ModelRefusalError(record, refusal);
  return { text, calls: [record] };
};

/** Validate and coerce the model's JSON — unknown codes degrade to manual "other". */
export function coerceLimits(text: string): HardLimit[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("limit extraction returned non-JSON");
  }
  const raw = (parsed as { limits?: unknown }).limits;
  if (!Array.isArray(raw)) throw new Error("limit extraction returned no limits array");
  const limits: HardLimit[] = [];
  for (const entry of raw) {
    const e = entry as { code?: unknown; quote?: unknown };
    if (typeof e.quote !== "string" || e.quote.trim() === "") continue;
    const code =
      typeof e.code === "string" && e.code in LIMIT_TAXONOMY ? (e.code as LimitCode) : "other";
    limits.push({
      code,
      quote: e.quote.trim(),
      enforcement: code === "other" ? "manual" : "auto",
    });
  }
  return limits;
}

/** The rules in force: the record the owner typed, and its reading where it has been read. */
export interface Rules {
  /** The boundaries record: what a proposal remembers it was checked against (detail.rules_read). */
  id: string;
  text: string;
  observed_at: string;
  recorded_at: string;
  /** Null until this very record has been read. */
  limits: HardLimit[] | null;
}

/**
 * The owner's rules as they stand; null when they set none. A reading counts
 * only for the record it was made from (they share observed_at), so one that
 * finished after the owner had typed something else is never taken for it.
 */
export async function currentRules(profileId: string, tx: DbOrTx = db): Promise<Rules | null> {
  const rows = await tx
    .select()
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        inArray(fieldRecords.field_key, [BOUNDARIES_KEY, HARD_LIMITS_KEY]),
        isNull(fieldRecords.superseded_at),
      ),
    );
  const typed = rows.find((r) => r.field_key === BOUNDARIES_KEY);
  const said = typed ? rowToField<string>(typed as unknown as FieldRecordRow) : null;
  if (!typed || !isOwnersAnswer(said) || typeof said.value !== "string") return null;
  const read = rows.find((r) => r.field_key === HARD_LIMITS_KEY);
  const reading = read ? rowToField<HardLimit[]>(read as unknown as FieldRecordRow) : null;
  const current =
    reading !== null &&
    reading.status === "inferred" &&
    Array.isArray(reading.value) &&
    reading.observed_at === said.observed_at &&
    reading.recorded_at >= said.recorded_at;
  return {
    id: typed.id,
    text: said.value,
    observed_at: said.observed_at,
    recorded_at: said.recorded_at,
    limits: current ? reading.value : null,
  };
}

/** The rules are there and not read yet: nothing they may be about goes out meanwhile. */
export class RulesUnread extends Error {
  constructor() {
    super("the owner's rules aren't read yet");
    this.name = "RulesUnread";
  }
}

/** One reading per business per run, and never more than this many of the same words. */
export const MAX_READ_TRIES = 3;
const READ_AGAIN_MS = 10 * 60_000;
const UNREAD_KIND = "rules_unread";
/** The watch log's lines for it, as "watchWords.log" words them. */
export const RULES_WAIT_LINE =
  "I haven't read your new rules yet. What you approved waits until I have.";
export const RULES_BY_HAND_LINE =
  "Your rules are on every proposal in your own words from now on. Read them there before you say yes.";

/** The tries at reading one record, kept on its line in the watch log. */
async function triesAt(profileId: string, reading: string) {
  const [row] = await db
    .select({ id: watchActivity.id, meta: watchActivity.meta })
    .from(watchActivity)
    .where(
      and(
        eq(watchActivity.profile_id, profileId),
        eq(watchActivity.kind, UNREAD_KIND),
        sql`${watchActivity.meta}->>'reading' = ${reading}`,
      ),
    )
    .orderBy(desc(watchActivity.at))
    .limit(1);
  const meta = row?.meta as { tries?: number; tried_at?: string } | undefined;
  return row ? { id: row.id, tries: meta?.tries ?? 0, at: Date.parse(meta?.tried_at ?? "") } : null;
}

export interface EnsureOutcome {
  limits: HardLimit[];
  /** "reused" | "parsed" | "no_boundaries" — how we got here, for telemetry. */
  via: "reused" | "parsed" | "no_boundaries";
}

async function accountIdOf(profileId: string): Promise<string> {
  const [row] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!row) throw new Error(`no such profile ${profileId}`);
  return row.account_id;
}

/** Keeps a reading, for the record it was made from and no other. */
async function keepReading(profileId: string, rules: Rules, limits: HardLimit[]): Promise<void> {
  await writeField(
    profileId,
    createField<HardLimit[]>({
      id: fieldId(HARD_LIMITS_KEY),
      value: limits,
      status: "inferred",
      confidence: LIMIT_CONFIDENCE,
      source: {
        kind: "inferred",
        derived_from: [fieldId(BOUNDARIES_KEY)],
        method: LIMIT_EXTRACTION_METHOD,
      },
      observed_at: isoDateTime(rules.observed_at),
      recorded_at: isoDateTime(new Date().toISOString()),
      note: null,
    }),
  );
}

/**
 * The parse-once contract. Boundaries unanswered → no limits and no
 * fact written (a gap is a finding, not a fabrication). A hard_limits
 * fact read from the current boundaries record → reused without any model
 * call. Otherwise: one Haiku extraction, written as an inferred fact whose
 * source names the boundaries field and the method (rule 6), superseding
 * the previous parse (rule 3).
 *
 * Words the model can't read: the owner has one line about it, the next try
 * is on a later run, and after MAX_READ_TRIES the whole answer is one rule
 * for the owner to weigh, on every proposal.
 */
export async function ensureHardLimits(
  profileId: string,
  llm: LimitLlm = liveLimitLlm,
  again = true,
): Promise<EnsureOutcome> {
  const rules = await currentRules(profileId);
  if (rules === null) return { limits: [], via: "no_boundaries" };
  if (rules.limits !== null) return { limits: rules.limits, via: "reused" };

  const before = await triesAt(profileId, rules.id);
  if (before !== null && Date.now() - before.at < READ_AGAIN_MS) throw new RulesUnread();
  let limits: HardLimit[];
  try {
    const { text } = await llm({
      system: LIMIT_SYSTEM,
      user: rules.text,
      accountId: await accountIdOf(profileId),
    });
    limits = coerceLimits(text);
  } catch (error) {
    const tries = (before?.tries ?? 0) + 1;
    const last = tries >= MAX_READ_TRIES;
    const line = {
      detail: last ? RULES_BY_HAND_LINE : RULES_WAIT_LINE,
      meta: { reading: rules.id, tries, tried_at: new Date().toISOString() },
    };
    if (before !== null) {
      await db.update(watchActivity).set(line).where(eq(watchActivity.id, before.id));
    } else {
      await db.insert(watchActivity).values({ profile_id: profileId, kind: UNREAD_KIND, ...line });
    }
    if (!last) throw error;
    limits = [{ code: "other", quote: rules.text.trim(), enforcement: "manual" }];
  }
  // Typed over while the model was reading: these are the old words' limits.
  if ((await currentRules(profileId))?.id !== rules.id) {
    if (!again) throw new RulesUnread();
    return ensureHardLimits(profileId, llm, false);
  }
  await keepReading(profileId, rules, limits);
  return { limits, via: "parsed" };
}
