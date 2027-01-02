// A rule typed after a proposal was made (TASKS-TEDI 187): the yes, or the
// station-4 limits, never saw it. The engine asks here before anything runs. One
// that rules the action out blocks the proposal; one only the owner can weigh
// goes onto the card and waits for their yes. What the card already showed, or
// was already in their words when it was made, goes out as approved.

import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "../../db";
import { contentItems, executions, proposals, watchActivity } from "../../db/schema";
import { META_PLATFORMS } from "../ads/proposals";
import { PUBLISH_STALE_AFTER_MS } from "../execution/stale";
import { readFieldHistory } from "../profile/field-store";
import type { LimitLlm, ProposalKind } from "./hard-limits";
import { BOUNDARIES_KEY, checkHardLimits, ensureHardLimits, limitCaption } from "./hard-limits";
import { rulesToWeigh } from "./rules-to-weigh";
import type { ProposalRow } from "./service";

/** How long the owner has to say yes again; a post's own limit is when it is too late to go out. */
const ASK_AGAIN_MS = 3 * 86_400_000;
const flat = (v: unknown): string =>
  typeof v === "string"
    ? v
        .toLowerCase()
        .replace(/[\s\p{P}]+/gu, " ")
        .trim()
    : "";

/** Pure: how many percent a price cut takes off, from the two prices on its card; undefined where it has none. */
export function cutPercent(action: {
  kind: string;
  detail?: Record<string, unknown>;
}): number | undefined {
  if (action.kind !== "discount_or_promotion") return undefined;
  const minor = (price: unknown) => (price as { amount_minor?: unknown } | null)?.amount_minor;
  const [before, after] = [minor(action.detail?.before), minor(action.detail?.after)];
  if (typeof before !== "number" || typeof after !== "number" || before <= 0) return undefined;
  // A tenth: prices are whole cents, so a 20% cut of an odd price is not 20 exactly.
  return Math.round(((before - after) / before) * 1_000) / 10;
}

/** The owner's sentence when a rule newer than the proposal holds it back; null when none does. */
export async function heldByNewRule(
  p: ProposalRow,
  now: Date,
  limitLlm?: LimitLlm,
): Promise<string | null> {
  const at = (when: string) => Date.parse(when);
  const said = await readFieldHistory<unknown>(p.profile_id, BOUNDARIES_KEY);
  const current = said.find((r) => r.superseded_at === null);
  if (!current || at(current.field.recorded_at) <= at(p.created_at)) return null;
  // One that runs or ran is the emergency stop's to hold, not this.
  const [begun] = await db
    .select({ id: executions.id })
    .from(executions)
    .where(and(eq(executions.proposal_id, p.id), ne(executions.status, "failed")));
  if (begun) return null;

  const before = said.filter((r) => at(r.field.recorded_at) <= at(p.created_at)).at(-1);
  const shown = [flat(before?.field.value), ...rulesToWeigh(p.action).map(flat)];
  const { limits } = await ensureHardLimits(p.profile_id, limitLlm);
  const fresh = limits.filter((l) => !shown.some((words) => words.includes(flat(l.quote))));
  const action = p.action as { kind: ProposalKind; detail?: Record<string, unknown> };
  const on = action.detail?.platform;
  const ad = action.kind.startsWith("paid_ads");
  const percent = cutPercent(action);
  const verdict = checkHardLimits(fresh, action.kind, {
    ...(percent === undefined ? {} : { percent }),
    ...(typeof on === "string" ? { platforms: [on] } : ad ? { platforms: META_PLATFORMS } : {}),
  });
  const blocked = verdict.verdict === "blocked" ? verdict.limit : null;
  const weigh = verdict.manual.map((l) => l.quote);
  if (!blocked && weigh.length === 0) return null;

  const quoted = (blocked ? [blocked.quote] : weigh)
    .map((q) => q.replace(/[.。]$/u, ""))
    .join("” · “");
  const sentence = blocked
    ? `You set a rule after this was proposed: “${quoted}”. It rules this out, so nothing was sent.`
    : `You set a rule after this was proposed: “${quoted}”. Nothing was sent; it waits for your yes.`;
  const itemId = action.detail?.item_id;
  const post = action.kind === "content_publishing" && typeof itemId === "string" ? itemId : null;
  const until = now.getTime() + (post ? PUBLISH_STALE_AFTER_MS : ASK_AGAIN_MS);
  return db.transaction(async (tx) => {
    if (post) {
      const [item] = await tx
        .select({ status: contentItems.status })
        .from(contentItems)
        .where(eq(contentItems.id, post))
        .for("update");
      // It may be up already: that is read back, never asked again.
      if (item?.status === "publishing" || item?.status === "published") return null;
    }
    const [row] = await tx
      .update(proposals)
      .set({
        action: {
          ...action,
          detail: { ...action.detail, manual_limits: [...rulesToWeigh(p.action), ...weigh] },
        },
        ...(blocked
          ? { status: "blocked" as const, blocked_by_limit: limitCaption(blocked) }
          : { status: "pending" as const }),
        decided_by: null,
        decided_at: null,
        approved_within_limits: false,
        execute_not_before: null,
        expires_at: new Date(Math.max(until, at(p.expires_at))).toISOString(),
      })
      .where(and(eq(proposals.id, p.id), eq(proposals.status, p.status)))
      .returning({ id: proposals.id });
    if (!row) return null;
    if (post) {
      // A draft again, as an approval finds it, so the next yes covers the post as it is then.
      await tx
        .update(contentItems)
        .set({
          status: "drafted",
          publish_approved_sha256: null,
          paused_connection_id: null,
          last_error: null,
        })
        .where(and(eq(contentItems.id, post), inArray(contentItems.status, ["queued", "failed"])));
    }
    await tx.insert(watchActivity).values({
      profile_id: p.profile_id,
      kind: "held_by_rule",
      detail: sentence,
      meta: { proposal_id: p.id },
    });
    return sentence;
  });
}
