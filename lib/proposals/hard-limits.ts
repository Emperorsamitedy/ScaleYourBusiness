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
// At generation time the check is PURE CODE: a limit code names the
// action kinds it forbids, in the registry below. No model call decides
// whether "never discount" means never discount — that judgement was
// made once, at extraction, and is on the record.
//
// A limit Haiku cannot map to a code is NEVER dropped: it becomes a
// "manual" limit that rides along on every proposal card for the human
// to weigh. Silent narrowing of the owner's words would be a quiet lie.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { createField } from "../core/field";
import { confidence } from "../core/confidence";
import type { Confidence } from "../core/confidence";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { isOwnersAnswer } from "../core/source-ref";
import {
  bansOnlyPlatforms,
  denies,
  partsOf,
  platformsBanned,
  platformsRuledOut,
} from "../marketing/plan-words";
import { ModelRefusalError, readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import type { LlmCallRecord } from "../llm/cost-log";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import { FACTS_AS_GIVEN } from "../llm/language";
import { readCurrentField, writeField } from "../profile/field-store";
import { businessProfiles } from "../../db/schema";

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

/** code → the action kinds it forbids. The whole of rule 14's arithmetic. */
export const LIMIT_TAXONOMY = {
  no_discounts: {
    description: "never discount, run sales, or issue coupons",
    forbids: ["discount_or_promotion"] as readonly ActionKind[],
  },
  no_price_increase: {
    description: "never raise prices on existing customers or offers",
    forbids: ["price_increase"] as readonly ActionKind[],
  },
  no_paid_ads: {
    description: "never buy paid advertising",
    forbids: ["paid_ads_start_or_increase"] as readonly ActionKind[],
  },
  no_cold_outreach: {
    description: "never send cold emails or unsolicited messages",
    forbids: ["cold_outreach"] as readonly ActionKind[],
  },
  no_new_platforms: {
    description: "never expand onto platforms the owner has ruled out",
    forbids: ["channel_expansion"] as readonly ActionKind[],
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

/* ── what the words of a limit name: a number, or a platform ── */

const FIGURE = String.raw`\d{1,3}(?:[.,\u2024]\d+)?\s*(?:%|per\s?cent|prozent|por\s?ciento|pour\s?cent|százalék|процент|個百分點|个百分点)`;
const PERCENT = new RegExp(FIGURE, "giu");
/** The figure is the least, or it can't be told which. */
const AT_LEAST =
  /(?<!\p{L})(?:below|under|less\s+than|at\s+least|minimum|unter|weniger|mindestens|menos|debajo|inferior|mínimo|moins|sous|inférieur\p{L}*|alatt\p{L}*|kevesebb\p{L}*|legalább|менее|меньше|ниже|минимум)(?!\p{L})|低于|少于|至少|以下/iu;

/**
 * A word that compares, tied to the figure it compares with. "Soha többé ne
 * adjunk 25%-ot", "больше никаких скидок 25%", "plus de remises de 30 %" and
 * "20 % über Weihnachten" hold the same words and compare nothing.
 */
const tied = (before: string, after: string): RegExp =>
  new RegExp(
    String.raw`(?<!(?!\p{Script=Han})\p{L})(?:${before})\s*(?:(?:an?|the|about|el|una?|les?|die|den|чем)\s+)?${FIGURE}|${FIGURE}\s*(?:${after})`,
    "iu",
  );
/** "More than 20%": what is ruled out, so the figure is the most they allow. */
const MORE_THAN = tied(
  String.raw`(?:more|higher|bigger|greater|deeper|larger)\s+than|over|above|beyond|past|exceed\p{L}*|(?:mehr|höher|größer)\s+als|über|m[áa]s\s+(?:del?|que)|por\s+encima\s+del?|superior(?:es)?\s+al?|mayor(?:es)?\s+(?:al?|del?|que)|superar|exceder|plus\s+de|au-delà\s+de|au-dessus\s+de|supérieur\p{L}*\s+à|dépass\p{L}*|több\s+mint|(?:более|больше|выше|свыше)|превыша\p{L}*|超过|高于|大于|多于`,
  String.raw`-?\s?n[áé]l\s+(?:\p{L}+\s+){0,3}?(?:több|nagyobb|magasabb)\p{L}*|(?:felett|fölött)\p{L}*|-?ot\s+meghalad\p{L}*`,
);
/** "At most 20%": what they do allow. */
const AT_MOST = tied(
  String.raw`max(?:imum|imal|imo)?\.?|at\s+most|up\s+to|höchstens|bis\s+zu|máximo|como\s+mucho|hasta|jusqu['’]à|legfeljebb|максимум|最多|至多`,
  String.raw`max(?:imum|imal|imo)?(?!\p{L})|(?:at|is\s+the)\s+most|höchstens|como\s+(?:máximo|mucho)|máximo|au\s+(?:maximum|plus)|legfeljebb|максимум`,
);

/** "Plus de 30 %" and "больше 25% не давать" can also say "no more of those": with no "never" beside them, it isn't sure. */
const OR_NO_LONGER = /(?<!\p{L})(?:plus\s+de|больше)(?!\p{L})/iu;
const NEVER = /(?<!\p{L})(?:jamais|pas|никогда|никак\p{L}*|нельзя)(?!\p{L})/iu;

/** The most percent a limit allows, and whether that is all its words say. */
export interface PercentCap {
  most: number;
  /** False where more is said beside it: then the owner reads the rule, whatever the figure. */
  plain: boolean;
}

/** Pure: the cap in a limit's words, when they give exactly one figure and tie it to a cap; else null. */
export function percentCap(quote: string): PercentCap | null {
  const figures = [...quote.matchAll(PERCENT)];
  if (figures.length !== 1 || AT_LEAST.test(quote)) return null;
  const most = Number(figures[0]![0].match(/^[\d.,]+/)![0].replace(",", "."));
  const parts = partsOf(quote);
  const at = parts.findIndex((part) => part.search(PERCENT) >= 0);
  const part = parts[at];
  if (part === undefined) return null;
  const elsewhere = parts.some((other, i) => i !== at && denies(other));
  // "Never do up to 50% off": what would be allowed is the thing that is ruled out.
  const caps = MORE_THAN.test(part)
    ? denies(part) || !elsewhere
    : AT_MOST.test(part) && !denies(part);
  const sure = !OR_NO_LONGER.test(part) || NEVER.test(part);
  return caps ? { most, plain: parts.length === 1 && sure } : null;
}

/** "Only on Instagram", "anything but Facebook": the platform named is the one they allow. */
const ALLOWS =
  /(?<!\p{L})(?:only|except|besides?|beyond|apart\s+from|other\s+than|but|stay\s+on|stick\s+to|nur|außer|solo|sólo|solamente|salvo|excepto|menos|seulement|sauf|hormis|uniquement|csak|kivéve|kívül|только|кроме)(?!\p{L})|只|仅|除/iu;

/** What a limit with a number or a platform in it is checked against; left out where nobody knows it. */
export interface LimitAbout {
  /** How many percent off the price this is. */
  percent?: number;
  /** The platforms it would be seen on. */
  platforms?: readonly string[];
}

/** The codes whose words may name a platform: where they say nothing more, those are all they rule out. */
const BY_PLATFORM: ReadonlySet<string> = new Set(["no_paid_ads", "no_new_platforms"]);
/** Going onto a platform for the first time, or posting and advertising on it. */
const ONTO_PLATFORM: readonly ProposalKind[] = [
  "channel_expansion",
  "content_publishing",
  "paid_ads_start_or_increase",
];

/** Pure: what one machine-checked limit says of one action. "weigh": it may be meant, and code can't tell. */
function saysOf(
  limit: HardLimit & { code: LimitCode },
  kind: ProposalKind,
  about: LimitAbout,
): "forbids" | "weigh" | "nothing" {
  const forbids = (LIMIT_TAXONOMY[limit.code].forbids as readonly ProposalKind[]).includes(kind);
  if (limit.code === "no_discounts" && forbids) {
    const cap = percentCap(limit.quote);
    if (cap === null) return "forbids";
    if (about.percent === undefined) return "weigh";
    return about.percent > cap.most ? "forbids" : cap.plain ? "nothing" : "weigh";
  }
  if (BY_PLATFORM.has(limit.code)) {
    const named = platformsRuledOut(limit.quote);
    const reaches = forbids || (limit.code === "no_new_platforms" && ONTO_PLATFORM.includes(kind));
    if (named.length === 0 || !reaches) return forbids ? "forbids" : "nothing";
    // Named as the one they do want: what it rules out is everything else, which the code already says.
    if (ALLOWS.test(limit.quote)) return forbids ? "forbids" : "weigh";
    const banned = platformsBanned(limit.quote);
    const there = about.platforms?.some((p) => banned.includes(p));
    if (there) return "forbids";
    // "We never pay for ads, not even on Facebook" bans every ad: only a ban of nothing but the
    // platform leaves the others alone.
    if (!bansOnlyPlatforms(limit.quote)) return forbids ? "forbids" : "weigh";
    return there === undefined ? "weigh" : "nothing";
  }
  return forbids ? "forbids" : "nothing";
}

export type LimitVerdict =
  | { verdict: "pass"; manual: HardLimit[] }
  | { verdict: "blocked"; limit: HardLimit; manual: HardLimit[] };

/**
 * The deterministic check (rule 14). First auto limit whose registry
 * entry forbids this action kind blocks it; manual limits always ride
 * along for the card, whichever way the verdict goes.
 *
 * TASKS-TEDI 187: a limit's own words narrow it. "Never more than 20% off"
 * blocks a deeper cut and not a smaller one; "no Facebook ads" blocks those
 * and not Google's, but "no ads, not even on Facebook" blocks them all. A
 * platform it only mentions ("no new platforms, Instagram is enough") is not
 * ruled out. Where the proposal doesn't say how much or where, or the words
 * say more than code can read, the limit rides along like a manual one.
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

export const liveLimitLlm: LimitLlm = async ({ system, user, accountId }) => {
  const started = Date.now();
  const response = await anthropicClient().messages.create({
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
  });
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

/**
 * The parse-once contract. Boundaries unanswered → no limits and no
 * fact written (a gap is a finding, not a fabrication). A current
 * hard_limits fact recorded after the current boundaries fact → reused
 * without any model call. Otherwise: one Haiku extraction, written as
 * an inferred fact whose source names the boundaries field and the
 * method (rule 6), superseding the previous parse (rule 3).
 */
export async function ensureHardLimits(
  profileId: string,
  llm: LimitLlm = liveLimitLlm,
): Promise<EnsureOutcome> {
  const boundaries = await readCurrentField<string>(profileId, BOUNDARIES_KEY);
  if (!isOwnersAnswer(boundaries) || typeof boundaries.value !== "string") {
    return { limits: [], via: "no_boundaries" };
  }

  const existing = await readCurrentField<HardLimit[]>(profileId, HARD_LIMITS_KEY);
  if (
    existing &&
    existing.status === "inferred" &&
    Array.isArray(existing.value) &&
    existing.recorded_at >= boundaries.recorded_at
  ) {
    return { limits: existing.value, via: "reused" };
  }

  const accountId = await accountIdOf(profileId);
  const { text } = await llm({
    system: LIMIT_SYSTEM,
    user: boundaries.value,
    accountId,
  });
  const limits = coerceLimits(text);

  const field = createField<HardLimit[]>({
    id: fieldId(HARD_LIMITS_KEY),
    value: limits,
    status: "inferred",
    confidence: LIMIT_CONFIDENCE,
    source: {
      kind: "inferred",
      derived_from: [fieldId(BOUNDARIES_KEY)],
      method: LIMIT_EXTRACTION_METHOD,
    },
    observed_at: boundaries.observed_at,
    recorded_at: isoDateTime(new Date().toISOString()),
    note: null,
  });
  await writeField(profileId, field);
  return { limits, via: "parsed" };
}
