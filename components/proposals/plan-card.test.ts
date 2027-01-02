// A content plan on its decision card (TASKS-TEDI 198): every planned piece
// with its day, its place, its kind and what it is about, in the reader's own
// language, and the evidence in plain words. Each rule has a case that fails it.

import { createElement } from "react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { plannedPieces } from "../../lib/content/plan-lines";
import type { Tr } from "../../lib/i18n/tr";
import en from "../../messages/en.json";
import hu from "../../messages/hu-HU.json";
import { beforePosts, leadsTo } from "../content/content-view";
import { DecisionCard } from "../home/DecisionCard";
import { previewOf } from "../home/made-model";
import type { QueueWords } from "./queue-model";
import {
  NOTHING_BEFORE,
  PIECES_SHOWN,
  changeLines,
  evidenceLines,
  linesShown,
} from "./queue-model";

const words = (locale: "en" | "hu-HU"): QueueWords => ({
  tr: createTranslator({
    locale,
    messages: (locale === "en" ? en : hu) as never,
    namespace: "queueWords" as never,
  }) as unknown as Tr,
  locale,
});
const EN = words("en");
const HU = words("hu-HU");

const piece = (over: Record<string, unknown> = {}) => ({
  date: "2027-01-11",
  channel_id: "account:instagram",
  channel_label: "instagram",
  format: "short_video",
  goal_id: null,
  focus: "Linen apron",
  angle: "demo",
  brief: "Film the linen apron in use, one shot per step.",
  evidence: ["account:instagram"],
  ...over,
});
const plan = (...items: unknown[]) => ({
  kind: "content_publishing",
  summary: "A 2-week content calendar",
  detail: { items },
});

describe("the planned pieces on the card", () => {
  const action = plan(
    piece({ date: "2027-01-13", format: "email", channel_label: "email", angle: undefined }),
    piece(),
    piece({
      date: "2027-01-12",
      format: "post",
      channel_label: "shopify_shop",
      focus: "the business itself",
      angle: undefined,
      evidence: ["channels.x.type", "positioning.differentiator"],
    }),
  );

  it("say the day, the place, the kind and what each is about, in the order they come", () => {
    const lines = changeLines(action, undefined, EN)!;
    expect(lines.map((l) => [l.sub, l.after])).toEqual([
      ["Video · Instagram", "Linen apron, shown for real"],
      ["Post · your web shop", "Your business: what makes you different"],
      ["Email · email", "Linen apron"],
    ]);
    expect(lines[0]!.line).toMatch(/Mon.*11|11.*Jan/);
    expect(lines.every((l) => l.before === NOTHING_BEFORE)).toBe(true);
  });

  it("in Hungarian leave nothing in English but the product's own name", () => {
    const lines = changeLines(action, undefined, HU)!;
    const english = changeLines(action, undefined, EN)!;
    lines.forEach((l, i) => {
      expect(l.line).not.toBe(english[i]!.line);
      expect(l.sub === "Video · Instagram" || l.sub !== english[i]!.sub).toBe(true);
    });
    expect(lines[0]!.after).toContain("Linen apron");
    const all = lines.map((l) => `${l.line} ${l.sub} ${l.after}`).join(" ");
    expect(all).not.toMatch(/\b(Mon|Tue|Wed|January|your|shop|shown|business|Film)\b/);
  });

  it("never show the writer's brief, and keep an old plan's pieces readable", () => {
    const text = JSON.stringify(changeLines(action, undefined, EN));
    expect(text).not.toContain("one shot per step");
    // A plan made before this: no job, no angle, a channel by its code.
    const old = plan(
      piece({ angle: undefined, channel_label: "own_website", format: "post", evidence: [] }),
    );
    expect(changeLines(old, undefined, EN)).toMatchObject([
      { sub: "Post · your website", after: "Linen apron" },
    ]);
  });

  it("with one piece that can't be read, list none rather than leave it out in silence", () => {
    expect(changeLines(plan(piece(), piece({ date: "soon" })), undefined, EN)).toBeNull();
    expect(changeLines(plan(piece(), { date: "2027-01-12" }), undefined, EN)).toBeNull();
    expect(plannedPieces({ items: [] })).toBeNull();
    expect(plannedPieces({ po: "PO-1" })).toBeNull();
  });

  it("fold after the first few; what a yes orders never folds", () => {
    expect(linesShown(action)).toBe(PIECES_SHOWN);
    expect(linesShown({ summary: "x", detail: { po: { lines: [] } } })).toBe(Infinity);
  });

  it("show on Home's list of what Lex made by day, never one as if it were the whole plan", () => {
    const said = previewOf(action.detail, changeLines(action, undefined, EN), 400)!;
    expect(said).toContain("Monday 11 January: Linen apron, shown for real; ");
    expect(said).toContain("13 January: Linen apron");
  });
});

describe("the same card on Home", () => {
  const draw = (items: unknown[], locale: "en" | "hu-HU" = "en"): string =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale, messages: locale === "en" ? en : hu, timeZone: "UTC" } as never,
        createElement(DecisionCard, {
          proposal: { id: "p1", action: plan(...items) },
          range: null,
          by: null,
        } as never),
      ),
    );
  const many = Array.from({ length: 7 }, (_, i) =>
    piece({ date: `2027-01-${11 + i}`, focus: `Apron ${"ABCDEFG"[i]}` }),
  );

  it("reaches every piece, the rest one press away", () => {
    const html = draw(many);
    for (const c of "ABCDEFG") expect(html).toContain(`Apron ${c}`);
    expect(html).toContain("Show 3 more");
    expect(draw(many.slice(0, 2))).not.toContain("more</");
  });
});

describe("what the plan rests on, in plain words", () => {
  const said = (statement: string, source_field: string, sensitivity = "high") => ({
    statement,
    source_field,
    sensitivity,
  });

  it("names the accounts, with no field name after the source", () => {
    const [connected, named, sells] = evidenceLines(
      [
        said("Connected to ScaleX: Instagram", "account:instagram"),
        said("You said you post on: TikTok", "marketing.platforms"),
        said("You sell through: your web shop", "channels.x.type"),
      ],
      { "channels.x.type": { source_kind: "owner_stated", status: "stated" } as never },
      EN,
    );
    expect(connected).toMatchObject({
      statement: "Connected to ScaleX: Instagram",
      source: en.queueWords.evidence.account,
      basis: "OBSERVED",
    });
    expect(named!.statement).toBe("You said you post on: TikTok");
    expect(sells!.source).not.toMatch(/type/);
  });

  it("is said in Hungarian, the places too", () => {
    const [connected, sells] = evidenceLines(
      [
        said("Connected to ScaleX: Instagram, Facebook", "account:instagram"),
        said("You sell through: your web shop", "channels.x.type"),
      ],
      {},
      HU,
    );
    expect(connected!.statement).toContain("Instagram, Facebook");
    expect(`${connected!.statement} ${sells!.statement}`).not.toMatch(
      /Connected|You sell|your web shop/,
    );
  });

  it("reads a plan made before this from its own pieces, and leaves any other line alone", () => {
    const old = said("1 plannable channel(s) on the profile", "channels.x.type");
    const detail = { items: [piece(), piece({ channel_label: "shopify_shop" })] };
    expect(evidenceLines([old], {}, EN, undefined, detail)[0]!.statement).toBe(
      "Planned for: Instagram, your web shop",
    );
    expect(evidenceLines([old], {}, HU, undefined, detail)[0]!.statement).not.toMatch(/Planned/);
    const other = said("The offer sells at its listed price", "offers.x.price");
    expect(evidenceLines([other], {}, EN, undefined, detail)[0]!.statement).toBe(other.statement);
  });
});

describe("the page the plan is made on", () => {
  it("promises the two weeks the plan covers, in both languages", () => {
    expect(en.content.plain.lede).toContain("two weeks");
    expect(hu.content.plain.lede).toContain("két het");
    for (const words of [en.content.plain.lede, hu.content.plain.lede])
      expect(words).not.toMatch(/four|month|négy|hónap/i);
  });

  it("says a plan is waiting when one is, and that there are no posts only when none is", () => {
    expect(en.content.plain[beforePosts("p1").title]).toBe("Your plan is waiting for you");
    expect(en.content.plain[beforePosts(null).title]).toBe("No posts yet");
  });

  it("leads from the notice to the suggestion it speaks of, and nowhere for any other", () => {
    expect(leadsTo("n", "p1", "Open the plan")).toEqual({
      notice: "n",
      href: "/proposals/p1",
      word: "Open the plan",
    });
    expect(leadsTo("n", undefined, "Open the plan")).toBeNull();
    expect(leadsTo("n", "p1", undefined)).toBeNull();
  });
});
