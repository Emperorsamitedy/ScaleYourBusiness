// A content plan on its decision card (TASKS-TEDI 198): every planned piece
// with its day, its place, its kind and what it is about, in the reader's own
// language, and the evidence in plain words. Each rule has a case that fails it.

import { createElement } from "react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { offerWhy } from "../../lib/content/offer-choice";
import { plannedPieces, planSentence } from "../../lib/content/plan-lines";
import type { Tr } from "../../lib/i18n/tr";
import { proposalIn } from "../../lib/proposals/title-words";
import en from "../../messages/en.json";
import hu from "../../messages/hu-HU.json";
import { beforePosts, leadsTo } from "../content/content-view";
import { DecisionCard } from "../home/DecisionCard";
import { previewOf } from "../home/made-model";
import { ChangeList } from "./ChangeList";
import { ProposalSections } from "./ProposalBody";
import type { QueueWords } from "./queue-model";
import {
  NOTHING_BEFORE,
  PIECES_SHOWN,
  changeLines,
  dayParts,
  evidenceLines,
  planDays,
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

  it("stand by day, each day once, and the fold never cuts a day in two", () => {
    const at = (d: number) => piece({ date: `2027-01-${d}` });
    const days = planDays(
      changeLines(plan(at(11), at(13), at(11), at(11), at(13), at(15)), undefined, EN)!,
    )!;
    expect(days.map((d) => [d.day, d.lines.length, d.shown])).toEqual([
      ["2027-01-11", 3, true],
      ["2027-01-13", 2, true],
      ["2027-01-15", 1, false],
    ]);
    expect(days.filter((d) => d.shown).flatMap((d) => d.lines).length).toBeGreaterThanOrEqual(
      PIECES_SHOWN,
    );
    // What a yes orders is no calendar: every line of it stays open.
    expect(planDays([{ line: "Mug", sub: null, before: NOTHING_BEFORE, after: "12" }])).toBeNull();
  });

  it("say a day in the order of the language, on two lines or on one", () => {
    expect(dayParts("2027-01-11", "en")).toEqual({
      first: "Monday",
      join: " ",
      second: "11 January",
    });
    expect(dayParts("2027-01-11", "hu-HU")).toEqual({
      first: "január 11.",
      join: ", ",
      second: "hétfő",
    });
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
      // No figure was measured: the account is connected, and that is all.
      basis: "CONNECTED",
    });
    expect(named!.statement).toBe("You said you post on: TikTok");
    expect(sells!.source).not.toMatch(/type/);
  });

  it("says where a measured figure is from once, not in the class again", () => {
    const facts = { "offers.x.volume_period": { source_kind: "connector", status: "answered" } };
    const line = (w: QueueWords) =>
      evidenceLines([said("x", "offers.x.volume_period")], facts as never, w)[0]!;
    expect(line(EN)).toMatchObject({ source: "sold per month", basis: "OBSERVED" });
    expect(line(HU)).toMatchObject({ source: "", basis: "OBSERVED" });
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

describe("what a plan followed and what it costs, in the reader's language", () => {
  const line = (statement: string, w: QueueWords) =>
    evidenceLines([{ statement, source_field: null, sensitivity: "medium" } as never], {}, w)[0]!
      .statement;

  it("names the marketing plan's channels, in an older plan too", () => {
    const old = "It follows the marketing plan you approved: 1 pieces a week on shopify_shop";
    expect(line(old, EN)).toBe(
      "It follows the marketing plan you approved: one piece a week on your web shop",
    );
    const two =
      "It follows the marketing plan you approved: 3 pieces a week on email and instagram";
    expect(line(two, EN)).toMatch(/3 pieces a week on email, Instagram$/);
    expect(line(two, HU)).toMatch(/heti 3 tartalom, itt: e-mail, Instagram$/);
    // A channel the owner named with an "and" in it stays as they wrote it.
    const own = "It follows the marketing plan you approved: 3 pieces a week on Fairs and markets";
    expect(line(own, EN)).toBe(own);
    const near =
      '"my group" is planned like unpaid social media, the nearest to what you wrote: you can change that on your fact sheet';
    expect(line(near, HU)).toContain("„my group”");
    expect(line(near, HU)).not.toMatch(/planned|media,/);
  });

  const stored = (
    what: string,
    cases: readonly [string, string, string, string, string],
    why: string,
  ) => ({
    id: "p1",
    module: "content",
    status: "pending",
    action: {
      ...plan(piece({ focus: what, angle: "demo" })),
      detail: { items: [piece({ focus: what })], rationale: why },
    },
    scenario: {
      assumptions: [],
      base_case: { statement: cases[0] },
      downside_case: { statement: cases[1] },
      upside_case: { statement: cases[2] },
      breakeven_condition: cases[3],
    },
    reversibility: { level: "easy", if_you_change_your_mind: cases[4] },
    blocked_by_limit: null,
    expires_at: "2027-01-20T00:00:00Z",
    decided_at: null,
  });
  const c = en.queueWords.plan.case;
  const now = stored(
    "the flagship",
    [c.base, c.downside, c.upside, c.breakeven, c.undo],
    c.whyNoGoal.replace("{what}", en.queueWords.plan.offer),
  );
  const before = stored(
    "the flagship",
    [
      "Consistent presence on channels you already run, at a sustainable cadence.",
      "The time spent drafting reviews is the whole cost: drafts you decline cost nothing else.",
      "A working cadence the readback (Session E) can finally measure per post.",
      "no spend: the cost is your review time, and every draft waits for your yes",
      "Drafts are drafts. Delete any of them; nothing has been published.",
    ],
    "None of the stated goals is one marketing can move, so no slot claims to serve one, has one job, and leans on the flagship; nothing publishes anywhere you don't already run.",
  );
  const drawn = (p: unknown, locale: "en" | "hu-HU") => {
    const proposal = proposalIn(p as typeof now, locale);
    return {
      proposal,
      html: renderToStaticMarkup(
        createElement(
          NextIntlClientProvider,
          { locale, messages: locale === "en" ? en : hu, timeZone: "UTC" } as never,
          createElement(ProposalSections, { data: { proposal, limits: null } } as never),
        ),
      ),
    };
  };

  it("leaves no English on the Hungarian card, for a plan made now or before", () => {
    for (const p of [now, before]) {
      const { proposal, html } = drawn(p, "hu-HU");
      expect(html).toContain(hu.queueWords.plan.case.undo);
      expect(html).toContain("A fő ajánlata, valódi felvételen");
      expect(html).not.toMatch(/flagship|drafts?\b|Delete|slot|nothing|\byou\b/i);
      expect(JSON.stringify(proposal.scenario)).not.toMatch(/cadence|readback|review time|posts/);
    }
    // In English an older plan is said in today's words.
    expect(drawn(before, "en").html).toContain("Your main offer, shown for real");
    expect(drawn(before, "en").html).not.toMatch(/flagship|Session E/);
  });

  it("keeps a product's own name, and a sentence it didn't write", () => {
    const why = "Linen apron is the best seller you named";
    expect(planSentence(why, HU.tr)).toBe("Ön szerint ez fogy a legjobban: Linen apron");
    expect(planSentence("the flagship is the best seller you named", HU.tr)).toMatch(
      /: A fő ajánlata$/,
    );
    expect(planSentence("We post when the kiln is warm.", HU.tr)).toBe(
      "We post when the kiln is warm.",
    );
  });

  it("reads back every reason an offer was chosen", () => {
    for (const by of ["plan", "earns_most", "best_seller", "first"] as const) {
      const why = offerWhy({ by } as never, "Linen apron");
      expect(planSentence(why, EN.tr), by).toBe(why);
      expect(planSentence(why, HU.tr), by).not.toBe(why);
    }
  });
});

describe("the look of the list", () => {
  const html = (lines: unknown) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        createElement(ChangeList, { lines } as never),
      ),
    );

  it("is a calendar for a plan: the day once, each post's subject before its kind", () => {
    const two = [piece(), piece({ channel_label: "tiktok", focus: "Tote bag" })];
    const drawn = html(changeLines(plan(...two), undefined, EN));
    expect(drawn.match(/Monday/g)).toHaveLength(1);
    expect(drawn.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|")).toBe(
      "|Monday| |11 January|Linen apron, shown for real|Video · Instagram|Tote bag, shown for real|Video · TikTok|",
    );
    expect(drawn).not.toContain('class="fig"');
    // A price keeps the look of a figure.
    expect(html([{ line: "Mug", sub: null, before: "€9.00", after: "€9.50" }])).toContain(
      'class="fig"',
    );
  });
});

describe("the page the plan is made on", () => {
  it("says of an account what was true when it was planned, and no more", () => {
    // The line is read long after: the account may have been disconnected since.
    expect(en.content.evidence.account).toMatch(/when this was planned/);
    expect(hu.content.evidence.account).toMatch(/tervezéskor/);
  });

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
