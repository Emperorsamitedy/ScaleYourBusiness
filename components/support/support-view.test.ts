import { describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import { trFor } from "../../lib/i18n/server-tr";
import { hiddenSeenBy } from "../../lib/support-desk/social-rules";
import {
  answerByWords,
  clusterBars,
  conversationWord,
  hideWhoWords,
  inboxKind,
  kindsThere,
  socialWord,
  standingSegs,
  supportHeadline,
  ticketLine,
  toCopy,
  waitingBars,
  waitingTitle,
  webLink,
  whenShort,
  wroteSince,
} from "./support-view";

describe("hiding a comment (TASKS-TEDI 190)", () => {
  it("the screen says before the press what the proposal says after it", () => {
    for (const p of ["instagram", "facebook", "tiktok"] as const) {
      expect(hideWhoWords(p)).toBe(hiddenSeenBy(p));
    }
  });

  it("names the writer's friends on Facebook and nowhere else, in every language", () => {
    for (const locale of LOCALES) {
      const tr = trFor(locale, "support");
      expect(hideWhoWords("facebook", tr), locale).not.toBe(hideWhoWords("instagram", tr));
      expect(hideWhoWords("tiktok", tr), locale).toBe(hideWhoWords("instagram", tr));
      expect(hideWhoWords("facebook", tr), locale).toMatch(
        /friends|Freunde|amigos|amis|ismerősei|друзья|好友/,
      );
      expect(hideWhoWords("instagram", tr), locale).not.toMatch(
        /friends|Freunde|amigos|amis|ismerősei|друзья|好友/,
      );
    }
  });
});

describe("they wrote again (TASKS-TEDI 190)", () => {
  const lines = [
    { id: "a", at: "2027-01-02T09:00:00Z" },
    { id: "b", at: "2027-01-02T10:00:00Z" },
  ];
  const reply = (status: "drafted" | "approved" | "sent", seen_id: string | null) => ({
    status,
    seen_id,
    created_at: "2027-01-02T09:30:00Z",
  });
  const last = (id: string, at: string) => ({ last_in_id: id, last_in_at: at, lines });

  it("after a draft, and after the yes to an answer that hasn't gone", () => {
    expect(wroteSince(reply("drafted", null), last("b", lines[1]!.at))).toBe(true);
    expect(wroteSince(reply("approved", "a"), last("b", lines[1]!.at))).toBe(true);
  });

  it("not when the answer is to their newest, when they took one back, or once it is sent", () => {
    expect(wroteSince(reply("drafted", null), last("a", lines[0]!.at))).toBe(false);
    expect(wroteSince(reply("approved", "b"), last("b", lines[1]!.at))).toBe(false);
    expect(wroteSince(reply("approved", "b"), last("a", lines[0]!.at))).toBe(false);
    expect(wroteSince(reply("sent", "a"), last("b", lines[1]!.at))).toBe(false);
    expect(wroteSince(reply("approved", "a"), { last_in_id: null, last_in_at: null, lines })).toBe(
      false,
    );
  });
});

describe("supportHeadline and waitingTitle", () => {
  it("states the rule only when there is something approved to say", () => {
    expect(supportHeadline(3, 0)).toBe("The assistant only says what you approved.");
    expect(supportHeadline(0, 0)).toBe("Nothing approved yet, so every question comes to you");
    expect(supportHeadline(3, 4)).toBe("4 messages waiting for you");
  });

  it("counts the messages waiting", () => {
    expect(waitingTitle(0)).toBe("No messages waiting for you");
    expect(waitingTitle(1)).toBe("1 message waiting for you");
    expect(waitingTitle(12)).toBe("12 messages waiting for you");
  });
});

describe("conversationWord", () => {
  it("puts an open ticket first, whatever the conversation says", () => {
    expect(conversationWord("escalated", { status: "open", reason: "no_answer" })).toEqual({
      word: "waiting for you",
      tone: "drift",
    });
    expect(conversationWord("escalated", { status: "answered", reason: "no_answer" }).tone).toBe(
      "ok",
    );
  });

  it("falls back to the conversation's own status", () => {
    expect(conversationWord("open", null).word).toBe("open");
    expect(conversationWord("escalated", null).word).toBe("handed to you");
  });
});

describe("whenShort", () => {
  const now = new Date("2026-10-17T15:00:00");
  it("shows a time today and a date long ago", () => {
    expect(whenShort("2026-10-17T13:52:00", now)).toBe("13:52");
    expect(whenShort("2026-08-02T10:00:00", now)).toBe("2 Aug");
  });
});

describe("replyStateWord (P4-10)", () => {
  it("says an unknown send is unconfirmed, never in progress, and only a sent reply is sent", async () => {
    const { replyStateWord } = await import("./support-view");
    expect(replyStateWord("sending")).toEqual({
      word: "unconfirmed · may have sent",
      tone: "alarm",
    });
    expect(replyStateWord("approved").word).toBe("approved · not sent");
    expect(replyStateWord("sent")).toEqual({ word: "sent", tone: "ok" });
    expect(replyStateWord("failed").word).toBe("not sent");
  });
});

describe("ticketLine (P4-11)", () => {
  const now = new Date("2026-10-19T12:00:00Z");
  const base = {
    channel: "email" as const,
    status: "open" as const,
    from: "Ana Kovács",
    has_address: true,
    summary: "Where is my order?",
    waiting_since: "2026-10-18T09:00:00Z",
  };

  it("says how long they've waited and how it stands, in words with figures", async () => {
    const { ticketLine } = await import("./support-view");
    expect(ticketLine(base, now, 24)).toEqual({
      channel: "Email",
      who: "Ana Kovács",
      what: "Where is my order?",
      waited: "27 h",
      flag: "Overdue",
      detail: "3 h over",
      tone: "alarm",
    });
    expect(ticketLine(base, now, 48)).toMatchObject({
      flag: "In time",
      detail: "21 h left",
      tone: "ok",
    });
    expect(ticketLine(base, now, null)).toMatchObject({
      flag: "No reply time set",
      detail: "",
      waited: "27 h",
    });
  });

  it("names a chat ticket with no address, and stops the clock once we replied or it's closed", async () => {
    const { ticketLine } = await import("./support-view");
    expect(
      ticketLine({ ...base, channel: "chat", from: null, has_address: false }, now, 24).who,
    ).toBe("no address");
    expect(ticketLine({ ...base, waiting_since: null }, now, 24)).toMatchObject({
      flag: "You replied",
      waited: "",
    });
    expect(ticketLine({ ...base, status: "answered" }, now, 24)).toMatchObject({
      flag: "Answered",
      waited: "",
    });
  });
});

describe("the tickets, drawn", () => {
  const now = new Date("2026-10-19T12:00:00Z");
  const ticket = (id: string, over: Partial<Parameters<typeof waitingBars>[0][number]> = {}) => ({
    id,
    channel: "email" as const,
    status: "open" as const,
    from: `Customer ${id}`,
    has_address: true,
    summary: "Where is my order?",
    waiting_since: "2026-10-18T09:00:00Z" as string | null,
    ...over,
  });

  it("counts tickets by where they stand, and draws nothing from none", () => {
    const segs = standingSegs(
      [
        ticket("a"),
        ticket("b"),
        ticket("c", { waiting_since: null }),
        ticket("d", { status: "answered" }),
        ticket("e", { status: "closed", waiting_since: null }),
      ],
      (s) => s,
    );
    expect(segs.map((s) => [s.key, s.value, s.tone])).toEqual([
      ["waiting", 2, "drift"],
      ["replied", 1, "hollow"],
      ["answered", 1, "ok"],
      ["closed", 1, "soft"],
    ]);
    expect(segs.reduce((n, s) => n + s.value, 0)).toBe(5);
    expect(standingSegs([], (s) => s)).toEqual([]);
  });

  it("bars only who is waiting, longest first, and marks the ones past the reply time", () => {
    const out = waitingBars(
      [
        ticket("late"),
        ticket("fresh", { waiting_since: "2026-10-19T09:00:00Z", channel: "chat", from: null }),
        ticket("ours", { waiting_since: null }),
        ticket("done", { status: "answered" }),
      ],
      now,
      24,
    );
    expect(out.total).toBe(2);
    expect(out.rows).toEqual([
      {
        key: "late",
        who: "Customer late",
        channel: "Email",
        hours: 27,
        display: "27 h",
        tone: "drift",
      },
      { key: "fresh", who: "Customer", channel: "Chat", hours: 3, display: "3 h", tone: "ink" },
    ]);
    // With no reply time set there is no target to be past.
    expect(waitingBars([ticket("late")], now, null).rows[0]?.tone).toBe("ink");
  });

  it("draws no waiting bars when nobody waits, and keeps to the eight longest", () => {
    expect(waitingBars([], now, 24)).toEqual({ rows: [], total: 0 });
    expect(waitingBars([ticket("ours", { waiting_since: null })], now, 24).rows).toEqual([]);
    const many = Array.from({ length: 11 }, (_, i) =>
      ticket(`t${i}`, { waiting_since: `2026-10-19T${String(i).padStart(2, "0")}:00:00Z` }),
    );
    const out = waitingBars(many, now, 24);
    expect(out.total).toBe(11);
    expect(out.rows).toHaveLength(8);
    expect(out.rows[0]?.key).toBe("t0");
    expect(out.rows[7]?.key).toBe("t7");
  });

  it("orders the clustered questions by how many asked, and draws nothing from none", () => {
    const out = clusterBars([
      { question: "Do you ship abroad?", members: ["1", "2", "3"] },
      { question: "Where is my order?", members: ["4", "5", "6", "7", "8"] },
    ]);
    expect(out.map((c) => [c.question, c.count])).toEqual([
      ["Where is my order?", 5],
      ["Do you ship abroad?", 3],
    ]);
    expect(clusterBars([])).toEqual([]);
    const ten = Array.from({ length: 10 }, (_, i) => ({
      question: `q${i}`,
      members: ["a", "b", "c"],
    }));
    expect(clusterBars(ten)).toHaveLength(8);
  });
});

describe("comments and messages (TASKS-TEDI 190)", () => {
  const NOON = new Date("2027-01-02T12:00:00");
  const in_ = (hours: number) => new Date(NOON.getTime() + hours * 3_600_000).toISOString();

  it("says until when an answer may go, and nothing where there is no end or it is over", () => {
    expect(answerByWords(in_(2), NOON)).toMatch(/14:00/);
    expect(answerByWords(in_(2), NOON)).not.toMatch(/tomorrow/i);
    expect(answerByWords(in_(20), NOON)).toMatch(/tomorrow/i);
    expect(answerByWords(in_(46), NOON)).toMatch(/Monday/);
    expect(answerByWords(null, NOON)).toBeNull();
    expect(answerByWords(in_(-1), NOON)).toBeNull();
    expect(answerByWords("nonsense", NOON)).toBeNull();
  });

  it("opens web addresses only", () => {
    expect(webLink("https://posts.test/1")).toBe("https://posts.test/1");
    for (const bad of ["javascript:alert(1)", "http://posts.test", "data:x", "", null]) {
      expect(webLink(bad)).toBeNull();
    }
  });

  it("copies a drafted answer with its line about AI, and the owner's own without", () => {
    const s = { kind: "comment", disclosure: "Written with AI assistance." } as const;
    expect(toCopy(" Yes. ", true, s)).toBe("Yes.\nWritten with AI assistance.");
    expect(toCopy(" Yes. ", false, s)).toBe("Yes.");
  });

  it("narrows the list only when there is something to choose", () => {
    const comment = { channel: "social", social: { platform: "tiktok", kind: "comment" } } as const;
    const email = { channel: "email", social: null } as const;
    expect(inboxKind(comment)).toBe("comment");
    expect(inboxKind(null)).toBe("chat");
    expect(kindsThere([comment, comment])).toEqual([]);
    expect(kindsThere([comment, null, email])).toEqual(["chat", "email", "comment"]);
  });

  it("names the platform on the row, and a person only when they have a name", () => {
    const base = {
      channel: "social" as const,
      status: "open" as const,
      has_address: false,
      summary: "",
      waiting_since: NOON.toISOString(),
      social: { platform: "facebook" as const, kind: "message" as const },
    };
    const line = ticketLine({ ...base, from: null }, NOON, null);
    expect(line.channel).toBe(socialWord(base.social));
    expect(line.channel).toContain("Facebook");
    expect(line.who).not.toBe("");
    expect(line.what).not.toBe("");
    expect(ticketLine({ ...base, from: "Anna" }, NOON, null).who).toBe("Anna");
  });
});
