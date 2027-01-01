// TASKS-TEDI 126: what is shown, and the press (specs/lex-shows-v1.md section 7).
// The rows are kept in memory here; ./showing.db.test.ts runs the same store
// on the database.

import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let stored: unknown[] = [];
let updated: unknown[] = [];
// The only reads of the module under test that aren't behind a seam: carryOut's own.
vi.mock("../../db", () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => stored }) }),
    update: () => ({ set: () => ({ where: () => ({ returning: async () => updated }) }) }),
  },
}));
vi.mock("../review-desk/post", () => ({
  postedWords: (t: string) => t.trim(),
  approveGoogleReply: async (a: { text: string }) => {
    calls.push(`review:${a.text}`);
    return { proposal_id: "p-review", result: "posted", message: "" };
  },
}));
vi.mock("../pipeline/followup-send", () => ({
  approveFollowUpEmail: async (a: { subject: string; bodySha256: string }) => {
    if (a.bodySha256 !== "sha-body") throw new Error("the email has changed since you read it");
    calls.push(`followup-approve:${a.subject}:${a.bodySha256}`);
  },
  sendFollowUpNow: async () => {
    calls.push("followup-send");
    return { result: "sent", message: "" };
  },
}));
vi.mock("../crm/campaign-send", () => ({
  approveCampaignEmail: async (a: { bodySha256: string }) => {
    calls.push(`campaign-approve:${a.bodySha256}`);
  },
  sendCampaignNow: async () => {
    calls.push("campaign-send");
    return { result: "held", message: "outbound email is off" };
  },
}));
vi.mock("../purchasing/send", () => ({
  sendPurchaseOrderNow: async () => {
    calls.push("order-send");
    return { result: "sent" };
  },
}));
vi.mock("../purchasing/cancel", () => ({
  sendPoCancellationNow: async () => {
    calls.push("cancel-send");
    return { result: "sent" };
  },
}));
vi.mock("../site/apply", () => ({
  applySiteChange: async () => {
    calls.push("site-apply");
    return {};
  },
}));

import type { Role } from "../auth/role-actions";
import type { ProposalRow } from "../proposals/service";
import { NOT_AS_APPROVED } from "../execution/providers/meta";
import { ACTION_RUNNERS } from "./actions";
import type { ActionRunner } from "./actions";
import type { AssistantChangeRow } from "./changes";
import { SHOW_RULES, actionRowKind } from "./show";
import type {
  ActionPayload,
  Carried,
  CarryOut,
  Draft,
  Facts,
  Reader,
  ShowSeams,
  ShowStore,
} from "./showing";
import {
  CLAIM_MS,
  NO_FACTS,
  carryOut,
  draftAction,
  keepShown,
  pressShown,
  readyToShow,
  stampOf,
  undoShown,
  viewsOf,
} from "./showing";

const T0 = Date.parse("2026-12-28T10:00:00.000Z");
const OWNER: Reader = { role: "owner", userId: "u-1", locale: "en" };
const as = (role: Role, userId: string | null = "u-2"): Reader => ({ role, userId, locale: "en" });
const LEAVING = ACTION_RUNNERS.filter((r) => SHOW_RULES[r].leaves !== "never");

const proposalOf = (over: Partial<ProposalRow> = {}): ProposalRow =>
  ({
    id: "p-1",
    profile_id: "prof",
    module: "pipeline",
    status: "pending",
    execute_not_before: null,
    action: { kind: "deal_followup", summary: "Follow up the bakery deal", detail: {} },
    ...over,
  }) as unknown as ProposalRow;

const draftOf = (text = "Hello Anna"): Draft => ({
  slot: "s-1",
  line: { key: "lex.shown.line.followUp", values: { who: "Anna" } },
  now: null,
  next: null,
  exact: {
    to: "Anna <anna@example.com>",
    where: "Google",
    when: { at: "2027-01-04T08:00:00.000Z", zone: "Europe/Budapest" },
    subject: "Your quote",
    text,
    amount: { kind: "stated", totals: [{ amount_minor: 45000, currency: "EUR" }], unpriced: 0 },
  },
  pin: "sha-body",
});

/** One business with its rows, its stored draft and what happened outside. */
function world() {
  const rows: AssistantChangeRow[] = [];
  const facts = new Map<string, Facts>();
  const sent: { runner: string; text: string | null }[] = [];
  const w = {
    rows,
    facts,
    sent,
    now: T0,
    draft: draftOf() as Draft | null,
    carry: null as null | (() => Promise<Carried>),
    seams: {} as ShowSeams,
  };
  const store: ShowStore = {
    row: async (profileId, id) => {
      const r = rows.find((x) => x.id === id && x.profile_id === profileId);
      return r ? { ...r } : null;
    },
    rows: async () => rows.map((r) => ({ ...r })),
    facts: async (list) =>
      new Map(list.flatMap((r) => (facts.has(r.id) ? [[r.id, facts.get(r.id)!] as const] : []))),
    add: async (n) => {
      for (const r of rows) {
        const same =
          r.payload.proposal_id === n.payload.proposal_id &&
          r.payload.review_id === n.payload.review_id;
        if (r.status === "prepared" && r.kind === actionRowKind(n.runner) && same) {
          r.status = "superseded";
        }
      }
      const row = {
        id: `row-${rows.length + 1}`,
        profile_id: n.profile_id,
        owner_utterance_id: n.owner_utterance_id,
        reply_utterance_id: n.reply_utterance_id,
        kind: actionRowKind(n.runner),
        status: n.status,
        summary: n.summary,
        current_text: null,
        proposed_text: null,
        link: "/x",
        payload: n.payload as unknown as Record<string, unknown>,
        basis: n.basis,
        result_text: n.result_text ?? null,
        result_ref: null,
        created_at: new Date(T0).toISOString(),
        decided_at: null,
      } as AssistantChangeRow;
      rows.push(row);
      return { ...row };
    },
    redraft: async (r, payload, basis) => {
      const live = rows.find((x) => x.id === r.id)!;
      if (live.status !== "prepared" || live.basis !== r.basis) return;
      Object.assign(live, { payload, basis });
    },
    claim: async (id, basis, at) => {
      const live = rows.find((x) => x.id === id)!;
      if (live.status !== "prepared" || live.basis !== basis) return false;
      Object.assign(live, { status: "queued", decided_at: at });
      return true;
    },
    settle: async (id, done) => {
      Object.assign(
        rows.find((x) => x.id === id)!,
        done,
      );
    },
    release: async (id, at) => {
      const live = rows.find((x) => x.id === id)!;
      if (live.status === "queued" && live.decided_at === at) {
        Object.assign(live, { status: "prepared", decided_at: null });
      }
    },
  };
  const carry: CarryOut = async ({ runner, payload }) => {
    if (w.carry) return w.carry();
    await new Promise((r) => setTimeout(r, 1)); // room for a second press
    sent.push({ runner, text: payload.draft.exact?.text ?? null });
    const row = rows.find((r) => r.status === "queued")!;
    facts.set(row.id, {
      proposal: proposalOf({ status: "executed" }),
      execution: run("succeeded"),
      email_approved: true,
    });
    return { kind: "approved", proposal_id: "p-1", why: null };
  };
  w.seams = {
    store,
    carryOut: carry,
    draft: async () => (w.draft === null ? null : { draft: w.draft, leaves: true }),
    now: () => new Date(w.now),
  };
  return w;
}

const run = (
  status: "running" | "succeeded" | "failed" | "undone",
  over: Partial<NonNullable<Facts["execution"]>> = {},
): NonNullable<Facts["execution"]> => ({
  id: "e-1",
  status,
  undo_payload: null,
  result: {},
  error: null,
  held_for: null,
  undone_by: null,
  started_at: new Date(T0).toISOString(),
  ...over,
});

async function shown(w: ReturnType<typeof world>, runner: ActionRunner = "deal_followups") {
  const ready = await readyToShow(
    {
      runner,
      utteranceId: "said-1",
      profileId: "prof",
      accountId: "acc",
      proposal: runner === "review_reply" ? null : proposalOf(),
      ...(runner === "review_reply" ? { review_id: "r-1", words: "Hello Anna" } : {}),
      subject: "Your quote",
    },
    w.seams,
  );
  if (!ready) throw new Error("nothing to show");
  const row = await keepShown({ ...ready, profileId: "prof", replyId: "reply-1" }, w.seams);
  if (runner !== "review_reply") {
    w.facts.set(row.id, { ...NO_FACTS, proposal: proposalOf() });
  }
  const [view] = await viewsOf([row], OWNER, w.seams);
  return { row, view: view! };
}
const press = (w: ReturnType<typeof world>, id: string, seen: unknown, who: Reader = OWNER) =>
  pressShown({ profileId: "prof", accountId: "acc", changeId: id, seen, who }, w.seams);

beforeEach(() => {
  calls.length = 0;
  stored = [];
  updated = [];
});

describe("before the press", () => {
  it.each(LEAVING)("%s is shown whole, waits, and nothing has gone out", async (runner) => {
    const w = world();
    const { row, view } = await shown(w, runner);
    expect(row.status).toBe("prepared");
    expect(view).toMatchObject({ state: "waiting", leaves: true, may_press: true, said: null });
    expect(view.reply_id).toBe("reply-1");
    expect(view.exact).toMatchObject({ to: "Anna <anna@example.com>", text: "Hello Anna" });
    expect(view.press).toBe(SHOW_RULES[runner].press);
    expect(view.stamp).toBe(stampOf(runner, draftOf()));
    expect(w.sent).toEqual([]);
  });

  it("offers no press on one with a part missing", async () => {
    const w = world();
    w.draft = { ...draftOf(), exact: { ...draftOf().exact!, to: null } };
    await expect(shown(w)).rejects.toThrow("nothing to show");
    expect(w.rows).toEqual([]);
  });

  it("gives way to a newer one for the same proposal, which alone can be pressed", async () => {
    const w = world();
    const first = await shown(w);
    w.draft = draftOf("Hello again");
    const second = await shown(w);
    expect((await press(w, first.row.id, first.view.stamp)).view.state).toBe("refused");
    expect(w.sent).toEqual([]);
    await press(w, second.row.id, second.view.stamp);
    expect(w.sent).toEqual([{ runner: "deal_followups", text: "Hello again" }]);
  });

  it("a review reply is written in under the review, in the words that would be posted", async () => {
    stored = [{ reviewer: "Anna", stars: 2, at: "2026-12-20T09:00:00Z" }] as never;
    const ask = (words?: string) =>
      draftAction("review_reply", {
        profileId: "prof",
        accountId: "acc",
        proposal: null,
        review_id: "r-1",
        ...(words ? { words } : {}),
      });
    const drafted = await ask(" Sorry, Anna. ");
    expect(drafted!.draft.next).toBe("Sorry, Anna.");
    expect(drafted!.draft.exact!.text).toBe(drafted!.draft.next);
    expect(await ask()).toBeNull();
  });

  it("says it in the reader's language, with one stamp for everyone", async () => {
    const w = world();
    const { row, view } = await shown(w);
    const [german] = await viewsOf([row], { ...OWNER, locale: "de-DE" }, w.seams);
    expect(german!.line).not.toBe(view.line);
    expect(german!.exact!.when).not.toBe(view.exact!.when);
    expect(german!.stamp).toBe(view.stamp);
    // Nine in Budapest, where the business is, whatever clock the server keeps.
    expect(view.exact!.when).toMatch(/0?9:00/);
  });
});

describe("the press", () => {
  it.each(LEAVING)("%s: carries out exactly what was shown, once", async (runner) => {
    const w = world();
    const { row, view } = await shown(w, runner);
    const done = await press(w, row.id, view.stamp);
    expect(done.view.state).toBe("done");
    const again = await press(w, row.id, view.stamp);
    expect(again.view.state).toBe("done");
    expect(w.sent).toEqual([{ runner, text: "Hello Anna" }]);
  });

  it("two presses at the same time send once", async () => {
    const w = world();
    const { row, view } = await shown(w);
    await Promise.all([
      press(w, row.id, view.stamp),
      press(w, row.id, view.stamp),
      press(w, row.id, view.stamp),
    ]);
    expect(w.sent).toHaveLength(1);
  });

  it("a draft that changed is shown again, not sent; the press on that one sends it", async () => {
    const w = world();
    const { row, view } = await shown(w);
    w.draft = draftOf("Hello Anna, at a new price");
    const moved = await press(w, row.id, view.stamp);
    expect(moved.view.state).toBe("moved");
    expect(moved.view.exact!.text).toBe("Hello Anna, at a new price");
    expect(moved.view.stamp).not.toBe(view.stamp);
    expect(w.sent).toEqual([]);
    // The old page presses again with what it still has on screen.
    expect((await press(w, row.id, view.stamp)).view.state).toBe("moved");
    expect(w.sent).toEqual([]);
    await press(w, row.id, moved.view.stamp);
    expect(w.sent).toEqual([{ runner: "deal_followups", text: "Hello Anna, at a new price" }]);
  });

  it("a change that can't be read in the parts (a photo, a setting) counts too", async () => {
    const w = world();
    const { row, view } = await shown(w, "publish_post");
    w.draft = { ...draftOf(), pin: "another photo" };
    expect((await press(w, row.id, view.stamp)).view.state).toBe("moved");
    expect(w.sent).toEqual([]);
  });

  it.each([undefined, null, "", "yes, send it", {}])(
    "a press that doesn't say what was on screen (%s) sends nothing",
    async (seen) => {
      const w = world();
      const { row } = await shown(w);
      expect((await press(w, row.id, seen)).view.state).toBe("moved");
      expect(w.sent).toEqual([]);
    },
  );

  it("one that can't be worked out any more isn't sent, and still waits", async () => {
    const w = world();
    const { row, view } = await shown(w);
    w.draft = null;
    const out = await press(w, row.id, view.stamp);
    expect(out.view.state).toBe("refused");
    expect(out.view.said).toContain("nothing went out");
    expect(w.rows[0]!.status).toBe("prepared");
    expect(w.sent).toEqual([]);
  });

  it("another business's row isn't found", async () => {
    const w = world();
    const { row, view } = await shown(w);
    await expect(
      pressShown(
        { profileId: "other", accountId: "acc", changeId: row.id, seen: view.stamp, who: OWNER },
        w.seams,
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(w.sent).toEqual([]);
  });
});

describe("who may press", () => {
  it.each(LEAVING)("%s: a viewer's press is refused and nothing goes out", async (runner) => {
    const w = world();
    const { row, view } = await shown(w, runner);
    await expect(press(w, row.id, view.stamp, as("viewer"))).rejects.toMatchObject({ status: 403 });
    const views = await viewsOf(w.rows, as("viewer"), w.seams);
    expect(views.every((v) => !v.may_press)).toBe(true);
    expect(w.sent).toEqual([]);
  });

  it("nobody signed in: refused, even as the owner of an intake", async () => {
    const w = world();
    const { row, view } = await shown(w);
    await expect(press(w, row.id, view.stamp, as("owner", null))).rejects.toMatchObject({
      status: 401,
    });
    expect(w.sent).toEqual([]);
  });

  it("a manager may press an email, and neither sees nor presses a payment", async () => {
    const w = world();
    const email = await shown(w);
    await press(w, email.row.id, email.view.stamp, as("manager"));
    expect(w.sent).toHaveLength(1);
    const pay = await shown(w, "prepared_payment");
    expect(await viewsOf([pay.row], as("manager"), w.seams)).toEqual([]);
    expect(await viewsOf([pay.row], OWNER, w.seams)).toHaveLength(1);
    await expect(press(w, pay.row.id, pay.view.stamp, as("manager"))).rejects.toMatchObject({
      status: 403,
    });
    expect(w.sent).toHaveLength(1);
  });
});

describe("when it doesn't go through", () => {
  it("a refusal before the yes says why, and it still waits", async () => {
    const w = world();
    const { row, view } = await shown(w);
    w.carry = async () => ({ kind: "not_approved", why: "the emergency stop is on" });
    const out = await press(w, row.id, view.stamp);
    expect(out.view).toMatchObject({ state: "refused", said: "the emergency stop is on" });
    expect(w.rows[0]!.status).toBe("prepared");
    w.carry = null;
    await press(w, row.id, view.stamp);
    expect(w.sent).toHaveLength(1);
  });

  it("approved and held says so, and the press isn't offered again", async () => {
    const w = world();
    const { row, view } = await shown(w);
    w.carry = async () => {
      w.facts.set(row.id, {
        proposal: proposalOf({ status: "approved" }),
        execution: null,
        email_approved: true,
      });
      return { kind: "approved", proposal_id: "p-1", why: "outbound email is off" };
    };
    const out = await press(w, row.id, view.stamp);
    expect(out.view.state).toBe("done");
    expect(out.view.said).toContain("outbound email is off");
    w.carry = null;
    await press(w, row.id, view.stamp);
    expect(w.sent).toEqual([]);
  });

  it("a held post is given its reason, never a time; one that isn't held gets its time", async () => {
    const at = { status: "approved", execute_not_before: "2026-12-30T08:00:00.000Z" } as const;
    for (const plan of [true, false]) {
      const w = world();
      const { row } = await shown(w, "publish_post");
      Object.assign(w.rows[0]!, { status: "queued" });
      w.facts.set(row.id, {
        proposal: proposalOf({ module: "content", ...at }),
        execution: null,
        email_approved: false,
        ...(plan ? { hold: { reason: "plan", until: null } as const } : {}),
      });
      const before = process.env.SESSION_D_REAL_WRITES;
      process.env.SESSION_D_REAL_WRITES = "on";
      const [view] = await viewsOf(w.rows, OWNER, w.seams);
      if (before === undefined) delete process.env.SESSION_D_REAL_WRITES;
      else process.env.SESSION_D_REAL_WRITES = before;
      if (plan) expect(view!.said).toMatch(/^Approved\. On your plan ScaleX only practises/);
      else expect(view!.said).toMatch(/It goes out .*December 30/);
    }
  });

  it("an error after the yes was recorded is never read as nothing done", async () => {
    const w = world();
    const { row, view } = await shown(w);
    w.carry = async () => {
      w.facts.set(row.id, {
        proposal: proposalOf({ status: "approved" }),
        execution: run("running"),
        email_approved: true,
      });
      throw new Error("the connection dropped");
    };
    const out = await press(w, row.id, view.stamp);
    expect(out.view.state).toBe("done");
    expect(out.view.said).toContain("being carried out");
    w.carry = null;
    await press(w, row.id, view.stamp);
    expect(w.sent).toEqual([]);
  });

  it("a server that stopped before the yes: it waits again after two minutes, not before", async () => {
    const w = world();
    const { row, view } = await shown(w);
    Object.assign(w.rows[0]!, { status: "queued", decided_at: new Date(T0).toISOString() });
    w.now = T0 + CLAIM_MS - 1;
    expect((await press(w, row.id, view.stamp)).view.state).toBe("done");
    expect(w.sent).toEqual([]);
    w.now = T0 + CLAIM_MS;
    expect((await viewsOf(w.rows, OWNER, w.seams))[0]!.state).toBe("waiting");
    await press(w, row.id, view.stamp);
    expect(w.sent).toHaveLength(1);
  });

  it("an execution nobody can answer for is never offered a second press", async () => {
    const w = world();
    const { row, view } = await shown(w);
    Object.assign(w.rows[0]!, { status: "queued", decided_at: new Date(T0).toISOString() });
    w.facts.set(row.id, {
      proposal: proposalOf({ status: "approved" }),
      execution: run("running"),
      email_approved: true,
    });
    w.now = T0 + 24 * 3_600_000;
    const out = await press(w, row.id, view.stamp);
    expect(out.view.state).toBe("refused");
    expect(out.view.said).toContain("can't tell whether");
    expect(w.sent).toEqual([]);
  });

  it("a failed one says the engine's own words", async () => {
    const w = world();
    const { row } = await shown(w);
    w.facts.set(row.id, {
      proposal: proposalOf({ status: "approved" }),
      execution: run("failed", { error: "the page has changed" }),
      email_approved: true,
    });
    const [view] = await viewsOf(w.rows, OWNER, w.seams);
    expect(view).toMatchObject({ state: "refused", said: "the page has changed" });
  });

  it("decided somewhere else meanwhile: read as it is, not done twice", async () => {
    const w = world();
    const { row, view } = await shown(w, "ad_changes");
    w.facts.set(row.id, { ...NO_FACTS, proposal: proposalOf({ status: "rejected" }) });
    const out = await press(w, row.id, view.stamp);
    expect(out.view.state).toBe("refused");
    expect(w.sent).toEqual([]);
  });

  it("an order that was refused as not sent is never said to be sent", async () => {
    const w = world();
    const { row } = await shown(w, "purchase_order");
    w.facts.set(row.id, {
      proposal: proposalOf({ status: "executed" }),
      execution: run("succeeded", { result: { sent: false } }),
      email_approved: false,
    });
    const [view] = await viewsOf(w.rows, OWNER, w.seams);
    expect(view!.state).toBe("refused");
    expect(view!.said).toContain("hasn't gone out");
  });
});

describe("the module's own path, on the press", () => {
  const input = (runner: ActionRunner, over: Partial<ActionPayload> = {}) => ({
    profileId: "prof",
    accountId: "acc",
    userId: "u-1",
    role: "owner" as const,
    runner,
    payload: {
      utterance_id: "said-1",
      proposal_id: "p-1",
      subject: "Your quote",
      leaves: true,
      draft: draftOf(),
      ...over,
    },
  });
  const seams = (on: boolean): ShowSeams => ({
    lexActsOn: async () => on,
    approveOnWord: async (a) => {
      calls.push(`on-word:${a.utteranceId}`);
      return a.proposals.map((p) => ({ id: p.id, summary: "" }));
    },
    approveProposal: (async () => {
      calls.push("click");
      return proposalOf({ status: "approved" });
    }) as unknown as NonNullable<ShowSeams["approveProposal"]>,
  });

  it("emails: approves the exact email by its hash, then sends", async () => {
    await carryOut(input("deal_followups"), seams(true));
    expect(calls).toEqual(["followup-approve:Your quote:sha-body", "followup-send"]);
    calls.length = 0;
    const held = await carryOut(input("customer_emails"), seams(true));
    expect(calls).toEqual(["campaign-approve:sha-body", "campaign-send"]);
    expect(held).toMatchObject({ kind: "approved", why: "outbound email is off" });
  });

  it("an email whose body isn't the one shown is never sent", async () => {
    const other = { ...draftOf(), pin: "sha-other" };
    await expect(carryOut(input("deal_followups", { draft: other }), seams(true))).rejects.toThrow(
      "changed since you read it",
    );
    expect(calls).toEqual([]);
  });

  it("a review reply posts the words that were shown", async () => {
    await carryOut(input("review_reply", { review_id: "r-1", words: "Hello Anna" }), seams(true));
    expect(calls).toEqual(["review:Hello Anna"]);
  });

  it.each([
    ["purchase_order", "order-send"],
    ["cancel_order", "cancel-send"],
    ["site_change", "site-apply"],
  ] as const)("%s: the yes first, then its own second step", async (runner, step) => {
    stored = [proposalOf()];
    await carryOut(input(runner), seams(true));
    expect(calls).toEqual(["on-word:said-1", step]);
  });

  it("records a click, not a word, when Lex doesn't act on the word", async () => {
    stored = [proposalOf()];
    await carryOut(input("ad_changes"), seams(false));
    expect(calls).toEqual(["click"]);
  });

  it("without the yes, the second step never runs", async () => {
    stored = [proposalOf()];
    const out = await carryOut(input("purchase_order"), {
      ...seams(true),
      approveOnWord: async (a) => {
        a.onRefused?.("p-1", new Error("this proposal has expired"));
        return [];
      },
    });
    expect(out).toEqual({ kind: "not_approved", why: "this proposal has expired" });
    expect(calls).toEqual([]);
  });

  it("another business's proposal is refused", async () => {
    stored = [proposalOf({ profile_id: "other" })];
    expect(await carryOut(input("purchase_order"), seams(true))).toMatchObject({
      kind: "not_approved",
    });
    expect(calls).toEqual([]);
  });

  it("a post that changed between the check and the yes loses its approval", async () => {
    stored = [proposalOf()];
    updated = [{ id: "s-1" }];
    const out = await carryOut(input("publish_post"), seams(true));
    expect(out).toMatchObject({ kind: "approved", why: NOT_AS_APPROVED });
  });
});

describe("an answer customers will read", () => {
  const answer = (over: Partial<AssistantChangeRow> = {}): AssistantChangeRow =>
    ({
      id: "c-1",
      profile_id: "prof",
      owner_utterance_id: "said-1",
      reply_utterance_id: "reply-1",
      kind: "knowledge_answer",
      status: "prepared",
      summary: "Answer “Do you deliver?”",
      current_text: null,
      proposed_text: "Yes, within 10 km.",
      link: "/support?focus=knowledge",
      payload: { question: "Do you deliver?", answer: "Yes, within 10 km." },
      basis: null,
      result_text: null,
      result_ref: null,
      created_at: new Date(T0).toISOString(),
      decided_at: null,
      ...over,
    }) as unknown as AssistantChangeRow;
  const setup = (rules: string[] = []) => {
    const w = world();
    w.rows.push(answer());
    const done: string[] = [];
    const seams: ShowSeams = {
      ...w.seams,
      lexActsOn: async () => true,
      confirmChange: async () => {
        done.push("confirm");
        const live = w.rows[0]!;
        if (live.status !== "prepared") return { ...live };
        Object.assign(live, { status: "queued", result_ref: "proposal:p-9" });
        w.facts.set("c-1", {
          ...NO_FACTS,
          proposal: proposalOf({
            id: "p-9",
            module: "support",
            action: { kind: "support_knowledge", detail: { manual_limits: rules } },
          }),
        });
        return { ...live };
      },
      approveOnWord: async (a) => {
        const f = w.facts.get("c-1")!;
        if (f.proposal!.status !== "pending") return [];
        done.push("approve");
        w.facts.set("c-1", { ...f, proposal: { ...f.proposal!, status: "approved" } });
        return a.proposals.map((p) => ({ id: p.id, summary: "" }));
      },
      publishAnswer: async () => {
        done.push("publish");
        const f = w.facts.get("c-1")!;
        w.facts.set("c-1", { ...f, proposal: { ...f.proposal!, status: "executed" } });
      },
    };
    const go = (seen: unknown, who: Reader = OWNER) =>
      pressShown({ profileId: "prof", accountId: "acc", changeId: "c-1", seen, who }, seams);
    return { w, seams, done, go };
  };

  it("one press confirms, approves and publishes it, once", async () => {
    const { w, seams, done, go } = setup();
    const [view] = await viewsOf(w.rows, OWNER, seams);
    expect(view).toMatchObject({ state: "waiting", press: "publish", leaves: true });
    expect(view!.exact!.text).toBe("Do you deliver?\nYes, within 10 km.");
    const out = await go(view!.stamp);
    expect(out.view.state).toBe("done");
    expect(out.view.said).toContain("published");
    await go(view!.stamp);
    expect(done).toEqual(["confirm", "approve", "publish"]);
  });

  it("a rule of theirs that code can't check is quoted before the yes, never after it", async () => {
    const { w, seams, done, go } = setup(["never promise delivery times"]);
    const [view] = await viewsOf(w.rows, OWNER, seams);
    const first = await go(view!.stamp);
    expect(first.view.state).toBe("waiting");
    expect(first.view.line).toContain("never promise delivery times");
    expect(first.change?.result_text).toContain("never promise delivery times");
    expect(done).toEqual(["confirm"]);
    // The stamp from before the rule was there approves nothing.
    expect((await go(view!.stamp)).view.state).toBe("moved");
    expect(done).toEqual(["confirm"]);
    expect((await go(first.view.stamp)).view.state).toBe("done");
    expect(done).toEqual(["confirm", "approve", "publish"]);
  });

  it("a stamp of something else publishes nothing", async () => {
    const { done, go } = setup();
    expect((await go("another answer")).view.state).toBe("moved");
    expect(done).toEqual([]);
  });

  it("an old page's click, without what was on screen, only queues it as before", async () => {
    const { done, go } = setup();
    await go(undefined);
    expect(done).toEqual(["confirm"]);
  });

  it("a viewer can't publish it", async () => {
    const { w, seams, done, go } = setup();
    const [view] = await viewsOf(w.rows, OWNER, seams);
    await expect(go(view!.stamp, as("viewer"))).rejects.toMatchObject({ status: 403 });
    expect(done).toEqual([]);
  });
});

describe("undo", () => {
  const setup = async (runner: ActionRunner, over: Partial<NonNullable<Facts["execution"]>>) => {
    const w = world();
    const { row } = await shown(w, runner);
    w.facts.set(row.id, {
      proposal: proposalOf({ status: "executed" }),
      execution: run("succeeded", over),
      email_approved: true,
    });
    const undone: string[] = [];
    const seams: ShowSeams = {
      ...w.seams,
      undo: async (r) => {
        undone.push(r.id);
        w.facts.set(r.id, {
          proposal: proposalOf({ status: "executed" }),
          execution: run("undone", { undone_by: "u-1" }),
          email_approved: true,
        });
      },
    };
    const go = (who: Reader = OWNER) =>
      undoShown({ profileId: "prof", accountId: "acc", changeId: row.id, who }, seams);
    return { w, row, seams, undone, go };
  };

  it("puts back a website change, and says so", async () => {
    const { w, seams, undone, row, go } = await setup("site_change", {
      undo_payload: { before: "x" },
    });
    expect((await viewsOf(w.rows, OWNER, seams))[0]!.can_undo).toBe(true);
    const out = await go();
    expect(undone).toEqual([row.id]);
    expect(out.view.can_undo).toBe(false);
    expect(out.view.said).toContain("as it was before");
    await expect(go()).rejects.toMatchObject({ status: 409 });
  });

  it("is never offered on an email, and refused if asked for", async () => {
    const { w, seams, undone, go } = await setup("deal_followups", { undo_payload: null });
    expect((await viewsOf(w.rows, OWNER, seams))[0]!.can_undo).toBe(false);
    await expect(go()).rejects.toMatchObject({ status: 409 });
    expect(undone).toEqual([]);
  });

  it("a viewer can't", async () => {
    const { w, seams, undone, go } = await setup("site_change", { undo_payload: { before: "x" } });
    expect((await viewsOf(w.rows, as("viewer"), seams))[0]!.can_undo).toBe(false);
    await expect(go(as("viewer"))).rejects.toMatchObject({ status: 403 });
    expect(undone).toEqual([]);
  });
});
