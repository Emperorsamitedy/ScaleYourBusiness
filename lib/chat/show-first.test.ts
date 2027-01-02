// TASKS-TEDI 126 (the owner, 2026-12-28): what leaves ScaleX waits for the
// press even with "Lex acts on my word" on. The whole message is run here, for
// every action a sentence can start; the modules behind it are spies. No
// database: the messages and the rows are kept in memory.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: string[] = [];
let n = 0;
vi.mock("../../db", () => {
  const list = Object.assign(Promise.resolve([]), {
    orderBy: () => list,
    limit: () => list,
  }) as Promise<never[]> & { orderBy: () => unknown; limit: () => unknown };
  return {
    db: {
      insert: () => ({
        values: (v: object) => ({ returning: async () => [{ id: `said-${++n}`, ...v }] }),
      }),
      select: () => ({ from: () => ({ where: () => list }) }),
    },
  };
});
vi.mock("../billing/usage", () => ({
  QuotaError: class extends Error {},
  assertWithinQuota: async () => undefined,
}));
vi.mock("../assistant/name-store", () => ({
  assistantNameOf: async () => "Lex",
  assistantMannerOf: async () => null,
}));
vi.mock("../profile/factsheet", () => ({
  buildFactSheet: async () => ({ snapshot_id: "s", sections: [], entities: [] }),
}));
// The TikTok posts whose owner must see them first (lib/content/tiktok-publish).
const toSee = vi.hoisted(() => ({ now: async (): Promise<Record<string, object>> => ({}) }));
vi.mock("../content/tiktok-publish", async (original) => ({
  ...(await original<object>()),
  tiktokSeen: () => toSee.now(),
}));
vi.mock("../mode/service", () => ({ modeInForce: async () => null }));
// The live email runner, with its module behind it: written is not sent.
const email = { body: "Hello Anna, is the quote still useful?", disclosure: "" };
vi.mock("../pipeline/followups", () => ({
  proposeFollowUps: async () => ({ created: [proposal("p-live")], blocked: [] }),
  draftFollowUp: async () => {
    sent.push("written");
  },
  followUpsFor: async () => [
    { proposal_id: "p-live", deal_id: "d-1", draft: email, body_sha256: "sha-1" },
  ],
}));
vi.mock("../pipeline/followup-send", () => ({
  approveFollowUpEmail: async () => {
    sent.push("email approved");
  },
  sendFollowUpNow: async () => {
    sent.push("email sent");
    return { result: "sent", message: "" };
  },
}));
vi.mock("../assistant/changes", async (original) => ({
  ...(await original<object>()),
  openQuestion: async () => null,
  prepareChange: async () => ({ status: "prepared", reply: "I've drafted it below." }),
  recordPrepared: async (a: { kind: string }) => ({
    id: "c-1",
    profile_id: "prof",
    reply_utterance_id: "said-0",
    owner_utterance_id: "said-0",
    kind: a.kind,
    status: "prepared",
    summary: "drafted",
    current_text: null,
    proposed_text: "new",
    link: "/support",
    payload: { question: "Do you deliver?", answer: "Yes." },
    result_text: null,
    result_ref: null,
    decided_at: null,
  }),
  confirmChange: async () => {
    sent.push("change confirmed");
    return { id: "c-1", kind: "goal", status: "applied", payload: {}, link: "/x", summary: "s" };
  },
}));

import type { ActionRunner } from "../assistant/actions";
import { ACTION_RUNNERS } from "../assistant/actions";
import type { ActionRunOutcome } from "../assistant/run-action";
import { SHOW_RULES } from "../assistant/show";
import type { NewAction, ShowStore } from "../assistant/showing";
import type { Role } from "../auth/role-actions";
import type { ProposalRow } from "../proposals/service";
import type { ChatSeams } from "./service";
import { postMessage } from "./service";

const drafted: { action: object } = { action: { summary: "The drafted thing" } };

function proposal(id: string): ProposalRow {
  return {
    id,
    profile_id: "prof",
    module: "site",
    status: "pending",
    action: drafted.action,
  } as unknown as ProposalRow;
}

/** One sentence per action, as an owner would write it. */
const SENTENCES: Record<ActionRunner, string> = {
  review_reply: "Reply to Anna's review saying sorry, a new one is on its way",
  social_reply: "Reply to the last comment",
  publish_post: "Publish the Monday post",
  site_change: 'Change "Open daily" to "Open Tue-Sun" on my website',
  purchase_order: "Send a purchase order to the mill",
  cancel_order: "Cancel the purchase order to the mill",
  prepared_payment: "Prepare a payment of 450 EUR to the mill, reference invoice 7",
  promote_station: "Move email follow-ups up the trust ladder",
  ad_changes: "Propose changes to my ads",
  deal_followups: "Propose follow-ups for my quiet deals",
  reorders: "Restock what is running low",
  clearance: "Clear my slow stock",
  hours_trials: "Test closing later in the evening",
  customer_emails: "Write a win-back email to customers who stopped buying",
  abandoned_carts: "Email the people with abandoned carts",
  margin_review: "Review my margins",
};
const EMAILS: readonly ActionRunner[] = ["deal_followups", "customer_emails", "abandoned_carts"];

interface World {
  kept: NewAction[];
  approved: string[];
  ran: ActionRunner[];
  seams: ChatSeams;
}

function world(over: Partial<ChatSeams> = {}): World {
  const kept: NewAction[] = [];
  const approved: string[] = [];
  const ran: ActionRunner[] = [];
  const runners = Object.fromEntries(
    ACTION_RUNNERS.map((r) => [
      r,
      async (ctx: { showFirst?: boolean; onWord: boolean }): Promise<ActionRunOutcome> => {
        ran.push(r);
        if (r === "review_reply") {
          if (ctx.onWord && ctx.showFirst !== false) {
            return { created: [], blocked: [], reply: { review_id: "r-1", words: "Sorry" } };
          }
          if (ctx.onWord) sent.push("review_reply");
          return { created: [], blocked: [], notes: [{ key: "lex.do.posted" }] };
        }
        return {
          created: [proposal("p-1")],
          blocked: [],
          after: async () => {
            sent.push(r);
            return { notes: [{ key: "lex.do.sent" }], show: [] };
          },
          ...(EMAILS.includes(r)
            ? {
                draft: async (ids: readonly string[]) => ({
                  emails: ids.map((proposal_id) => ({ proposal_id, subject: "Hello" })),
                  notes: [],
                }),
              }
            : {}),
        };
      },
    ]),
  );
  const store = {
    add: async (row: NewAction) => {
      kept.push(row);
      return {
        id: `row-${kept.length}`,
        kind: `do.${row.runner}`,
        link: "/x",
        result_ref: null,
        result_text: null,
        decided_at: null,
        ...row,
      };
    },
    facts: async () => new Map(),
  } as unknown as ShowStore;
  return {
    kept,
    approved,
    ran,
    seams: {
      intentLlm: async () => {
        throw new Error("no model may be asked");
      },
      lexActsOn: async () => true,
      lexShowsOn: async () => true,
      routed: async () => true,
      actionRunners: runners,
      approveOnWord: async (a) => {
        approved.push(...a.proposals.map((p) => p.id));
        return a.proposals.map((p) => ({ id: p.id, summary: "The drafted thing" }));
      },
      show: {
        store,
        draft: async (runner) => ({
          leaves: SHOW_RULES[runner].leaves !== "never",
          draft: {
            slot: "s-1",
            line: "The drafted thing",
            now: null,
            next: null,
            exact: {
              to: "Anna",
              where: "Google",
              when: { day: "2027-01-04" },
              subject: "Hello",
              text: "The exact text",
              amount: { kind: "not_stated" },
            },
            pin: null,
          },
        }),
      },
      ...over,
    },
  };
}
const ask = (w: World, text: string, role: Role = "owner", userId: string | null = "u-1") =>
  postMessage("prof", "acc", text, w.seams, role, "en", null, userId);

const LEAVING = ACTION_RUNNERS.filter((r) => SHOW_RULES[r].leaves !== "never");
const INSIDE = ACTION_RUNNERS.filter(
  (r) => SHOW_RULES[r].leaves === "never" && r !== "promote_station",
);

beforeEach(() => {
  sent.length = 0;
  toSee.now = async () => ({});
  drafted.action = { summary: "The drafted thing" };
});

describe("with the showing on", () => {
  it.each(LEAVING)("%s: nothing leaves on the words, and it waits in one row", async (runner) => {
    const w = world();
    const out = await ask(w, SENTENCES[runner]);
    expect(w.ran).toEqual([runner]);
    expect(sent).toEqual([]);
    // Only an email's plan takes the word's yes, so it can be written; the email itself waits.
    expect(w.approved).toEqual(EMAILS.includes(runner) ? ["p-1"] : []);
    expect(w.kept).toHaveLength(1);
    expect(w.kept[0]).toMatchObject({ runner, status: "prepared" });
    expect(w.kept[0]!.payload.utterance_id).toBe(out.owner.id);
    expect(out.showing).toHaveLength(1);
    expect(out.showing[0]!.state).toBe("waiting");
    expect(out.proposal_id).toBeNull();
    expect(out.reply.text).toContain("nothing has gone out");
    expect(out.reply.text).not.toContain("Sent.");
    expect(out.reply.text).not.toContain("I approved");
  });

  it.each(INSIDE)("%s stays inside: made on the words, then shown", async (runner) => {
    const w = world();
    const out = await ask(w, SENTENCES[runner]);
    expect(w.approved).toEqual(["p-1"]);
    expect(w.kept).toEqual([expect.objectContaining({ runner, status: "applied" })]);
    expect(out.reply.text).toContain("Done on your word");
  });

  it("TEDI 187: one a rule of the owner's own may touch is read before the yes", async () => {
    drafted.action = {
      summary: "The drafted thing",
      detail: { manual_limits: ["never spam people"] },
    };
    const w = world();
    const out = await ask(w, SENTENCES.margin_review);
    expect(w.approved).toEqual([]);
    expect(out.reply.text).toContain("“never spam people”");
    expect(out.reply.text).not.toContain("Done on your word");
    drafted.action = { summary: "The drafted thing", detail: { manual_limits: [] } };
    const free = world();
    const done = await ask(free, SENTENCES.margin_review);
    expect(free.approved).toEqual(["p-1"]);
    expect(done.reply.text).not.toContain("Your own rule");
  });

  it("stock advice nobody carries out is inside; when that can't be told, it waits", async () => {
    const inside = world({ routed: async () => false });
    await ask(inside, SENTENCES.clearance);
    expect(inside.approved).toEqual(["p-1"]);
    const unknown = world({
      routed: async () => {
        throw new Error("the connection dropped");
      },
    });
    await ask(unknown, SENTENCES.clearance);
    expect(unknown.approved).toEqual([]);
    expect(unknown.kept[0]).toMatchObject({ status: "prepared" });
  });

  it("a switch that can't be read counts as on", async () => {
    const w = world({
      lexShowsOn: async () => {
        throw new Error("the connection dropped");
      },
    });
    await ask(w, SENTENCES.site_change);
    expect(sent).toEqual([]);
    expect(w.kept).toHaveLength(1);
  });

  it("the live follow-up runner writes the email and stops there", async () => {
    const w = world();
    delete w.seams.actionRunners;
    const out = await ask(w, SENTENCES.deal_followups);
    expect(sent).toEqual(["written"]);
    expect(w.kept[0]!.payload.subject).toBeTruthy();
    expect(out.showing).toHaveLength(1);
  });

  it("typing yes afterwards is not the press", async () => {
    const w = world({
      intentLlm: async () => ({ text: '{"intent":"social"}', calls: [] }),
      answerLlm: async () => ({ text: "It waits for your press.", calls: [] }),
      reach: async () => "",
    });
    await ask(w, SENTENCES.site_change);
    expect(w.kept).toHaveLength(1);
    const yes = await ask(w, "yes, send it");
    expect(yes.reply.text).toContain("It waits for your press.");
    expect(sent).toEqual([]);
    expect(w.approved).toEqual([]);
  });

  it("one that can't be shown whole is left to the queue's card, not sent", async () => {
    const w = world();
    w.seams.show = { ...w.seams.show, draft: async () => null };
    const out = await ask(w, SENTENCES.site_change);
    expect(sent).toEqual([]);
    expect(w.kept).toEqual([]);
    expect(out.proposal_id).toBe("p-1");
    expect(out.reply.text).toContain("is now in your queue");
  });

  it("an answer for customers waits; a goal is written on the words", async () => {
    const w = world({
      intentLlm: async () => ({
        text: '{"intent":"request","change":{"kind":"knowledge_answer"}}',
        calls: [],
      }),
    });
    const answer = await ask(w, 'When customers ask "Do you deliver?" answer "Yes, within town"');
    expect(answer.change?.kind).toBe("knowledge_answer");
    expect(sent).toEqual([]);
    expect(answer.showing[0]).toMatchObject({ state: "waiting", press: "publish" });
    await ask(w, "Set my goal to 10000 euros a month");
    expect(sent).toEqual(["change confirmed"]);
  });
});

describe("with the showing off, as before", () => {
  const off = () => world({ lexShowsOn: async () => false });

  it.each(LEAVING)("%s is carried out on the words", async (runner) => {
    const w = off();
    const out = await ask(w, SENTENCES[runner]);
    expect(sent).toEqual([runner]);
    expect(w.kept).toEqual([]);
    expect(out.showing).toEqual([]);
  });

  it("the live follow-up runner writes it, approves it and sends it", async () => {
    const w = off();
    delete w.seams.actionRunners;
    const out = await ask(w, SENTENCES.deal_followups);
    expect(sent).toEqual(["written", "email approved", "email sent"]);
    expect(out.reply.text).toContain(email.body);
  });
});

describe("whose words", () => {
  it.each(LEAVING)("%s: with the word switched off, it waits in the queue as before", async (r) => {
    const w = world({ lexActsOn: async () => false });
    const out = await ask(w, SENTENCES[r]);
    expect(sent).toEqual([]);
    expect(w.approved).toEqual([]);
    expect(w.kept).toEqual([]);
    expect(out.proposal_id).toBe(r === "review_reply" ? null : "p-1");
  });

  it.each(LEAVING)("%s: a viewer's words start nothing", async (runner) => {
    const w = world();
    const out = await ask(w, SENTENCES[runner], "viewer");
    expect(w.ran).toEqual([]);
    expect(w.kept).toEqual([]);
    expect(sent).toEqual([]);
    expect(out.proposal_id).toBeNull();
  });

  it("nobody signed in: no words count, and no row is made", async () => {
    const w = world();
    await ask(w, SENTENCES.site_change, "owner", null);
    expect(w.approved).toEqual([]);
    expect(w.kept).toEqual([]);
    expect(sent).toEqual([]);
  });
});

// LX-O7: a customer's words never start any of this. A row has one maker, and
// that maker has one door: the owner's own message, signed in, on /api/chat.
describe("a customer's words", () => {
  const sources = ["app", "lib"].flatMap((dir) =>
    (readdirSync(join(process.cwd(), dir), { recursive: true }) as string[])
      .map((f) => join(dir, f).replaceAll("\\", "/"))
      .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test.")),
  );
  const using = (name: string) =>
    sources.filter((f) =>
      new RegExp(`import[^;]*\\b${name}\\b[^;]*from`).test(
        readFileSync(join(process.cwd(), f), "utf8"),
      ),
    );

  it("have no way to make a row or to press one", () => {
    expect(using("keepShown")).toEqual(["lib/chat/service.ts"]);
    expect(using("postMessage")).toEqual(["app/api/chat/route.ts"]);
    expect(using("pressShown")).toEqual(["app/api/chat/route.ts"]);
  });

  it("the check itself finds a second user when there is one", () => {
    expect(using("roleAllows").length).toBeGreaterThan(1);
  });
});

describe("a TikTok post sent through the service, with the showing off", () => {
  const off = () => world({ lexShowsOn: async () => false });

  it("waits for the press: TikTok is told its owner saw it", async () => {
    toSee.now = async () => ({ "p-1": {} });
    const w = off();
    const out = await ask(w, SENTENCES.publish_post);
    expect(w.approved).toEqual([]);
    expect(sent).toEqual([]);
    expect(w.kept).toEqual([
      expect.objectContaining({ runner: "publish_post", status: "prepared" }),
    ]);
    expect(out.showing[0]!.state).toBe("waiting");
  });

  it("so does one through the business's own TikTok sign-in", async () => {
    drafted.action = {
      kind: "content_publishing",
      summary: "The Monday video",
      detail: { platform: "tiktok", item_id: "item-1" },
    };
    const w = off();
    await ask(w, SENTENCES.publish_post);
    expect(w.approved).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("every other post still goes on the words; one that can't be read waits", async () => {
    const other = off();
    await ask(other, SENTENCES.publish_post);
    expect(other.approved).toEqual(["p-1"]);
    toSee.now = async () => {
      throw new Error("the connection dropped");
    };
    const unread = off();
    await ask(unread, SENTENCES.publish_post);
    expect(unread.approved).toEqual([]);
  });
});
