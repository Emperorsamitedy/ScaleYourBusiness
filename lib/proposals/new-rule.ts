// A proposal is checked against the owner's rules as they stood when it was
// made, and keeps which record of them that was (detail.rules_read). When the
// rules change, everything that waits or is approved is looked at once more
// (TASKS-TEDI 187): when the rule is saved, on the hourly run, at the yes, and
// right before anything runs. A rule that rules the action out blocks it; one
// only the owner can weigh goes onto the card, and an approved one waits for
// their yes again.

import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { db } from "../../db";
import {
  businessProfiles,
  contentItems,
  decisionLog,
  executions,
  fieldRecords,
  proposals,
  watchActivity,
} from "../../db/schema";
import type { reconcilePublishing } from "../content/publishing";
import { logSafeError } from "../core/log-safe";
import { PUBLISH_STALE_AFTER_MS } from "../execution/stale";
import { enqueuePush, schedulePushFlush } from "../push/flush";
import type { HardLimit, LimitLlm, ProposalKind, Rules } from "./hard-limits";
import {
  aboutOf,
  BOUNDARIES_KEY,
  checkHardLimits,
  currentRules,
  ensureHardLimits,
  limitCaption,
  RulesUnread,
} from "./hard-limits";
import { rulesToWeigh } from "./rules-to-weigh";
import type { ProposalAction, ProposalRow } from "./service";
import { hashProposalPayload } from "./service";

/** How long the owner has to say yes again; a post has until it is too late to go out. */
const ASK_AGAIN_MS = 3 * 86_400_000;

type ReadRules = Rules & { limits: HardLimit[] };
type Action = { kind: ProposalKind; summary?: string; detail?: Record<string, unknown> };

const isRead = (rules: Rules | null): rules is ReadRules => rules !== null && rules.limits !== null;
/** One rule as it stands, whole: its numbers and signs count, its capitals and full stop don't. */
const whole = (rule: string): string =>
  rule
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[.。]$/u, "");

/** Pure: the same action as it is proposed under these rules, and the rule that blocks it. */
export function underRules(
  action: ProposalAction,
  rules: Rules,
): { action: ProposalAction; blocked: HardLimit | null } {
  const detail = { ...(action.detail as Record<string, unknown> | undefined) };
  // Not read yet: looked at once it is.
  if (!isRead(rules))
    return { action: { ...action, detail: { ...detail, rules_read: null } }, blocked: null };
  const verdict = checkHardLimits(rules.limits, action.kind as ProposalKind, aboutOf(action));
  return {
    action: {
      ...action,
      detail: {
        ...detail,
        manual_limits: verdict.manual.map((l) => l.quote),
        rules_read: rules.id,
      },
    },
    blocked: verdict.verdict === "blocked" ? verdict.limit : null,
  };
}

/** Pure: whether these rules are news to this proposal. One from before rules_read goes by the clock. */
function unchecked(p: Pick<ProposalRow, "action" | "created_at">, rules: Rules): boolean {
  const detail = (p.action as Action).detail;
  return detail && "rules_read" in detail
    ? detail.rules_read !== rules.id
    : Date.parse(p.created_at) <= Date.parse(rules.recorded_at);
}

export interface Held {
  /** "shown": it waited for a first yes already, and the rule is on its card now. */
  kind: "blocked" | "waits" | "shown";
  /** What the owner is told, as "watchWords.log" words it; null where nothing they approved changed. */
  sentence: string | null;
}

/** What the owner is told. A run that began may have sent something: it never says nothing went out. */
export function told(
  title: string,
  rules: readonly string[],
  blocked: boolean,
  begun: boolean,
): string {
  const rule = rules.map((r) => r.trim().replace(/[.。]$/u, "")).join("” · “");
  const why = blocked
    ? `${title}: your rule “${rule}” rules this out`
    : `${title}: your rule “${rule}” wasn't on this when you said yes`;
  if (blocked) {
    return begun
      ? `${why}, so I stopped. Anything that had already gone out stays as it is.`
      : `${why}. I didn't do it.`;
  }
  return begun
    ? `${why}, so I stopped. Anything that had already gone out stays as it is; the rest waits for your yes again.`
    : `${why}. I didn't do it; it waits for your yes again.`;
}

/** A run that is going or has finished is the emergency stop's to hold, or the undo's: not this. */
async function begunAlready(proposalId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: executions.id })
    .from(executions)
    .where(and(eq(executions.proposal_id, proposalId), ne(executions.status, "failed")));
  return row !== undefined;
}

/**
 * One proposal against the rules as they are, in one transaction that holds it:
 * two looks at once can't both put it back. The proposal is locked first and
 * its post second, as an approval locks them. "on_its_way": a rule forbids a
 * post that the platform or the posting service already has.
 */
async function look(
  proposalId: string,
  rules: ReadRules,
  now: Date,
): Promise<Held | "on_its_way" | null> {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(proposals).where(eq(proposals.id, proposalId)).for("update");
    if (!p || (p.status !== "pending" && p.status !== "approved") || !unchecked(p, rules)) {
      return null;
    }
    const runs = await tx
      .select({ status: executions.status })
      .from(executions)
      .where(eq(executions.proposal_id, p.id));
    if (runs.some((r) => r.status !== "failed")) return null;

    const before = new Set(rulesToWeigh(p.action).map(whole));
    const { action, blocked } = underRules(p.action as ProposalAction, rules);
    const fresh = rulesToWeigh(action).filter((rule) => !before.has(whole(rule)));
    if (!blocked && fresh.length === 0) {
      await tx.update(proposals).set({ action }).where(eq(proposals.id, p.id));
      return null;
    }

    const detail = action.detail as Record<string, unknown>;
    const post =
      action.kind === "content_publishing" && typeof detail.item_id === "string"
        ? detail.item_id
        : null;
    if (post !== null) {
      const [item] = await tx
        .select({ status: contentItems.status })
        .from(contentItems)
        .where(eq(contentItems.id, post))
        .for("update");
      // It may be up already: that is read back, never asked again.
      if (item?.status === "publishing") return blocked ? "on_its_way" : null;
      if (item?.status === "published") return null;
    }

    const wasApproved = p.status === "approved";
    const kind: Held["kind"] = blocked ? "blocked" : wasApproved ? "waits" : "shown";
    // The time they chose stays: their next yes keeps it (service.ts, carriedSchedule).
    const due = Date.parse(p.execute_not_before ?? String(detail.publish_at));
    const until =
      post !== null
        ? Math.max(now.getTime(), due || 0) + PUBLISH_STALE_AFTER_MS
        : Math.max(now.getTime() + ASK_AGAIN_MS, Date.parse(p.expires_at));
    await tx
      .update(proposals)
      .set({
        action,
        ...(kind === "shown"
          ? {}
          : { decided_by: null, decided_at: null, approved_within_limits: false }),
        ...(blocked
          ? {
              status: "blocked" as const,
              blocked_by_limit: limitCaption(blocked),
              execute_not_before: null,
            }
          : {}),
        ...(kind === "waits"
          ? { status: "pending" as const, expires_at: new Date(until).toISOString() }
          : {}),
      })
      .where(eq(proposals.id, p.id));
    if (post !== null && kind !== "shown") {
      // A draft again, as an approval finds it, so the next yes covers the post as it is
      // then. Out of the queue when a rule blocks it, to be proposed again once it is gone.
      await tx
        .update(contentItems)
        .set({
          status: "drafted",
          publish_approved_sha256: null,
          paused_connection_id: null,
          last_error: null,
          ...(blocked ? { publish_proposal_id: null } : {}),
        })
        .where(
          and(
            eq(contentItems.id, post),
            eq(contentItems.publish_proposal_id, p.id),
            inArray(contentItems.status, ["drafted", "queued", "failed"]),
          ),
        );
    }
    // The approval's own entry stays in the log; this one says what became of it.
    await tx.insert(decisionLog).values({
      profile_id: p.profile_id,
      actor: "system",
      kind: "proposal",
      ref_id: p.id,
      payload_hash: hashProposalPayload("proposal", {
        proposal_id: p.id,
        profile_id: p.profile_id,
        status: kind === "blocked" ? "blocked" : "pending",
        detail: {
          action,
          rules_read: rules.id,
          was: { status: p.status, decided_by: p.decided_by, decided_at: p.decided_at },
        },
      }),
    });
    if (kind === "shown") return { kind, sentence: null };
    const sentence = told(
      (action.summary ?? "").trim().replace(/[.。]$/u, ""),
      blocked ? [blocked.quote] : fresh,
      blocked !== null,
      runs.length > 0,
    );
    await tx.insert(watchActivity).values({
      profile_id: p.profile_id,
      kind: "held_by_rule",
      detail: sentence,
      meta: { proposal_id: p.id, approved_by: p.decided_by, approved_at: p.decided_at },
    });
    if (kind === "waits") await enqueuePush(tx, { ...p, status: "pending" });
    return { kind, sentence };
  });
}

type Through = NonNullable<Parameters<typeof reconcilePublishing>[0]>["serviceProviders"];

async function lookAt(
  p: ProposalRow,
  rules: ReadRules,
  now: Date,
  /** Tests: the posting service a waiting post is taken back from. */
  through?: Through,
): Promise<Held | null> {
  let held = await look(p.id, rules, now);
  if (held === "on_its_way") {
    // Waiting at the posting service, it can still come back; on the platform it can't.
    const { reconcilePublishing: readBack } = await import("../content/publishing");
    const itemId = (p.action as Action).detail?.item_id as string;
    await readBack({
      profileId: p.profile_id,
      service: "all",
      takeBack: true,
      itemId,
      now: () => now,
      ...(through ? { serviceProviders: through } : {}),
    });
    held = await look(p.id, rules, now);
    if (held === "on_its_way") return null;
  }
  if (held === null) return null;
  const [owner] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, p.profile_id));
  console.log(
    JSON.stringify({
      event: "held_by_rule",
      account_id: owner?.account_id ?? null,
      proposal_id: p.id,
      held: held.kind,
    }),
  );
  if (held.kind === "waits") schedulePushFlush(p.profile_id);
  return held;
}

/** The rules, read if they weren't yet. Throws while they can't be. */
async function readRules(profileId: string, limitLlm?: LimitLlm): Promise<ReadRules | null> {
  let rules = await currentRules(profileId);
  if (rules !== null && rules.limits === null) {
    await ensureHardLimits(profileId, limitLlm);
    rules = await currentRules(profileId);
    if (rules !== null && rules.limits === null) throw new RulesUnread();
  }
  return isRead(rules) ? rules : null;
}

/** Right before it runs: the owner's sentence when a rule holds it back; null when none does. */
export async function heldByNewRule(
  p: ProposalRow,
  now: Date,
  limitLlm?: LimitLlm,
): Promise<string | null> {
  const typed = await currentRules(p.profile_id);
  if (typed === null || !unchecked(p, typed) || (await begunAlready(p.id))) return null;
  const rules = await readRules(p.profile_id, limitLlm);
  return rules === null ? null : ((await lookAt(p, rules, now))?.sentence ?? null);
}

/** At the owner's yes: whether a rule they haven't seen on it has just been put there. Calls no model. */
export async function unseenAtYes(
  proposalId: string,
  profileId: string | undefined,
  now: Date,
): Promise<Held["kind"] | null> {
  const [p] = await db.select().from(proposals).where(eq(proposals.id, proposalId));
  if (!p || p.status !== "pending" || (profileId && p.profile_id !== profileId)) return null;
  const rules = await currentRules(p.profile_id);
  if (!isRead(rules) || !unchecked(p, rules)) return null;
  return (await lookAt(p, rules, now))?.kind ?? null;
}

/**
 * Everything waiting or approved that the rules in force are news to, for one
 * business or all. An approval counts while it is still to run: one with a
 * time, that the runner knows how to do. Never throws for one business, and a
 * reading that fails is the run's last: the next run goes on.
 */
export async function lookAtRules(
  opts: { profileId?: string; now?: Date; limitLlm?: LimitLlm; through?: Through } = {},
): Promise<number> {
  const now = opts.now ?? new Date();
  const detail = sql`${proposals.action}->'detail'`;
  const rows = await db
    .select({ proposal: proposals, account_id: businessProfiles.account_id })
    .from(proposals)
    .innerJoin(businessProfiles, eq(businessProfiles.id, proposals.profile_id))
    .innerJoin(
      fieldRecords,
      and(
        eq(fieldRecords.profile_id, proposals.profile_id),
        eq(fieldRecords.field_key, BOUNDARIES_KEY),
        isNull(fieldRecords.superseded_at),
      ),
    )
    .leftJoin(executions, eq(executions.proposal_id, proposals.id))
    .where(
      and(
        opts.profileId ? eq(proposals.profile_id, opts.profileId) : undefined,
        or(
          eq(proposals.status, "pending"),
          and(
            eq(proposals.status, "approved"),
            isNotNull(proposals.execute_not_before),
            or(
              isNull(executions.id),
              and(
                eq(executions.status, "failed"),
                // Held for a later run, or handed to the posting service and not out yet.
                or(
                  isNotNull(executions.held_for),
                  sql`EXISTS (SELECT 1 FROM ${contentItems} ci WHERE ci.publish_proposal_id = ${proposals.id} AND ci.status = 'publishing')`,
                ),
              ),
            ),
          ),
        ),
        sql`${detail}->>'rules_read' IS DISTINCT FROM ${fieldRecords.id}::text`,
        sql`(jsonb_exists(${detail}, 'rules_read') OR ${proposals.created_at} <= ${fieldRecords.recorded_at})`,
      ),
    )
    .orderBy(proposals.profile_id, proposals.created_at);

  const byBusiness = new Map<string, typeof rows>();
  for (const row of rows) {
    const id = row.proposal.profile_id;
    byBusiness.set(id, [...(byBusiness.get(id) ?? []), row]);
  }
  let held = 0;
  let down = false;
  for (const [profileId, mine] of byBusiness) {
    try {
      const typed = await currentRules(profileId);
      if (down && !isRead(typed)) continue;
      const rules = await readRules(profileId, opts.limitLlm);
      if (rules === null) continue;
      const { isRouted } = await import("../execution/due");
      for (const { proposal } of mine) {
        if (proposal.status === "approved" && !(await isRouted(proposal))) continue;
        if ((await lookAt(proposal, rules, now, opts.through)) !== null) held += 1;
      }
    } catch (error) {
      if (!(error instanceof RulesUnread)) down = true;
      console.error(
        JSON.stringify({
          event: "rules_look_failed",
          account_id: mine[0]?.account_id ?? null,
          profile_id: profileId,
          ...logSafeError(error),
        }),
      );
    }
  }
  return held;
}

/** After the response that saved the rules. Outside a request (a script, a test) the hourly run does it. */
export function lookAtRulesSoon(profileId: string): void {
  try {
    after(() => lookAtRules({ profileId }));
  } catch {
    /* not inside a request */
  }
}

/** Whether a rule plainly forbids doing this now, asked before an undo that does it. The rule's words, or null. */
export async function ruleAgainst(
  profileId: string,
  action: { kind: ProposalKind; detail?: unknown },
  limitLlm?: LimitLlm,
): Promise<string | null> {
  const rules = await readRules(profileId, limitLlm);
  if (rules === null) return null;
  const verdict = checkHardLimits(rules.limits, action.kind, aboutOf(action));
  return verdict.verdict === "blocked" ? verdict.limit.quote : null;
}
