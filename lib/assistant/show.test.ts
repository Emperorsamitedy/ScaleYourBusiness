// TASKS-TEDI 126: what Lex shows, where, and what waits for the press. Every
// change kind, every runner and every proposal kind has its row, so a new one
// can't be forgotten; and each rule has a case that passes and one that fails.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ACTION_KINDS, NOTE_KINDS, ORDER_KINDS, REPLY_KINDS } from "../proposals/hard-limits";
import { ACTION_MAP, ACTION_RUNNERS } from "./actions";
import { CHANGE_CATALOGUE } from "./catalogue";
import { CHANGE_KINDS } from "./kinds";
import type { ShowExact, ShowingView, WaitInput } from "./show";
import {
  ACTION_PLACES,
  LEX_SHOWS_MODULE,
  NOTHING_TO_SHOW,
  PROPOSAL_LEAVES,
  SHOW_RULES,
  actionRowKind,
  leavesScaleX,
  lexShowsOnFrom,
  missingExact,
  mustWaitForPress,
  placeFor,
  pressable,
  sameAsShown,
  showHref,
  subjectOfRow,
  undoable,
} from "./show";

// Only the lists of kinds are read from lib/proposals/hard-limits: no database here.
vi.mock("../../db", () => ({ db: {} }));

const ROOT = process.cwd();
const sorted = (xs: readonly string[]) => [...xs].sort();

const wait = (over: Partial<WaitInput>): boolean =>
  mustWaitForPress({
    subject: "deal_followups",
    routed: null,
    acts_on_word: true,
    show_first: true,
    ...over,
  });

const exact = (over: Partial<ShowExact> = {}): ShowExact => ({
  to: "Anna Kiss <anna@example.com>",
  where: null,
  when: null,
  subject: "Your quote",
  text: "Hello Anna, is the quote still useful?",
  amount: null,
  ...over,
});

const view = (over: Partial<ShowingView> = {}): ShowingView => ({
  id: "c1",
  reply_id: "u2",
  subject: "deal_followups",
  state: "waiting",
  place: placeFor("deal_followups", "d1"),
  line: "Email Anna Kiss about her quote",
  now: null,
  next: null,
  exact: exact(),
  leaves: true,
  press: "send",
  may_press: true,
  stamp: "abc",
  said: null,
  can_undo: false,
  ...over,
});

describe("nothing is forgotten", () => {
  it("every change kind and every runner has exactly one rule", () => {
    expect(sorted(Object.keys(SHOW_RULES))).toEqual(sorted([...CHANGE_KINDS, ...ACTION_RUNNERS]));
  });

  it("every runner has a place, and every catalogue row is a known kind", () => {
    expect(sorted(Object.keys(ACTION_PLACES))).toEqual(sorted(ACTION_RUNNERS));
    expect(sorted(CHANGE_CATALOGUE.map((e) => e.kind))).toEqual(sorted(CHANGE_KINDS));
  });

  it("every row of the action map has a runner, or is one that makes nothing", () => {
    for (const entry of ACTION_MAP) {
      const runs = entry.runner !== undefined && ACTION_RUNNERS.includes(entry.runner);
      expect(runs !== NOTHING_TO_SHOW.includes(entry.id), entry.id).toBe(true);
    }
    const ids = ACTION_MAP.map((e) => e.id);
    for (const id of NOTHING_TO_SHOW) expect(ids, id).toContain(id);
  });

  it("every proposal kind says whether it leaves", () => {
    expect(sorted(Object.keys(PROPOSAL_LEAVES))).toEqual(
      sorted([...ACTION_KINDS, ...NOTE_KINDS, ...ORDER_KINDS, ...REPLY_KINDS]),
    );
  });

  it("whatever can leave has a press and says what must be shown first", () => {
    for (const [subject, rule] of Object.entries(SHOW_RULES)) {
      if (rule.leaves === "never") expect(rule.exact, subject).toEqual([]);
      else {
        expect(rule.press, subject).not.toBeNull();
        expect(rule.exact.length, subject).toBeGreaterThan(0);
      }
    }
  });

  it("a link row of the catalogue has nothing to press, every other one has", () => {
    for (const entry of CHANGE_CATALOGUE) {
      expect(SHOW_RULES[entry.kind].press === null, entry.kind).toBe(entry.prepare === "link");
    }
  });
});

describe("what waits for the press", () => {
  it("everything the owner named waits, with Lex acting on the word", () => {
    for (const subject of [
      "deal_followups",
      "customer_emails",
      "abandoned_carts",
      "publish_post",
      "review_reply",
      "social_reply",
      "ad_changes",
      "site_change",
      "purchase_order",
      "cancel_order",
      "prepared_payment",
      "knowledge_answer",
    ] as const) {
      expect(wait({ subject }), subject).toBe(true);
    }
  });

  it("a change inside ScaleX is made on the words (LX-O1)", () => {
    for (const subject of ["opening_hours", "goal", "stop", "fact_value", "reorders"] as const) {
      expect(wait({ subject }), subject).toBe(false);
    }
  });

  it("with the showing off, it is as before: the words are enough", () => {
    expect(wait({ show_first: false })).toBe(false);
    expect(wait({ show_first: false, acts_on_word: false })).toBe(true);
  });

  it("without Lex acting on the word, everything waits", () => {
    for (const subject of [...CHANGE_KINDS, ...ACTION_RUNNERS]) {
      expect(wait({ subject, acts_on_word: false }), subject).toBe(true);
    }
  });

  it("what depends on the proposal waits unless nothing carries it out", () => {
    expect(wait({ subject: "hours_trials", routed: true })).toBe(true);
    expect(wait({ subject: "hours_trials", routed: false })).toBe(false);
    expect(leavesScaleX("when_routed", null)).toBe(true);
    expect(leavesScaleX("never", true)).toBe(false);
  });

  it("anything unknown waits: a kind, a setting, a route", () => {
    expect(wait({ subject: null })).toBe(true);
    expect(wait({ show_first: null })).toBe(true);
    expect(wait({ subject: "clearance", routed: null })).toBe(true);
  });

  it("a link row is never carried out by the word", () => {
    expect(wait({ subject: "connection", show_first: false })).toBe(true);
  });

  // TASKS-TEDI 150 (the owner, 29 December 2026).
  it("a plain stop never waits: the typed words were the question's answer", () => {
    expect(wait({ subject: "stop", acts_on_word: false, plain: true })).toBe(false);
    expect(wait({ subject: "stop", acts_on_word: false, plain: false })).toBe(true);
    expect(wait({ subject: "goal", acts_on_word: false, plain: true })).toBe(true);
  });

  it("starting again goes by plain words from a person whose word counts, else one press", () => {
    expect(wait({ subject: "resume", plain: true })).toBe(false);
    expect(wait({ subject: "resume", plain: false })).toBe(true);
    expect(wait({ subject: "resume", plain: true, acts_on_word: false })).toBe(true);
  });
});

describe("the setting", () => {
  it("is on until the owner turns it off", () => {
    expect(lexShowsOnFrom([])).toBe(true);
    expect(lexShowsOnFrom([{ module: "lex_acts", enabled: false }])).toBe(true);
    expect(lexShowsOnFrom([{ module: LEX_SHOWS_MODULE, enabled: false }])).toBe(false);
  });
});

describe("where it is shown", () => {
  const page = (route: string) =>
    join(ROOT, "app", ...route.replace("{slot}", "[id]").split("/").filter(Boolean), "page.tsx");

  it("every place is a page that exists", () => {
    for (const [runner, rule] of Object.entries(ACTION_PLACES)) {
      expect(existsSync(page(rule.route)), `${runner} ${rule.route}`).toBe(true);
    }
    for (const entry of CHANGE_CATALOGUE) expect(existsSync(page(entry.route))).toBe(true);
    expect(existsSync(page("/nowhere"))).toBe(false);
  });

  it("names the element when the id is known, and none when it isn't", () => {
    expect(placeFor("fact_value", "team.headcount")).toEqual({
      path: "/profile",
      target: "fact-team.headcount",
    });
    expect(placeFor("content_item", "i1")).toEqual({ path: "/content", target: "item-i1" });
    expect(placeFor("content_item", null)).toEqual({ path: "/content", target: "ct-calendar" });
    expect(placeFor("ad_changes", "p1")).toEqual({
      path: "/proposals/p1",
      target: "proposal-p1",
    });
    expect(placeFor("goal", null)).toEqual({ path: "/progress", target: null });
    expect(placeFor("ad_changes", null)).toEqual({ path: "/proposals", target: null });
    expect(placeFor("site_change", "")).toEqual({ path: "/site", target: null });
  });

  it("the address carries the change, and the element only when there is one", () => {
    expect(showHref(placeFor("reply_time", null), "c1")).toBe("/support?focus=sp-time&show=c1");
    expect(showHref(placeFor("goal", null), "c1")).toBe("/progress?show=c1");
  });
});

describe("the row an action waits in", () => {
  it("reads back what it was written as, and nothing else", () => {
    for (const runner of ACTION_RUNNERS) expect(subjectOfRow(actionRowKind(runner))).toBe(runner);
    for (const kind of CHANGE_KINDS) expect(subjectOfRow(kind)).toBe(kind);
    expect(subjectOfRow("review_reply")).toBeNull();
    expect(subjectOfRow("do.send_money")).toBeNull();
    expect(subjectOfRow("do.goal")).toBeNull();
  });
});

describe("the press", () => {
  it("is offered when everything that leaves is on screen", () => {
    expect(pressable(view())).toBe(true);
    expect(missingExact("deal_followups", exact())).toEqual([]);
  });

  it("is not offered with a part missing", () => {
    expect(missingExact("deal_followups", exact({ to: " " }))).toEqual(["to"]);
    expect(missingExact("deal_followups", null)).toEqual(["to", "subject", "text"]);
    expect(pressable(view({ exact: exact({ text: null }) }))).toBe(false);
  });

  it("an order's amount is whole minor units, or said to be missing", () => {
    const order = (amount: ShowExact["amount"]) =>
      missingExact("purchase_order", exact({ amount }));
    const total = (amount_minor: number) => ({
      kind: "stated" as const,
      totals: [{ amount_minor, currency: "HUF" }],
      unpriced: 0,
    });
    expect(order(total(4_500_000))).toEqual([]);
    expect(order({ kind: "not_stated" })).toEqual([]);
    expect(order(total(12.5))).toEqual(["amount"]);
    expect(order({ kind: "stated", totals: [], unpriced: 2 })).toEqual(["amount"]);
    expect(order(null)).toEqual(["amount"]);
  });

  it("is not offered to a person who may not decide, twice, or for an unknown kind", () => {
    expect(pressable(view({ may_press: false }))).toBe(false);
    expect(pressable(view({ state: "done" }))).toBe(false);
    expect(pressable(view({ subject: null }))).toBe(false);
    expect(pressable(view({ stamp: "" }))).toBe(false);
  });

  it("a change inside ScaleX needs no exact text", () => {
    expect(pressable(view({ subject: "goal", leaves: false, press: "change", exact: null }))).toBe(
      true,
    );
  });

  it("confirms only what was on screen", () => {
    expect(sameAsShown("abc", "abc")).toBe(true);
    expect(sameAsShown("abc", "abd")).toBe(false);
    expect(sameAsShown(undefined, "abc")).toBe(false);
    expect(sameAsShown("", "")).toBe(false);
  });
});

describe("Undo", () => {
  it("is offered only when the engine kept what it needs", () => {
    expect(undoable({ status: "succeeded", undo_payload: { body: "before" } })).toBe(true);
    expect(undoable({ status: "succeeded", undo_payload: null })).toBe(false);
    expect(undoable({ status: "undone", undo_payload: { body: "before" } })).toBe(false);
    expect(undoable(null)).toBe(false);
  });
});

describe("the contract is client-safe", () => {
  /** Every module show.ts loads at run time, following value imports only. */
  const loaded = (file: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(file)) return seen;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)";/gm)) {
      const from = m[1] ?? "";
      if (!from.startsWith(".") || from.endsWith(".json")) seen.add(from);
      else {
        const base = resolve(dirname(file), from);
        loaded(existsSync(`${base}.ts`) ? `${base}.ts` : join(base, "index.ts"), seen);
      }
    }
    return seen;
  };
  const server = (files: Set<string>) =>
    [...files].filter((f) => /[\\/]db[\\/]|^node:|^server-only$|^drizzle-orm|^next\//.test(f));

  it("loads no database and no server module", () => {
    expect(server(loaded(join(ROOT, "lib", "assistant", "show.ts")))).toEqual([]);
  });

  it("would notice one", () => {
    expect(server(loaded(join(ROOT, "lib", "assistant", "changes.ts"))).length).toBeGreaterThan(0);
  });
});
