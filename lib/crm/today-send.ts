// The owner's yes to today's list (TASKS-TEDI 125), carried out by the
// campaign path that was already there, never a second one: a proposal per
// message, approved under the person who said yes, the exact email approved
// by its sha256, and the campaign sender through the engine. So the stop,
// the watch, the owner's hard limits, consent at the moment of sending, the
// daily cap and the unsubscribe link all hold here unchanged.
//
// What is checked here first, because it would otherwise leave approved
// emails waiting for a gate the owner can't see:
//   · each person is still on the list, for the same reason
//   · the message is the one they were shown
//   · nothing is holding campaign email back

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { contentItems } from "../../db/schema";
import { careState } from "../care/day-zero";
import type { ExecutionProvider } from "../execution/providers/fixture";
import { sha256 } from "../execution/providers/email-campaign";
import type { ProposalRow } from "../proposals/service";
import { approveProposal, createProposal } from "../proposals/service";
import type { LimitLlm } from "../proposals/hard-limits";
import { checkHardLimits, ensureHardLimits } from "../proposals/hard-limits";
import type { ScenarioBlock } from "../diagnosis/recommendations";
import type { LawReviewVerdict } from "./law-review";
import type { CampaignReviewLookup, Gate } from "./campaign-send";
import {
  GATE_WORDS,
  approveCampaignEmail,
  campaignCounts,
  campaignGates,
  sendCampaignNow,
} from "./campaign-send";
import { outboundPosture } from "./contacts";
import { authorize } from "../ladder/ladder";
import { SEGMENT_KIND, SEGMENT_MODULE, SEGMENT_PROPOSAL_EXPIRY_DAYS } from "./segment-proposals";
import type { TodayReason } from "./rhythm";
import { TODAY_REASONS } from "./rhythm";
import { peopleToday, todaySegment } from "./today";
import {
  MESSAGE_DISCLOSURE,
  answered,
  liveMessages,
  messageFrame,
  shownHash,
  wholeEmail,
} from "./today-messages";
import { POSTAL_ADDRESS_KEY, campaignCompliance } from "./campaign-draft";
import { BUSINESS_NAME_KEY } from "./support-settings";
import { COUNTRY_KEY } from "../hours/timezone";
import type { AppLocale } from "../i18n/locales";
import type { Tr } from "../i18n/tr";
import { customersEnglish } from "./words";

export interface TodayPick {
  contact_id: string;
  reason: TodayReason;
  /** The message they were shown for it, and the whole email as it stood on the screen (shownHash). */
  message_id: string;
  shown: string;
}

export class TodayError extends Error {
  constructor(
    readonly code: "nobody" | "changed" | "limit" | "gate" | "gaps",
    /** The owner's own limit, or the gate, in words. */
    readonly words: string | null = null,
    readonly status = 409,
    readonly gate: Gate | null = null,
  ) {
    super(`today's list refused: ${code}`);
    this.name = "TodayError";
  }
}

interface GateChecks {
  lawReview?: () => Promise<LawReviewVerdict>;
  campaignReview?: CampaignReviewLookup;
}

/** What holds campaign email back now, before anything is approved. The first is the one to say. */
export async function todayGates(
  who: { profileId: string; accountId: string },
  checks: GateChecks = {},
): Promise<Gate[]> {
  // Asked of a campaign that isn't there yet: only the draft's own gates depend on it.
  const none = {
    id: randomUUID(),
    profile_id: who.profileId,
    reversibility: { level: "hard" },
  } as unknown as ProposalRow;
  // The first campaign's review needs a campaign to read, so it holds the send
  // after the yes (where the operator finds it), never the yes.
  const gates = (await campaignGates(none, who.accountId, checks)).filter(
    (g) => g.code !== "no_draft" && g.code !== "first_campaign_unreviewed",
  );
  const care = await careState(who.profileId);
  if (
    care?.watch_ends_at &&
    new Date().toISOString() < care.watch_ends_at &&
    !gates.some((g) => g.code === "watching")
  ) {
    gates.push({ code: "watching", words: GATE_WORDS.watching });
  }
  if (!gates.some((g) => g.code === "stopped") && (await stateOf(who.profileId)) === "BLOCKED") {
    gates.push({ code: "ladder_off", words: GATE_WORDS.ladder_off });
  }
  return gates;
}

const stateOf = async (profileId: string) => (await authorize(profileId, "email_campaign")).state;

/** While this kind of work is at "Suggests", a yes is recorded and nothing goes out (v1 spec §4). */
export const onlySuggests = async (profileId: string): Promise<boolean> =>
  (await stateOf(profileId)) === "SHADOW";

/** What the email still needs by law before it can go, in words; empty when it is complete. */
export async function todayGaps(profileId: string, tr?: Tr, locale?: AppLocale) {
  const [senderName, postalAddress, businessCountry] = await Promise.all([
    answered(profileId, BUSINESS_NAME_KEY),
    answered(profileId, POSTAL_ADDRESS_KEY),
    answered(profileId, COUNTRY_KEY),
  ]);
  const c = campaignCompliance({ businessCountry, senderName, postalAddress }, tr, locale);
  return { gaps: c.gaps, ask: c.ask };
}

export interface TodayOutcome {
  /** People whose email went out, or was handed over. */
  sent: number;
  /** Asked for, but no longer on the list when it was read again. */
  left_out: number;
  /** A send that stopped, in the engine's words; the campaign card carries on from there. */
  held: string | null;
  /** The yes was recorded and nothing sent: Lex only suggests this kind of work so far. */
  suggested: boolean;
}

export async function sendToday(args: {
  profileId: string;
  accountId: string;
  userId: string;
  picks: readonly TodayPick[];
  now?: Date;
  limitLlm?: LimitLlm;
  checks?: GateChecks;
  provider?: ExecutionProvider;
  sleep?: (ms: number) => Promise<void>;
}): Promise<TodayOutcome> {
  const now = args.now ?? new Date();
  const [gate] = await todayGates(args, args.checks);
  if (gate) throw new TodayError("gate", gate.words, 409, gate);
  if ((await todayGaps(args.profileId)).gaps.length > 0) throw new TodayError("gaps");
  const { limits } = await ensureHardLimits(args.profileId, args.limitLlm);
  const limit = checkHardLimits(limits, SEGMENT_KIND);
  if (limit.verdict === "blocked") throw new TodayError("limit", limit.limit.quote);

  // One press at a time per business: the second finds the first one's people already promised.
  const approved = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`customers-today:${args.profileId}`}))`,
    );
    const [list, messages, frame, posture] = await Promise.all([
      peopleToday(args, now),
      liveMessages(args.profileId),
      messageFrame(args.profileId),
      outboundPosture(args.profileId),
    ]);
    const on = new Map(list.people.map((p) => [p.contact_id, p.why.reason]));
    const wanted = args.picks.filter((p) => on.get(p.contact_id) === p.reason);
    if (wanted.length === 0) throw new TodayError("nobody");
    const groups = TODAY_REASONS.flatMap((reason) => {
      const ids = [...new Set(wanted.filter((p) => p.reason === reason).map((p) => p.contact_id))];
      if (ids.length === 0) return [];
      const message = messages.find((m) => m.reason === reason);
      if (!message) throw new TodayError("changed");
      // The greeting and the footer count too: a new address since is an email nobody read.
      const body = wholeEmail(message, frame);
      const is = shownHash(message.subject, body);
      if (
        wanted.some((p) => p.reason === reason && (p.message_id !== message.id || p.shown !== is))
      )
        throw new TodayError("changed");
      return [{ reason, ids, message, body }];
    });
    const w = customersEnglish();
    const out: { id: string; subject: string; body: string; people: number }[] = [];
    for (const g of groups) {
      const statement = (s: string) => ({
        statement: s,
        profit_delta_monthly: null,
        formula: null,
      });
      const proposal = await createProposal(
        {
          profile_id: args.profileId,
          module: SEGMENT_MODULE,
          originating_finding: `crm:${todaySegment(g.reason)}:${list.day}:${randomUUID().slice(0, 8)}`,
          action: {
            kind: SEGMENT_KIND,
            summary: w(`campaign.today.${g.reason}`, { count: g.ids.length }),
            detail: {
              segment: todaySegment(g.reason),
              label: w(`segment.label.today_${g.reason}`),
              contact_ids: g.ids,
              message_id: g.message.id,
              posture,
              manual_limits: limit.manual.map((l) => l.quote),
            },
          },
          scenario: {
            assumptions: [
              {
                statement: `${g.ids.length} recipients hold explicit consent and no suppression; checked again for each at send time`,
                value: null,
                source_field: null,
                sensitivity: "low",
              },
            ],
            base_case: {
              case: "base",
              ...statement("Some of them come back; the visits that follow are counted."),
            },
            downside_case: {
              case: "downside",
              ...statement(
                "Nobody answers, and a few unsubscribe (honoured immediately and permanently).",
              ),
            },
            upside_case: { case: "upside", ...statement("They keep coming.") },
            breakeven_condition: "not computed: what one visit brings is not known per customer",
          } as ScenarioBlock as never,
          reversibility: {
            level: "hard",
            if_you_change_your_mind: "Irreversible once sent: a sent email can't be recalled.",
          },
          expires_at: new Date(
            now.getTime() + SEGMENT_PROPOSAL_EXPIRY_DAYS * 86_400_000,
          ).toISOString(),
          blocked_by_limit: null,
        },
        tx,
      );
      const body = g.body;
      await tx.insert(contentItems).values({
        profile_id: args.profileId,
        proposal_id: proposal.id,
        kind: "email",
        channel_label: "email",
        scheduled_for: null,
        title: w(`segment.label.today_${g.reason}`),
        body,
        disclosure: MESSAGE_DISCLOSURE(),
        provenance: {
          ...(g.message.provenance as Record<string, unknown> | null),
          message_id: g.message.id,
          // A count, never a contact (rule 22).
          campaign: { segment: todaySegment(g.reason), recipients_at_proposal: g.ids.length },
        },
      });
      out.push({ id: proposal.id, subject: g.message.subject, body, people: g.ids.length });
    }
    return { out, left_out: args.picks.length - wanted.length };
  });

  const suggested = await onlySuggests(args.profileId);
  let sent = 0;
  let held: string | null = null;
  for (const c of approved.out) {
    await approveProposal({ proposalId: c.id, userId: args.userId, profileId: args.profileId });
    await approveCampaignEmail({
      profileId: args.profileId,
      proposalId: c.id,
      userId: args.userId,
      subject: c.subject,
      bodySha256: sha256(c.body),
      now,
    });
    const run = await sendCampaignNow({
      profileId: args.profileId,
      proposalId: c.id,
      ...(args.provider ? { provider: args.provider } : {}),
      ...(args.sleep ? { sleep: args.sleep } : {}),
    });

    sent += (await campaignCounts(c.id)).sent;
    if (run.result !== "sent") held ??= run.message;
  }
  console.log(
    JSON.stringify({
      event: "customers_today_sent",
      account_id: args.accountId,
      campaigns: approved.out.length,
      sent,
      left_out: approved.left_out,
      held: held !== null,
    }),
  );
  return { sent, left_out: approved.left_out, held, suggested };
}
