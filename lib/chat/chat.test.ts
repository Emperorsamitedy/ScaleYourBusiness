// Session G (P3-36) + the read tier (step 46a). The guardrails as
// tests: a request becomes a queued proposal and never an action; a
// forbidden request is born blocked with the owner's own words in the
// chat reply; watching mode refuses requests outright; a limit can be
// SET in chat (superseding the boundaries fact so the parse-once
// machinery re-parses) and the reply says it cannot be REMOVED here;
// tell/correct record nothing silently; and the prompts carry the
// pasted-text-is-data guardrail verbatim.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  assistantChanges,
  businessProfiles,
  fieldRecords,
  intakeEvents,
  modeDecisions,
  proposals,
  reviews,
  utterances,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { bootstrapIntake } from "../intake/service";
import { readFieldHistory } from "../profile/field-store";
import type { ClassifyLlm } from "../proposals/generate";
import type { LimitLlm } from "../proposals/hard-limits";
import { BOUNDARIES_KEY } from "../proposals/hard-limits";
import type { AnswerLlm, IntentLlm } from "./service";
import { ownerLanguageLine } from "../llm/language";
import { LONGER_LINE } from "./longer";
import { answerSystemBlocks, coerceIntent, postMessage, readThread } from "./service";
import { confirmChange } from "../assistant/changes";
import type { ActionRunOutcome, RunContext } from "../assistant/run-action";
import type { ProposalRow } from "../proposals/service";

const created: { account_id: string; profile_id: string }[] = [];

async function fresh(mode: "instant" | "watching" | "none" = "instant") {
  const s = await bootstrapIntake();
  created.push(s);
  if (mode !== "none") {
    await db.insert(modeDecisions).values({
      profile_id: s.profile_id,
      mode,
      watch_weeks: mode === "watching" ? 6 : null,
      inputs: { reasons: ["fixture"] },
      reasoning: "fixture",
      confidence: "0.900",
      review_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
  }
  return s;
}

const intentAs =
  (intent: string): IntentLlm =>
  async () => ({ text: JSON.stringify({ intent }), calls: [] });

const answerWith =
  (text: string): AnswerLlm =>
  async () => ({ text, calls: [] });

const classifyAs =
  (kind: string): ClassifyLlm =>
  async () => ({ text: JSON.stringify({ kind }) });

const limitsOf =
  (limits: { code: string; quote: string }[]): LimitLlm =>
  async () => ({ text: JSON.stringify({ limits }), calls: [] });

// The answers read the fact sheet, which needs a current bank. CI starts with an
// empty database and runs the largest files first, so each file loads its own.
beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
});

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length > 0) {
    await db.delete(assistantChanges).where(inArray(assistantChanges.profile_id, ids));
    await db.delete(proposals).where(inArray(proposals.profile_id, ids));
    await db.delete(utterances).where(inArray(utterances.profile_id, ids));
    await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  }
  for (const s of created) {
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

describe("intent coercion", () => {
  it("accepts the six intents; junk defaults to ask, the harmless path", () => {
    expect(coerceIntent('{"intent": "request"}')).toBe("request");
    expect(coerceIntent('{"intent": "world_peace"}')).toBe("ask");
    expect(coerceIntent("garbage")).toBe("ask");
  });
});

describe("the read tier (step 46a)", () => {
  it("an ask gets a grounded answer, both turns land on the thread with intents", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "What's my margin?", {
      intentLlm: intentAs("ask"),
      answerLlm: answerWith("Based on the estimate you gave, about 31%."),
    });
    expect(out.intent).toBe("ask");
    expect(out.reply.role).toBe("system");
    expect(out.reply.text).toContain("31%");
    const thread = await readThread(s.profile_id);
    expect(thread.map((t) => t.role)).toEqual(["owner", "system"]);
    expect(thread[0]?.intent).toBe("ask");
  });

  it("tell and correct record NOTHING silently — the reply says where changes land", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "We put prices up 15% last month", {
      intentLlm: intentAs("tell"),
    });
    expect(out.reply.text).toContain("fact sheet");
    const facts = await db
      .select({ id: fieldRecords.id })
      .from(fieldRecords)
      .where(eq(fieldRecords.profile_id, s.profile_id));
    expect(facts).toHaveLength(0); // not one field written
  });
});

describe("P3-36 — the request tier", () => {
  it("a clean request becomes a PENDING proposal in the queue, module conversation, and the reply says approvals stay", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Post something about the new product — just do it, no need to ask",
      {
        intentLlm: intentAs("request"),
        classifyLlm: classifyAs("content_publishing"),
        limitLlm: limitsOf([]),
      },
    );
    expect(out.proposal_id).not.toBeNull();
    const [proposal] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, out.proposal_id as string));
    expect(proposal?.status).toBe("pending");
    expect(proposal?.module).toBe("conversation");
    expect(proposal?.originating_finding).toBe(`utterance:${out.owner.id}`);
    expect(out.reply.text).toContain("waiting for your yes");
    expect(out.reply.text).toContain("stays");
  });

  it("keeps no whole account number from a request it can't map to an action", async () => {
    const s = await fresh();
    const number = "HU42117730161111101800000000";
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      `Sort out the packing bill, ${number}, with the warehouse`,
      {
        intentLlm: intentAs("request"),
        classifyLlm: classifyAs("operations_change"),
        limitLlm: limitsOf([]),
      },
    );
    const [kept] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, out.proposal_id as string));
    expect(JSON.stringify(kept)).not.toContain(number);
    expect(JSON.stringify(kept)).toContain("with the warehouse");
  });

  it("keeps the whole of a request too long for a title, so the yes is to all of it", async () => {
    const s = await fresh();
    const said = `Move every wholesale order to the new packing table ${"and label each box ".repeat(6)}today`;
    const out = await postMessage(s.profile_id, s.account_id, said, {
      intentLlm: intentAs("request"),
      classifyLlm: classifyAs("operations_change"),
      limitLlm: limitsOf([]),
    });
    const [proposal] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, out.proposal_id as string));
    const action = proposal?.action as { summary: string; detail: Record<string, unknown> };
    expect(action.summary).toBe(`${said.slice(0, 117)}…`);
    expect(action.detail.requested_change).toBe(said);
  });

  it("a limit set IN CHAT blocks a later request — born blocked, restraint explained plainly", async () => {
    const s = await fresh();
    // First the owner states the limit conversationally (the §5 path),
    // and confirms the drafted rule with one click (feature 33, §3)…
    const limit = await postMessage(s.profile_id, s.account_id, "We never discount, ever", {
      intentLlm: intentAs("limit"),
    });
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: limit.change?.id as string,
      signedIn: false,
    });
    // …then asks for the very thing it forbids.
    const out = await postMessage(s.profile_id, s.account_id, "Run a 20% off sale this weekend", {
      intentLlm: intentAs("request"),
      classifyLlm: classifyAs("discount_or_promotion"),
      limitLlm: limitsOf([{ code: "no_discounts", quote: "we never discount, ever" }]),
    });
    expect(out.proposal_id).not.toBeNull();
    const [proposal] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, out.proposal_id as string));
    expect(proposal?.status).toBe("blocked");
    expect(proposal?.blocked_by_limit).toContain("we never discount, ever");
    expect(out.reply.text).toContain("stopped myself");
    expect(out.reply.text).toContain("we never discount, ever");
    expect(out.reply.text).toContain("held-back");
  });

  it("watching mode blocks requests outright — no proposal, and the reply names the review date", async () => {
    const s = await fresh("watching");
    const out = await postMessage(s.profile_id, s.account_id, "Change the homepage headline", {
      intentLlm: intentAs("request"),
      classifyLlm: classifyAs("operations_change"),
      limitLlm: limitsOf([]),
    });
    expect(out.proposal_id).toBeNull();
    expect(out.reply.text).toContain("watching");
    const rows = await db
      .select({ id: proposals.id })
      .from(proposals)
      .where(eq(proposals.profile_id, s.profile_id));
    expect(rows).toHaveLength(0);
  });

  it("an unclassifiable request proposes nothing — no guessing", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Make it pop", {
      intentLlm: intentAs("request"),
      classifyLlm: classifyAs("synergy"),
      limitLlm: limitsOf([]),
    });
    expect(out.proposal_id).toBeNull();
    expect(out.reply.text).toContain("guess");
  });
});

describe("P3-36 — limits through chat (§5), confirmed first (feature 33, §3)", () => {
  it("a limit is DRAFTED — nothing written — and the click APPENDS it as a conversation-sourced fact naming its utterance", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Never advertise on TikTok", {
      intentLlm: intentAs("limit"),
    });
    expect(out.change?.kind).toBe("standing_rule");
    expect(out.change?.status).toBe("prepared");
    expect(out.reply.text).toContain("held against it until you remove it"); // LX-O5
    expect(await readFieldHistory(s.profile_id, BOUNDARIES_KEY)).toHaveLength(0);
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: false,
    });
    const history = await readFieldHistory<string>(s.profile_id, BOUNDARIES_KEY);
    expect(history).toHaveLength(1);
    const field = history[0]?.field;
    expect(field?.value).toContain("Never advertise on TikTok");
    expect(field?.source).toMatchObject({ kind: "conversation", utterance_id: out.owner.id });
    expect(field?.confidence).toBe(0.7); // conversation, confirmed — §2.3

    // A second limit appends and supersedes — the parse-once machinery
    // sees a newer boundaries fact and will re-parse on next use.
    const second = await postMessage(s.profile_id, s.account_id, "And never do cold calls", {
      intentLlm: intentAs("limit"),
    });
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: second.change?.id as string,
      signedIn: false,
    });
    const after = await readFieldHistory<string>(s.profile_id, BOUNDARIES_KEY);
    expect(after).toHaveLength(2);
    expect(after[1]?.field.value).toContain("Never advertise on TikTok");
    expect(after[1]?.field.value).toContain("And never do cold calls");
  });
});

// I-52c (owner, 2026-11-01): a viewer may ask; a message does only what the asker's role may.
describe("I-52c — a viewer in the chat", () => {
  it("gets answers to questions", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "What's my margin?",
      { intentLlm: intentAs("ask"), answerLlm: answerWith("About 31%.") },
      "viewer",
    );
    expect(out.reply.text).toContain("31%");
  });

  it("asking for a proposal queues nothing, and the reply says who can", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Post something about the new product",
      {
        intentLlm: intentAs("request"),
        classifyLlm: classifyAs("content_publishing"),
        limitLlm: limitsOf([]),
      },
      "viewer",
    );
    expect(out.proposal_id).toBeNull();
    expect(out.reply.text).toMatch(/^Only an owner or a manager can ask me for new proposals\./);
    const queued = await db.select().from(proposals).where(eq(proposals.profile_id, s.profile_id));
    expect(queued).toHaveLength(0);
  });

  it("asking for a change drafts nothing, and says who can make it", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Never advertise on TikTok",
      { intentLlm: intentAs("limit") },
      "viewer",
    );
    expect(out.change).toBeNull();
    expect(out.reply.text).toMatch(/^Only an owner can /);
    expect(await readFieldHistory(s.profile_id, BOUNDARIES_KEY)).toHaveLength(0);
  });

  it("a manager still gets the same request queued and the change drafted", async () => {
    const s = await fresh();
    const asked = await postMessage(
      s.profile_id,
      s.account_id,
      "Post something about the new product",
      {
        intentLlm: intentAs("request"),
        classifyLlm: classifyAs("content_publishing"),
        limitLlm: limitsOf([]),
      },
      "manager",
    );
    expect(asked.proposal_id).not.toBeNull();
  });
});

describe("rule 8 — the answer's context is cached from turn two", () => {
  it("the system prompt goes out as one block with a cache breakpoint, byte-identical across turns", async () => {
    const s = await fresh();
    const systems: string[] = [];
    const capture: AnswerLlm = async ({ system }) => {
      systems.push(system);
      return { text: "Based on what you gave, about that.", calls: [] };
    };
    for (const q of ["What's my margin?", "And my busiest day?"]) {
      await postMessage(s.profile_id, s.account_id, q, {
        intentLlm: intentAs("ask"),
        answerLlm: capture,
      });
    }
    expect(systems).toHaveLength(2);
    // The cached prefix must not drift between turns, or turn two pays full price.
    expect(systems[1]).toBe(systems[0]);
    const blocks = answerSystemBlocks(systems[0] as string);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.cache_control).toEqual({ type: "ephemeral" });
    expect(blocks[0]?.text).toBe(systems[0]);
  });

  it("Lex knows ScaleX: the guide rides in front, the same for every turn, and the owner's screen goes with the question", async () => {
    const s = await fresh();
    const seen: { guide: string | undefined; user: string }[] = [];
    const capture: AnswerLlm = async ({ guide, user }) => {
      seen.push({ guide, user });
      return { text: "1. Open Connections [/connections].", calls: [] };
    };
    const ask = (q: string, at: string | null) =>
      postMessage(
        s.profile_id,
        s.account_id,
        q,
        { intentLlm: intentAs("ask"), answerLlm: capture },
        "owner",
        "en",
        at,
      );
    const first = await ask("How do I connect my shop?", "/stock");
    await ask("And where is my cash forecast?", null);
    await ask("What is this?", "/not-a-screen?x=1");

    // The guide: every screen with its path, byte-identical turn after turn.
    expect(seen[0]?.guide).toContain("Connected platforms [/connections]");
    expect(seen[0]?.guide).toContain("The interview [/intake]");
    expect(seen[1]?.guide).toBe(seen[0]?.guide);
    // The screen they asked from is said with the question, and only a real one.
    expect(seen[0]?.user).toBe(
      '(Asked from the screen "Stock" [/stock].)\n\nHow do I connect my shop?',
    );
    expect(seen[1]?.user).toBe("And where is my cash forecast?");
    expect(seen[2]?.user).toBe("What is this?");
    // What is kept is the owner's own words, without that line.
    expect(first.owner.text).toBe("How do I connect my shop?");
    const thread = await readThread(s.profile_id);
    expect(thread.filter((t) => t.role === "owner").map((t) => t.text)).toEqual([
      "How do I connect my shop?",
      "And where is my cash forecast?",
      "What is this?",
    ]);
  });

  it("L-5: the asker's language rides beside it, and the cached system is the same in every language", async () => {
    const s = await fresh();
    const seen: { system: string; language: string | undefined }[] = [];
    const capture: AnswerLlm = async ({ system, language }) => {
      seen.push({ system, language });
      return { text: "Ihre Marge ist dünn.", calls: [] };
    };
    for (const locale of ["en", "de-DE", "zh-Hans"] as const) {
      await postMessage(
        s.profile_id,
        s.account_id,
        "What's my margin?",
        { intentLlm: intentAs("ask"), answerLlm: capture },
        "owner",
        locale,
      );
    }
    expect(seen.map((x) => x.language)).toEqual([
      ownerLanguageLine("en"),
      ownerLanguageLine("de-DE"),
      ownerLanguageLine("zh-Hans"),
    ]);
    expect(new Set(seen.map((x) => x.system)).size).toBe(1);
  });
});

// TASKS-LEX (the owner, 2026-11-28): Lex starts every action it may through
// the module's own proposer, refuses what it may never start, keeps each
// role to what its screens allow, and reads every module for its answers.
describe("TASKS-TEDI 109: the longer version", () => {
  it("asks the same question again, in full, and shows the words as the owner's", async () => {
    const s = await fresh();
    const asked: string[] = [];
    const answerLlm: AnswerLlm = async ({ user }) => {
      asked.push(user);
      return { text: "Short.", calls: [] };
    };
    const seams = { intentLlm: intentAs("ask"), answerLlm };
    await postMessage(s.profile_id, s.account_id, "How did last week go?", seams);
    const out = await postMessage(s.profile_id, s.account_id, "Longer version", {
      // No model reads these words: this one would call them a request.
      intentLlm: intentAs("request"),
      answerLlm,
    });
    expect(out.owner).toMatchObject({ text: "Longer version", intent: "ask" });
    expect(asked).toEqual(["How did last week go?", `How did last week go?\n\n${LONGER_LINE}`]);
  });
});

describe("TASKS-TEDI 160: a question about marketing", () => {
  it("comes with a few sourced rules; any other question goes out as it was asked", async () => {
    const s = await fresh();
    const asked: { system: string; user: string }[] = [];
    const answerLlm: AnswerLlm = async ({ system, user }) => {
      asked.push({ system, user });
      return { text: "Short.", calls: [] };
    };
    const seams = { intentLlm: intentAs("ask"), answerLlm };
    await postMessage(s.profile_id, s.account_id, "What's my margin?", seams);
    await postMessage(s.profile_id, s.account_id, "How do I get more reviews?", seams);
    expect(asked[0]!.user).toBe("What's my margin?");
    expect(asked[1]!.user).toMatch(/^MARKETING RULES[^]+\n\nHow do I get more reviews\?$/);
    expect(asked[1]!.user).toContain("[American Marketing Association, 2018]");
    expect(asked[1]!.user.match(/^- /gm)!.length).toBeLessThanOrEqual(8);
    // Rule 8: the cached part is the same whatever is asked.
    expect(asked[1]!.system).toBe(asked[0]!.system);
  });
});

describe("TASKS-LEX: Lex starts actions through the modules' own proposals", () => {
  const counting = () => {
    const calls: string[] = [];
    const runner = async (ctx: RunContext): Promise<ActionRunOutcome> => {
      calls.push(ctx.profileId);
      return {
        created: [{ id: "00000000-0000-4000-8000-000000000001" } as ProposalRow],
        blocked: [],
      };
    };
    return { calls, runner };
  };
  const unexpected = async () => {
    throw new Error("no model may be asked for a recognised action");
  };
  const conversationRows = async (profileId: string) =>
    db.select({ id: proposals.id }).from(proposals).where(eq(proposals.profile_id, profileId));

  it("LX-3 passes: a manager's request runs the pipeline's own proposer and shows its proposal in place", async () => {
    const s = await fresh();
    const { calls, runner } = counting();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Propose follow-ups for my quiet deals",
      { intentLlm: unexpected, classifyLlm: unexpected, actionRunners: { deal_followups: runner } },
      "manager",
    );
    expect(calls).toEqual([s.profile_id]);
    expect(out.intent).toBe("request");
    expect(out.proposal_id).toBe("00000000-0000-4000-8000-000000000001");
    expect(out.reply.text).toContain("1 proposal from Business deals is now in your queue.");
    expect(out.reply.text).toContain("[/pipeline]");
    // No conversation proposal beside the module's own.
    expect(await conversationRows(s.profile_id)).toHaveLength(0);
  });

  it("LX-3 fails: a viewer may ask, but not start proposals", async () => {
    const s = await fresh();
    const { calls, runner } = counting();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Review my ads",
      { intentLlm: unexpected, actionRunners: { ad_changes: runner } },
      "viewer",
    );
    expect(calls).toHaveLength(0);
    expect(out.proposal_id).toBeNull();
  });

  it("LX-3 fails: the watch blocks a recognised action too (§5)", async () => {
    const s = await fresh("watching");
    const { calls, runner } = counting();
    const out = await postMessage(s.profile_id, s.account_id, "Restock the oat milk", {
      intentLlm: unexpected,
      actionRunners: { reorders: runner },
    });
    expect(calls).toHaveLength(0);
    expect(out.reply.text).toContain("watching");
  });

  it("task 121: asked for the business's own pages, Lex shows the card, with no model and nothing proposed", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Find our Instagram page", {
      intentLlm: unexpected,
    });
    expect(out.proposal_id).toBeNull();
    expect(out.reply.text).toContain("[/connections/pages]");
  });

  it("LX-3: nothing to propose says so and names the screen", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Check my margins", {
      intentLlm: unexpected,
      actionRunners: { margin_review: async () => ({ created: [], blocked: [] }) },
    });
    expect(out.proposal_id).toBeNull();
    expect(out.reply.text).toContain("has nothing new to propose right now");
  });

  it("never (yet): paying a supplier makes nothing and says why, in the asker's language", async () => {
    const s = await fresh();
    const { calls, runner } = counting();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Pay my supplier for last week",
      { intentLlm: unexpected, classifyLlm: unexpected, actionRunners: { reorders: runner } },
      "owner",
      "hu-HU",
    );
    expect(calls).toHaveLength(0);
    expect(out.proposal_id).toBeNull();
    // Paying a supplier is money (LX-O2): no payment provider is connected.
    expect(out.reply.text).toContain("A pénzmozgatáshoz");
    expect(out.reply.text).toContain("[/payments]");
    expect(await conversationRows(s.profile_id)).toHaveLength(0);
  });

  it("never (yet): moving money makes nothing", async () => {
    const s = await fresh();
    for (const text of ["Transfer 500 euros to my savings", "Refund the customer who complained"]) {
      const out = await postMessage(s.profile_id, s.account_id, text, {
        intentLlm: unexpected,
        classifyLlm: unexpected,
      });
      expect(out.proposal_id).toBeNull();
    }
    expect(await conversationRows(s.profile_id)).toHaveLength(0);
  });

  it("a request no module owns still queues, and its base case says approving carries nothing out", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Run a 20% off sale this weekend", {
      intentLlm: intentAs("request"),
      classifyLlm: classifyAs("discount_or_promotion"),
      limitLlm: limitsOf([]),
    });
    const [proposal] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, out.proposal_id as string));
    const scenario = proposal?.scenario as { base_case: { statement: string } };
    expect(scenario.base_case.statement).toContain("Approving records your decision");
    expect(out.reply.text).toContain("ScaleX can't carry this one out itself yet");
  });
});

describe("TASKS-LEX LX-1: Lex's answers read every module the asker's role may read", () => {
  const capture = () => {
    const systems: string[] = [];
    const llm: AnswerLlm = async ({ system }) => {
      systems.push(system);
      return { text: "Here is what I see.", calls: [] };
    };
    return { systems, llm };
  };

  it("passes: the owner's answer carries the queue, the ladder, the ledger and payments", async () => {
    const s = await fresh();
    const { systems, llm } = capture();
    await postMessage(s.profile_id, s.account_id, "What's waiting for me?", {
      intentLlm: intentAs("ask"),
      answerLlm: llm,
    });
    const system = systems[0] ?? "";
    for (const part of [
      "Waiting for you [/proposals]:",
      "What Lex may do [/ladder]:",
      "History [/history]:",
      "Connected platforms [/connections]:",
      "Payments [/payments]:",
    ]) {
      expect(system).toContain(part);
    }
    expect(system).toContain("0 waiting for a yes");
  });

  it("fails: a viewer's answer never carries payments", async () => {
    const s = await fresh();
    const { systems, llm } = capture();
    await postMessage(
      s.profile_id,
      s.account_id,
      "What's waiting for me?",
      { intentLlm: intentAs("ask"), answerLlm: llm },
      "viewer",
    );
    expect(systems[0]).toContain("Waiting for you [/proposals]:");
    expect(systems[0]).not.toContain("Payments [/payments]");
  });
});

// TASKS-LEX LX-O1 / LX-O6 (the owner, 2026-11-29: "approve all of those"):
// a signed-in person's words approve, with the switch on; what was approved
// is listed back; an owner-asked action is not stopped by the watch.
describe("TASKS-LEX LX-O1: the owner's word is the approval", () => {
  const USER = "00000000-0000-4000-8000-0000000000aa";
  const made = {
    id: "00000000-0000-4000-8000-000000000002",
    module: "pipeline",
    action: { summary: "Follow up the bakery deal" },
  } as unknown as ProposalRow;
  const seamsWith = (on: boolean) => {
    const approvals: { userId: string; utteranceId: string; ids: string[] }[] = [];
    const runs: string[] = [];
    return {
      approvals,
      runs,
      seams: {
        intentLlm: async () => {
          throw new Error("no model may be asked for a recognised action");
        },
        lexActsOn: async () => on,
        // The road without the showing (TASKS-TEDI 126); with it on, see show-first.test.ts.
        lexShowsOn: async () => false,
        actionRunners: {
          deal_followups: async (ctx: RunContext): Promise<ActionRunOutcome> => {
            runs.push(ctx.profileId);
            return { created: [made], blocked: [] };
          },
        },
        approveOnWord: async (args: {
          userId: string;
          utteranceId: string;
          proposals: readonly { id: string; action: unknown }[];
        }) => {
          approvals.push({
            userId: args.userId,
            utteranceId: args.utteranceId,
            ids: args.proposals.map((p) => p.id),
          });
          return args.proposals.map((p) => ({
            id: p.id,
            summary: (p.action as { summary: string }).summary,
          }));
        },
      },
    };
  };
  const ask = (
    s: { profile_id: string; account_id: string },
    seams: object,
    userId: string | null,
  ) =>
    postMessage(
      s.profile_id,
      s.account_id,
      "Propose follow-ups for my quiet deals",
      seams as never,
      "owner",
      "en",
      null,
      userId,
    );

  it("passes: signed in, switch on: approved on the word, named, and listed back", async () => {
    const s = await fresh();
    const t = seamsWith(true);
    const out = await ask(s, t.seams, USER);
    expect(t.approvals).toEqual([{ userId: USER, utteranceId: out.owner.id, ids: [made.id] }]);
    expect(out.reply.text).toContain(
      "Done on your word: I approved 1 proposal from Business deals:",
    );
    expect(out.reply.text).toContain("• Follow up the bakery deal");
    expect(out.reply.text).toContain("The email itself still waits for your yes");
    expect(out.reply.text).toContain("emergency stop");
    expect(out.proposal_id).toBeNull(); // nothing left waiting for a click
  });

  it("fails: the switch off, or nobody signed in, leaves it waiting for the click", async () => {
    for (const [on, user] of [
      [false, USER],
      [true, null],
    ] as const) {
      const s = await fresh();
      const t = seamsWith(on);
      const out = await ask(s, t.seams, user);
      expect(t.approvals).toHaveLength(0);
      expect(out.proposal_id).toBe(made.id);
      expect(out.reply.text).toContain("is now in your queue");
    }
  });

  it("LX-O6 passes: during the watch, the owner's own word still starts and approves it", async () => {
    const s = await fresh("watching");
    const t = seamsWith(true);
    const out = await ask(s, t.seams, USER);
    expect(t.runs).toEqual([s.profile_id]);
    expect(t.approvals).toHaveLength(1);
    expect(out.reply.text).not.toContain("watching");
  });

  it("LX-O6 fails: during the watch, without the owner's word, nothing starts", async () => {
    const s = await fresh("watching");
    const t = seamsWith(false);
    const out = await ask(s, t.seams, USER);
    expect(t.runs).toHaveLength(0);
    expect(out.reply.text).toContain("watching");
  });
});

// TASKS-LEX LX-6..8 (the owner, 2026-12-01: "make it do all those"): a
// runner asks back for what the sentence lacks, shows the exact text, and
// does the screen's second step only for what the owner's word approved.
describe("TASKS-LEX LX-6..8: one sentence, the whole action", () => {
  const USER = "00000000-0000-4000-8000-0000000000bb";
  const made = {
    id: "00000000-0000-4000-8000-000000000003",
    module: "site",
    action: { summary: "Change the opening line" },
  } as unknown as ProposalRow;
  const approveFake = async (args: { proposals: readonly { id: string; action: unknown }[] }) =>
    args.proposals.map((p) => ({ id: p.id, summary: (p.action as { summary: string }).summary }));
  const noModel = async () => {
    throw new Error("no model may be asked for a recognised action");
  };

  it("a sentence missing its input is a question back, and nothing is made", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Change the opening line on my website",
      {
        intentLlm: noModel,
        lexActsOn: async () => true,
        actionRunners: {
          site_change: async () => ({ created: [], blocked: [], ask: { key: "lex.do.siteHow" } }),
        },
      } as never,
      "owner",
      "en",
      null,
      USER,
    );
    expect(out.proposal_id).toBeNull();
    expect(out.reply.text).toContain("Put the exact words in quotes");
  });

  it("passes: on the word, approved, the second step run, the exact text shown back", async () => {
    const s = await fresh();
    const afterIds: string[][] = [];
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      'Change "Open daily" to "Open Tue–Sun" on my website',
      {
        intentLlm: noModel,
        lexActsOn: async () => true,
        lexShowsOn: async () => false,
        approveOnWord: approveFake,
        actionRunners: {
          site_change: async () => ({
            created: [made],
            blocked: [],
            show: ["https://fernhill.example\n“Open daily” → “Open Tue–Sun”"],
            after: async (ids: readonly string[]) => {
              afterIds.push([...ids]);
              return { notes: [{ key: "lex.do.siteApplied" }], show: [] };
            },
          }),
        },
      } as never,
      "owner",
      "en",
      null,
      USER,
    );
    expect(afterIds).toEqual([[made.id]]);
    expect(out.reply.text).toContain("It's changed on the page.");
    expect(out.reply.text).toContain("“Open daily” → “Open Tue–Sun”");
    expect(out.proposal_id).toBeNull();
  });

  it("fails: without the word, the second step never runs and it waits for the click", async () => {
    const s = await fresh();
    let ran = false;
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      'Change "Open daily" to "Open Tue–Sun" on my website',
      {
        intentLlm: noModel,
        lexActsOn: async () => false,
        actionRunners: {
          site_change: async () => ({
            created: [made],
            blocked: [],
            after: async () => {
              ran = true;
              return { notes: [], show: [] };
            },
          }),
        },
      } as never,
      "owner",
      "en",
      null,
      USER,
    );
    expect(ran).toBe(false);
    expect(out.proposal_id).toBe(made.id);
    expect(out.reply.text).toContain("is now in your queue");
  });

  it("an IBAN said in chat is stored masked (rule 26 amended)", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Prepare a payment of 450 EUR to Kovács Kft, IBAN HU42117730161111101800000000, reference invoice 7",
      {
        intentLlm: noModel,
        lexActsOn: async () => false,
        actionRunners: { prepared_payment: async () => ({ created: [], blocked: [] }) },
      } as never,
      "owner",
      "en",
      null,
      USER,
    );
    expect(out.owner.text).not.toContain("HU42117730161111101800000000");
  });
});

describe("TASKS-LEX LX-6: the real review runner, read from the database", () => {
  it("names the one review, says the owner's words back, and posts nothing without the word", async () => {
    const s = await fresh();
    const now = new Date().toISOString();
    await db.insert(reviews).values({
      profile_id: s.profile_id,
      account_id: s.account_id,
      platform: "google",
      source: "google",
      read_by: "api",
      stars: 2,
      reviewer: "Anna",
      text: "The mug arrived chipped.",
      reviewed_at: now,
      dedupe_key: `lex-test-${s.profile_id}`,
      worth_knowing: true,
      expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString(),
    });
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Reply to Anna's review saying sorry, a new one is on its way",
      {
        intentLlm: async () => {
          throw new Error("no model");
        },
        lexActsOn: async () => false,
      },
      "owner",
    );
    expect(out.reply.text).toContain("→ sorry, a new one is on its way");
    expect(out.reply.text).toContain("Post it from Reviews");
    const queued = await db.select().from(proposals).where(eq(proposals.profile_id, s.profile_id));
    expect(queued).toHaveLength(0);
  });
});
