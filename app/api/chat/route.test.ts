// The shared thread with Lex, read by each role: a payment's words are the owner's.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const said = (
  id: string,
  role: "owner" | "system",
  text: string,
  intent: string | null = null,
) => ({
  id,
  role,
  text,
  intent,
  at: "2026-12-27T10:00:00.000Z",
});

let who: { role: string } | null = null;
let thread: ReturnType<typeof said>[] = [];
let locale = "en";
let rows: object[] = [];

vi.mock("../../../lib/auth/access", () => ({
  resolveAccess: async () => ({
    profile_id: "p-1",
    account_id: "acc-1",
    owned: who !== null,
    session: who && { account_id: "acc-1", user_id: "u-1", email: "o@x", role: who.role },
  }),
}));
vi.mock("../../../lib/chat/service", () => ({
  ChatError: class extends Error {},
  postMessage: async () => undefined,
  readThread: async () => thread,
}));
vi.mock("../../../lib/assistant/changes", () => ({
  ChangeError: class extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  },
  listChanges: async () => rows,
}));
vi.mock("../../../lib/assistant/name-store", () => ({ assistantNameOf: async () => "Lex" }));
const asked: { how: string; seen?: unknown; who: unknown }[] = [];
let refusal: { message: string; status: number } | null = null;
let card: object | null = null;
const view = (id: string) => ({ id, subject: "deal_followups", state: "done" });
const answer = async (how: string, a: { changeId: string; seen?: unknown; who: unknown }) => {
  asked.push({ how, who: a.who, ...("seen" in a ? { seen: a.seen } : {}) });
  if (refusal) throw new ChangeError(refusal.message, refusal.status);
  return { view: view(a.changeId), change: card };
};
vi.mock("../../../lib/assistant/showing", () => ({
  viewsOf: async (list: { id: string }[], reader: { role: string | null }) =>
    list.map((r) => ({ ...view(r.id), may_press: reader.role !== "viewer" })),
  pressShown: (a: Parameters<typeof answer>[1]) => answer("press", a),
  undoShown: (a: Parameters<typeof answer>[1]) => answer("undo", a),
}));
vi.mock("../../../lib/i18n/server", () => ({ requestLocale: async () => locale }));

const { ChangeError } = await import("../../../lib/assistant/changes");
const { GET, POST } = await import("./route");
const send = (body: object) =>
  POST(
    new NextRequest("http://localhost/api/chat", { method: "POST", body: JSON.stringify(body) }),
  );
const texts = async (): Promise<string[]> =>
  ((await (await GET()).json()) as { turns: { text: string }[] }).turns.map((t) => t.text);

const ASKED =
  "Prepare a payment of 450 EUR to Kovács Kft, IBAN HU•• •••• 0000, reference invoice 1234";
const ANSWER = "Done. [/payments]\n\nKovács Kft, HU•• •••• 0000\n450.00 EUR · invoice 1234";
const HIDDEN = "Only an owner can see payments and their bank files.";

beforeEach(() => {
  who = { role: "manager" };
  locale = "en";
  thread = [];
  rows = [];
  asked.length = 0;
  refusal = null;
  card = null;
});

describe("GET /api/chat", () => {
  it("leaves a payment's words out for a manager and a viewer, and nothing else", async () => {
    thread = [
      said("1", "owner", "What's my margin?", "ask"),
      said("2", "system", "About 31%."),
      said("3", "owner", ASKED, "request"),
      said("4", "system", ANSWER),
    ];
    for (const role of ["manager", "viewer"]) {
      who = { role };
      expect(await texts(), role).toEqual(["What's my margin?", "About 31%.", HIDDEN, HIDDEN]);
    }
  });

  it("gives them whole to the owner, and to the one person of a business not signed up yet", async () => {
    thread = [said("3", "owner", ASKED, "request"), said("4", "system", ANSWER)];
    who = { role: "owner" };
    expect(await texts()).toEqual([ASKED, ANSWER]);
    who = null;
    expect(await texts()).toEqual([ASKED, ANSWER]);
  });

  it("finds the answer when someone else wrote in between, or the message is too old to be here", async () => {
    thread = [
      said("0", "system", ANSWER),
      said("1", "owner", ASKED, "request"),
      said("2", "owner", "Is it busy today?", "ask"),
      said("3", "system", "Quieter than usual."),
      said("4", "system", ANSWER),
    ];
    expect((await texts()).join("\n")).not.toContain("450");
    expect((await texts())[2]).toBe("Is it busy today?");
  });

  it("covers money it refused to move and a payment still missing something, not a rule or another request", async () => {
    thread = [
      said("1", "owner", "Transfer 900 euros to the landlord", "request"),
      said("2", "system", "I never move money. [/payments]"),
      said("3", "owner", "Prepare a payment of 80 euros", "request"),
      said("4", "system", "I need the account. [/payments]"),
      said("5", "owner", "Never transfer money over 500 euros", "limit"),
      said("6", "system", "I drafted that rule."),
      said("7", "owner", "Order 20 bags of flour from the mill", "request"),
      said("8", "system", "Drafted. [/stock]"),
    ];
    const out = await texts();
    expect(out.slice(0, 4)).toEqual([HIDDEN, HIDDEN, HIDDEN, HIDDEN]);
    expect(out.slice(4)).toEqual(thread.slice(4).map((t) => t.text));
  });

  it("says so in the reader's language", async () => {
    locale = "de-DE";
    thread = [said("3", "owner", ASKED, "request")];
    const [line] = await texts();
    expect(line).not.toBe(HIDDEN);
    expect(line).not.toContain("450");
    expect(line).not.toBe("");
  });
});

// TASKS-TEDI 126: what Lex shows, the press and the undo.
describe("what Lex shows", () => {
  const row = (id: string, kind: string) => ({
    id,
    kind,
    status: "prepared",
    summary: "drafted",
    link: "/support",
    payload: {},
    reply_utterance_id: "2",
    current_text: null,
    proposed_text: null,
    result_text: null,
  });

  it("GET gives every row to show, and a card only for a change", async () => {
    rows = [row("a", "goal"), row("b", "do.deal_followups")];
    const body = (await (await GET()).json()) as {
      changes: { id: string }[];
      showing: { id: string }[];
    };
    expect(body.changes.map((c) => c.id)).toEqual(["a"]);
    expect(body.showing.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("a press carries what was on screen and who pressed it, and answers with the row", async () => {
    const res = await send({ action: "confirm", change_id: "b", seen: "stamp-1" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ change: null, showing: [view("b")] });
    expect(asked).toEqual([
      {
        how: "press",
        seen: "stamp-1",
        who: { role: "manager", userId: "u-1", locale: "en", assistant: "Lex" },
      },
    ]);
  });

  it("an old page's press has no stamp, and nothing is made up for it", async () => {
    await send({ action: "confirm", change_id: "b" });
    expect(asked[0]!.seen).toBeUndefined();
  });

  it("a refusal keeps its words and its status", async () => {
    refusal = { message: "Only a manager or an owner can decide proposals.", status: 403 };
    const res = await send({ action: "confirm", change_id: "b", seen: "stamp-1" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: refusal.message });
  });

  it("undo is its own action, and neither does anything without a row", async () => {
    await send({ action: "undo", change_id: "b" });
    expect(asked.map((a) => a.how)).toEqual(["undo"]);
    expect((await send({ action: "undo" })).status).toBe(422);
    expect((await send({ action: "confirm" })).status).toBe(422);
    expect(asked).toHaveLength(1);
  });
});
