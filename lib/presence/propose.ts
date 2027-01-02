// Presence: proposing to build what a business lacks (TASKS-PRESENCE.md P-2).
//
// For each thing ./detect finds MISSING (never one it finds unknown), one
// proposal through the existing path, from a deterministic template: no model
// call. The kind is channel_expansion, the kind the content plan names for a
// new platform (lib/content/plan.ts), so the owner's standing rules apply as
// they are: "never expand onto platforms I've ruled out" blocks it, and the
// block is shown (rule 14). Three declines of the kind and it is not proposed
// again (P3-28). A proposal the owner declined is not proposed again either;
// one that expired unanswered may be.
//
// What approving does, said on the card (`sending`), and nothing more:
//
//   website  puts the exact page the proposal carries on the web at its
//            ScaleX address (P-4a, the owner 2026-11-23: "open and actually
//            working"), through the engine as presence_site.publish_site on
//            the next run, or at once from the Website page. Only proposed
//            once the page can be drafted (a name and what the business does).
//   meta     records the yes. The owner makes the Page and the Instagram
//            account on Meta's own forms with what ScaleX prepared (the guided
//            set-up, G-1 to G-4), then connects them for publishing. From
//            then on posts are planned and drafted, and each goes out on the
//            owner's yes, or within the limits they set at station 4.
//   tiktok   the same, on TikTok's own app.
//
// No account is created by ScaleX on any platform, and no platform password
// is asked for (specs/presence-v1.md). Nothing runs while the business is
// not yet in care.

import { and, desc, eq } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, executions, proposals } from "../../db/schema";
import { careState } from "../care/day-zero";
import type { ScenarioBlock, ScenarioOutcome } from "../diagnosis/recommendations";
import type { LimitLlm } from "../proposals/hard-limits";
import {
  aboutOf,
  checkHardLimits,
  ensureHardLimits,
  limitCaption,
  liveLimitLlm,
} from "../proposals/hard-limits";
import type { ProposalRow } from "../proposals/service";
import { createProposal } from "../proposals/service";
import { suppressedKinds } from "../trust/suppression";
import type { PresenceState, PresenceTarget } from "./detect";
import { detectPresence, missingTargets, presenceRef } from "./detect";
import { loadPresenceFacts, loadSiteFacts } from "./load";
import type { AppLocale } from "../i18n/locales";
import { pageFor, SITE_PATH } from "./publish";
import { draftSite } from "./site";

export const PRESENCE_MODULE = "presence";
export const PRESENCE_KIND = "channel_expansion" as const;
export const PRESENCE_EXPIRY_DAYS = 30;

/** Statuses after which the same proposal is not made again. Only `expired` lets it come back. */
const SETTLED = new Set([
  "pending",
  "approved",
  "executed",
  "blocked",
  "rejected",
  "changes_requested",
]);

export interface PresenceOutcome {
  created: ProposalRow[];
  blocked: ProposalRow[];
  skipped: { ref: string; reason: string }[];
  /** Set when nothing could be proposed at all, and why. */
  held: string | null;
}

/** The English words of one proposal (the queue shows a proposal's words as stored, like every module's). */
export function presenceWords(target: PresenceTarget): {
  summary: string;
  what: string;
  sending: string;
  steps: string[];
} {
  switch (target) {
    case "website":
      return {
        summary: "Give the business a website: one page drafted from your answers",
        what: "A one-page website with your business's name, what it does, what you sell and at what price, when you're open and where, in your own words from the fact sheet, labelled as made with AI assistance.",
        sending:
          "Approving puts this exact page on the web at its ScaleX address, on the next run or at once from the Website page. It costs nothing and needs no domain. I change no word of it without a new yes, and you can take it down at any time.",
        steps: [
          "I drafted the page from your fact sheet: this is exactly what goes up.",
          "Approve it, and it goes live at its ScaleX address.",
          "Change a fact later and I propose the updated page; take it down whenever you like.",
        ],
      };
    case "meta":
      return {
        summary: "Set up a Facebook Page and Instagram for the business",
        what: "A Facebook Page and a professional Instagram account, ready for marketing. Meta lets only you create them, so I prepare what to type, from your fact sheet, and take over the posting once you connect them.",
        sending:
          "Approving records your yes. I don't create any account and never ask for a password: you make the Page and the Instagram account on Meta's own forms with what I prepared, then connect them on Connected platforms. After that I plan and draft posts; each goes out on your yes, or within the limits you set if you let me post on my own.",
        steps: [
          "Open the guided set-up on Connected platforms: the name, the bio and the @name are ready to copy.",
          "Create the Page on Facebook, make the Instagram account professional and connect it to the Page.",
          "Give ScaleX publishing access on Connected platforms; posts are planned from then on.",
        ],
      };
    case "tiktok":
      return {
        summary: "Set up a TikTok account for the business",
        what: "A TikTok account for short videos. TikTok lets only you create it, in its own app; once you connect it, I plan and draft the videos.",
        sending:
          "Approving records your yes. I don't create the account and never ask for a password: you make it in TikTok's app, then connect it on Connected platforms. After that I plan and draft videos; each goes out on your yes, or within the limits you set if you let me post on my own.",
        steps: [
          "Create the account in the TikTok app, with the name and bio from the guided set-up.",
          "Connect it for posting on Connected platforms.",
          "Videos are planned from then on; each needs your yes until you say otherwise.",
        ],
      };
  }
}

/** The basis of a missing place, as one English evidence line (the card's "why"). */
export function evidenceLine(s: PresenceState): string {
  const what = PLACE_WORD[s.kind];
  const quote = s.basis.quote ? `: "${s.basis.quote}"` : "";
  switch (s.basis.how) {
    case "physical_only":
      return `No ${what}: you said the business is physical only`;
    case "website_answer_no_address":
      return `No ${what}: your answer about the website names no web address${quote}`;
    case "website_answer_is_social":
      return `No ${what} of your own: the address you gave is a page on another platform${quote}`;
    case "social_answer_names_other":
      return `No ${what}: your answer about social accounts doesn't say you have one${quote}`;
    default:
      return `No ${what} on file`;
  }
}

const PLACE_WORD: Readonly<Record<PresenceState["kind"], string>> = {
  website: "website",
  facebook: "Facebook Page",
  instagram: "Instagram account",
  tiktok: "TikTok account",
};

function scenario(target: PresenceTarget, missing: readonly PresenceState[]): ScenarioBlock {
  const outcome = (c: "base" | "downside" | "upside", statement: string): ScenarioOutcome => ({
    case: c,
    statement,
    profit_delta_monthly: null,
    formula: null,
  });
  const place = target === "website" ? "the page" : "the account";
  return {
    assumptions: [
      ...missing.map((s) => ({
        statement: evidenceLine(s),
        value: null,
        source_field: s.basis.field.startsWith("connection:") ? null : s.basis.field,
        sensitivity: "low" as const,
      })),
      {
        statement: `how many customers find the business through ${place} is not known until it has been up a while; no figure is assumed`,
        value: null,
        source_field: null,
        sensitivity: "high" as const,
      },
    ],
    base_case: outcome("base", `People who look the business up find ${place} and what it sells.`),
    downside_case: outcome(
      "downside",
      target === "website"
        ? "Few people find it at first: the time spent checking the page is the cost."
        : "Few people follow at first: the time spent setting it up is the cost.",
    ),
    upside_case: outcome(
      "upside",
      target === "website"
        ? "Customers who search for the business find its prices and hours without calling."
        : "Posts reach people who already follow the business, at no cost per post.",
    ),
    breakeven_condition: "not applicable: nothing is spent; the cost is your time",
  };
}

/**
 * Propose what the business lacks: every missing target, or only `only`.
 * Idempotent: a target already proposed and not expired is skipped.
 */
export async function proposePresence(
  profileId: string,
  opts: { only?: PresenceTarget; now?: Date; limitLlm?: LimitLlm; locale?: AppLocale } = {},
): Promise<PresenceOutcome> {
  const now = opts.now ?? new Date();
  const out: PresenceOutcome = { created: [], blocked: [], skipped: [], held: null };
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return { ...out, held: "no such business" };
  if (!(await careState(profileId))) {
    return { ...out, held: "I propose once you've chosen how I work for you." };
  }

  const states = detectPresence(await loadPresenceFacts(profile.account_id, profileId));
  const targets = missingTargets(states).filter((t) => !opts.only || t.target === opts.only);
  if (targets.length === 0) return out;

  const silenced = (await suppressedKinds(profileId)).get(PRESENCE_KIND);
  const limits = (await ensureHardLimits(profileId, opts.limitLlm ?? liveLimitLlm)).limits;

  for (const { target, missing } of targets) {
    const ref = presenceRef(target);
    const [last] = await db
      .select({ id: proposals.id, status: proposals.status })
      .from(proposals)
      .where(and(eq(proposals.profile_id, profileId), eq(proposals.originating_finding, ref)))
      .orderBy(desc(proposals.created_at))
      .limit(1);
    // P-4a: a page the owner took down may be proposed again, drafted from the answers as they are now.
    const takenDown = last ? await wasTakenDown(last.id) : false;
    if (last && SETTLED.has(last.status) && !takenDown) {
      out.skipped.push({
        ref,
        reason: last.status === "rejected" ? "you declined this before" : "already proposed",
      });
      continue;
    }
    if (silenced) {
      out.skipped.push({
        ref,
        reason: `you've declined new platforms ${silenced.rejections} times: I've stopped proposing them`,
      });
      continue;
    }
    // The website proposal carries the exact page that goes up, in the owner's language.
    let site: Record<string, unknown> = { draft_only: true };
    if (target === "website") {
      const locale = opts.locale ?? "en";
      const draft = draftSite(await loadSiteFacts(profileId, locale));
      if (!draft.ready) {
        out.skipped.push({
          ref,
          reason: "the page needs the business's name and what it does first",
        });
        continue;
      }
      const page = pageFor(draft, profileId, locale);
      site = { site: page, address: `${SITE_PATH}${page.slug}`, execute_on_approval: true };
    }
    const words = presenceWords(target);
    const presence = { target, missing: missing.map((s) => ({ kind: s.kind, basis: s.basis })) };
    const verdict = checkHardLimits(
      limits,
      PRESENCE_KIND,
      aboutOf({ kind: PRESENCE_KIND, detail: { presence } }),
    );
    const row = await createProposal({
      profile_id: profileId,
      module: PRESENCE_MODULE,
      originating_finding: ref,
      action: {
        kind: PRESENCE_KIND,
        summary: words.summary,
        detail: {
          what: words.what,
          presence,
          steps: words.steps,
          ...site,
          sending: words.sending,
          manual_limits: verdict.manual.map((l) => l.quote),
        },
      },
      scenario: scenario(target, missing),
      reversibility: {
        level: "easy",
        if_you_change_your_mind:
          target === "website"
            ? "Take the page down from the Website page at any time; it is kept, and can go back up."
            : "The account is yours: you can stop ScaleX posting on Connected platforms, or delete the account on the platform.",
      },
      expires_at: new Date(now.getTime() + PRESENCE_EXPIRY_DAYS * 86_400_000).toISOString(),
      blocked_by_limit: verdict.verdict === "blocked" ? limitCaption(verdict.limit) : null,
    });
    (row.status === "blocked" ? out.blocked : out.created).push(row);
    console.log(
      JSON.stringify({
        event: "presence_proposal",
        account_id: profile.account_id,
        profile_id: profileId,
        ref,
        status: row.status,
      }),
    );
  }
  return out;
}

/** Whether this proposal's execution was undone (a page taken down). Reads only. */
async function wasTakenDown(proposalId: string): Promise<boolean> {
  const [row] = await db
    .select({ status: executions.status })
    .from(executions)
    .where(eq(executions.proposal_id, proposalId));
  return row?.status === "undone";
}

/** The latest presence proposal per target, for the screen: its id and status, or none. */
export async function presenceProposals(
  profileId: string,
): Promise<Partial<Record<PresenceTarget, { id: string; status: string; taken_down: boolean }>>> {
  const rows = await db
    .select({ id: proposals.id, status: proposals.status, ref: proposals.originating_finding })
    .from(proposals)
    .where(and(eq(proposals.profile_id, profileId), eq(proposals.module, PRESENCE_MODULE)))
    .orderBy(desc(proposals.created_at));
  const out: Partial<Record<PresenceTarget, { id: string; status: string; taken_down: boolean }>> =
    {};
  for (const r of rows) {
    const target = (r.ref ?? "").replace(/^presence:/, "") as PresenceTarget;
    if (!(target in out) && (target === "website" || target === "meta" || target === "tiktok")) {
      out[target] = { id: r.id, status: r.status, taken_down: await wasTakenDown(r.id) };
    }
  }
  return out;
}
