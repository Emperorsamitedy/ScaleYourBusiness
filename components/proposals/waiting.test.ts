// Under the decisions, what else waits on the owner (TASKS-TEDI 88): each part
// only when it has something, in order, and only for someone who may act on it.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import type { NavAccess } from "../../app/api/nav/route";
import type { Role } from "../../lib/auth/role-actions";
import en from "../../messages/en.json";
import { AccessProvider } from "../auth/RoleContext";
import { ConnectRemindersProvider } from "../nav/NavContext";
import { type FactRow, type FactSheet, ENGLISH_FS } from "../profile/model";
import { type SheetRead, WaitingParts } from "./WaitingParts";
import { ALL_OPEN, FIRST_QUESTIONS, inWaitingParts, knownFacts, openFor } from "./waiting-model";

const fact = (key: string, value: string | null, over: Partial<FactRow> = {}): FactRow => ({
  key,
  value,
  status: value === null ? "unknown" : "answered",
  confidence: 0.8,
  source_kind: "owner_input",
  source_detail: null,
  observed_at: "2026-10-03T00:00:00Z",
  note: null,
  ...over,
});
const gap = (n: number): FactSheet["gaps"][number] => ({
  question_id: `9.${n}`,
  prompt: `Question ${n}?`,
  section: "goals",
  priority: "core",
  buys: "",
  blocking: false,
});
const sheet = (facts: FactRow[], gaps: number): FactSheet => ({
  profile_id: "p",
  snapshot_id: "s",
  taken_at: "2026-10-03T00:00:00Z",
  fact_count: facts.length,
  completeness: { overall: 0.5, core_complete: false },
  provenance: [],
  sections: [{ section: "identity", facts }],
  entities: [],
  gaps: Array.from({ length: gaps }, (_, i) => gap(i + 1)),
});
const KNOWN = [fact("identity.team_size", "4"), fact("identity.business_type", "Salon")];

function drawn(read: SheetRead, connect: string[] = [], role: Role = "owner"): string {
  const access: NavAccess = { role, signed_in: true, businesses: [] };
  const shown = connect.map((name) => ({
    platform: name.toLowerCase(),
    name,
    href: `/connections?focus=${name}`,
  }));
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(
        AccessProvider,
        { value: access },
        createElement(
          ConnectRemindersProvider,
          { value: { shown, putAway: async () => undefined } as never },
          createElement(WaitingParts, { sheet: read }),
        ),
      ),
    ),
  );
}

describe("what Lex already knows", () => {
  it("lists the key facts in their own order, each with where it came from", () => {
    const known = knownFacts(sheet(KNOWN, 0), ENGLISH_FS());
    expect(known.map((f) => f.key)).toEqual(["identity.business_type", "identity.team_size"]);
    expect(known.every((f) => f.where !== "")).toBe(true);
  });
  it("leaves out a gap, a long answer and any other fact", () => {
    const rest = [
      fact("identity.founded", null),
      fact("goals.growth_blocker", "long ".repeat(40)),
      fact("identity.stage", "growing"),
    ];
    expect(knownFacts(sheet(rest, 0), ENGLISH_FS())).toEqual([]);
  });
});

describe("what else waits, under the decisions", () => {
  it("shows the questions, then the platforms, then what is known", () => {
    const html = drawn(sheet(KNOWN, 5), ["Shopify"]);
    const at = ["Still open", "Connect what you use", "What Lex already knows"].map((h) =>
      html.indexOf(h),
    );
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toContain('href="/intake?ask=9.1"');
    expect(html).toContain('href="/connections?focus=Shopify"');
    expect(html).toContain('href="/profile"');
  });
  it("names the first few questions and links to the rest only when there are more", () => {
    const more = drawn(sheet([], FIRST_QUESTIONS + 1));
    expect(more).not.toContain(`Question ${FIRST_QUESTIONS + 1}?`);
    expect(more).toContain(ALL_OPEN);
    expect(drawn(sheet([], FIRST_QUESTIONS))).not.toContain(ALL_OPEN);
  });
  it("draws no part that has nothing in it", () => {
    expect(drawn(sheet([], 0))).not.toContain("<section");
    expect(drawn("reading")).not.toContain("<section");
  });
  it("asks only someone who may answer", () => {
    expect(openFor(sheet([], 2), false)).toEqual([]);
    const html = drawn(sheet(KNOWN, 2), [], "viewer");
    expect(html).not.toContain("Still open");
    expect(html).toContain("What Lex already knows");
  });
  it("keeps the queue's keys off these parts, so A pressed on a question approves nothing", () => {
    const within = (cls: string) => ({
      closest: (selector: string) => (selector === `.${cls}` ? {} : null),
    });
    const root = /^<div class="([^"]+)"/.exec(drawn(sheet(KNOWN, 1)))![1]!;
    expect(inWaitingParts(within(root))).toBe(true);
    expect(inWaitingParts(within("q-sheet"))).toBe(false);
    expect(inWaitingParts(null)).toBe(false);
  });
  it("says so when the fact sheet could not be read", () => {
    expect(drawn("failed")).toContain('role="alert"');
  });
});
