// TASKS-TEDI 126: the bar's states, the way there and the place it points at
// (specs/lex-shows-v1.md, 2, 3, 6 and 9). Each rule has a case that passes
// and one that fails.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import type { ShowExact, ShowingView } from "../../lib/assistant/show";
import { ACTION_PLACES } from "../../lib/assistant/show";
import { englishTr } from "../../lib/i18n/tr";
import { ChangeCard } from "./ChangeCard";
import { LexBar } from "./LexShow";
import { ShownLine } from "./ShownLine";
import type { ShownHere } from "./ShownLine";
import type { ChangeCardView } from "./chat-view";
import type { BarInput, Candidate } from "./lex-show-model";
import {
  READS_AT_MOST,
  SETTLE_MS,
  barOf,
  exactRows,
  goesThere,
  mergeShowing,
  offerAfter,
  pickValue,
  placeStep,
  pressAgain,
  pressResult,
  readAgainIn,
  restOf,
  settledFor,
  shownUnder,
  withoutShow,
  writesIn,
} from "./lex-show-model";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/support",
}));

const EMAIL: ShowExact = {
  to: "Anna Kiss, anna@example.com",
  where: null,
  when: null,
  subject: "Your quote",
  text: "Hello Anna,\n\nstill interested?",
  amount: null,
};

/** A change inside ScaleX: the reply time. */
const inside = (over: Partial<ShowingView> = {}): ShowingView => ({
  id: "c1",
  reply_id: "r1",
  subject: "reply_time",
  state: "waiting",
  place: { path: "/support", target: "sp-time" },
  line: "Reply within 12 hours",
  now: "24 hours",
  next: "12 hours",
  exact: null,
  leaves: false,
  press: "change",
  may_press: true,
  stamp: "s1",
  said: null,
  can_undo: false,
  ...over,
});

/** An email that leaves: a quiet deal's follow-up. */
const leaves = (over: Partial<ShowingView> = {}): ShowingView =>
  inside({
    id: "e1",
    subject: "deal_followups",
    place: { path: "/pipeline", target: "deal-7" },
    line: "Follow up with Anna Kiss",
    now: null,
    next: null,
    exact: EMAIL,
    leaves: true,
    press: "send",
    ...over,
  });

const bar = (view: ShowingView, over: Partial<BarInput> = {}) =>
  barOf({
    view,
    going: false,
    on_page: true,
    spot: "found",
    doing: { is: "idle" },
    held_back: false,
    signed_in: true,
    ...over,
  });

describe("the bar while it waits", () => {
  it("offers the press and Not now, with the exact words when it leaves", () => {
    expect(bar(leaves())).toMatchObject({
      press: "send",
      leave: "notNow",
      exact: true,
      note: null,
      busy: false,
    });
  });

  it("offers no press while a part of what would leave is missing, and says so", () => {
    const b = bar(leaves({ exact: { ...EMAIL, to: null } }));
    expect(b.press).toBeNull();
    expect(b.note).toBe("incomplete");
    expect(b.exact).toBe(true);
  });

  it("lets the page show the values where the place was found", () => {
    expect(bar(inside()).values).toBe(false);
  });

  it("says the values itself, and that it couldn't point, where it wasn't", () => {
    const b = bar(inside(), { spot: "missing" });
    expect(b.values).toBe(true);
    expect(b.note).toBe("notFound");
    expect(b.press).toBe("change");
  });

  it("doesn't say the words that leave twice: they are under Text already", () => {
    const reply = leaves({ subject: "review_reply", next: "Sorry, Anna." });
    expect(bar(reply, { spot: "missing" })).toMatchObject({ values: false, exact: true });
    // A new price that leaves still says the one set now beside it.
    const price = leaves({ subject: "clearance", now: "€32", next: "€28" });
    expect(bar(price, { spot: "missing" }).values).toBe(true);
  });

  it("has no buttons on its way there", () => {
    const b = bar(leaves(), { going: true, on_page: false });
    expect([b.press, b.leave, b.show_me]).toEqual([null, null, false]);
    expect(b.line).toBe("Follow up with Anna Kiss");
  });

  it("offers the way there, and never the press, away from its page", () => {
    const b = bar(leaves(), { on_page: false });
    expect(b).toMatchObject({ note: "waiting", show_me: true, press: null, exact: false });
  });

  it("says who may press, or sends the visitor to sign in", () => {
    const view = leaves({ may_press: false });
    expect(bar(view)).toMatchObject({ press: null, note: "cantPress", sign_in: false });
    expect(bar(view, { signed_in: false })).toMatchObject({ press: null, sign_in: true });
    // The role hasn't been read yet: not guessed to be signed out.
    expect(bar(view, { signed_in: null }).sign_in).toBe(false);
  });

  it("has nothing to press where there is only a page to open", () => {
    const b = bar(inside({ subject: "resume", press: null, now: null, next: null }));
    expect(b).toMatchObject({ press: null, leave: "close", note: null });
  });
});

describe("the bar after the press", () => {
  it("keeps the button still, and the words on screen, while it is on its way", () => {
    const b = bar(leaves(), { doing: { is: "working" } });
    expect(b).toMatchObject({ press: "send", busy: true, exact: true, leave: null });
  });

  it("offers no press, and claims nothing, while nobody knows", () => {
    const b = bar(leaves(), { doing: { is: "checking" } });
    expect(b).toMatchObject({ note: "checking", press: null, busy: false });
    expect(b.line).toBe("Follow up with Anna Kiss");
  });

  it("says what was done, with Undo only where it can be undone", () => {
    const done = inside({ state: "done", said: "Reply time is 12 hours. It was 24." });
    expect(bar(done)).toMatchObject({
      line: "Reply time is 12 hours. It was 24.",
      undo: false,
      press: null,
      leave: "close",
    });
    expect(bar({ ...done, can_undo: true }).undo).toBe(true);
    // Never while it waits, whatever the row says.
    expect(bar(inside({ can_undo: true })).undo).toBe(false);
  });

  it("offers Show me when the page was left alone", () => {
    const done = inside({ state: "done", said: "Done." });
    expect(bar(done, { held_back: true }).show_me).toBe(true);
    expect(bar(done).show_me).toBe(false);
  });

  it("says why it was refused, with nothing left to press", () => {
    const b = bar(leaves({ state: "refused", said: "Everything is stopped." }));
    expect(b).toMatchObject({ line: "Everything is stopped.", press: null, leave: "close" });
  });

  it("keeps the press beside the reason when the row still waits", () => {
    const b = bar(leaves(), { doing: { is: "failed", words: "Only an owner may do this." } });
    expect(b).toMatchObject({ error: "Only an owner may do this.", press: "send" });
  });
});

describe("a draft that changed since it was shown", () => {
  it("is shown again with its own press when an action would leave", () => {
    const moved = leaves({ state: "moved", stamp: "s2" });
    expect(pressAgain(moved)).toBe(true);
    expect(bar(moved)).toMatchObject({ note: "changed", press: "send", exact: true });
  });

  it("has no press for a change that no longer fits: its own words are said", () => {
    const moved = inside({ state: "moved", said: "Not changed: it is 8 hours now." });
    expect(pressAgain(moved)).toBe(false);
    expect(bar(moved)).toMatchObject({
      line: "Not changed: it is 8 hours now.",
      press: null,
      leave: "close",
    });
    expect(writesIn(moved)).toBe(false);
  });

  it("does not take a click meant for the draft before it", () => {
    expect(settledFor(1_000, 1_000 + SETTLE_MS - 1)).toBe(false);
    expect(settledFor(1_000, 1_000 + SETTLE_MS)).toBe(true);
  });
});

describe("what the server answered", () => {
  it("is known only when the row came back", () => {
    expect(pressResult(200, { showing: [inside()] })).toEqual({ kind: "answered" });
    expect(pressResult(200, { change: { id: "c1" } })).toEqual({ kind: "answered" });
    expect(pressResult(200, {})).toEqual({ kind: "unknown" });
  });

  it("is a refusal with its reason, or not known at all", () => {
    expect(pressResult(403, { error: "Not yours to approve." })).toEqual({
      kind: "refused",
      words: "Not yours to approve.",
    });
    expect(pressResult(500, { error: "something went wrong" })).toEqual({ kind: "unknown" });
    expect(pressResult(null, {})).toEqual({ kind: "unknown" });
  });

  it("is read again further and further apart, and not without end", () => {
    expect(readAgainIn(0)).toBe(1_500);
    expect(readAgainIn(10)).toBe(15_000);
    expect(readAgainIn(READS_AT_MOST)).toBeNull();
  });
});

describe("going there", () => {
  it("goes when the owner is where they asked and typed nothing", () => {
    expect(goesThere({ asked: "/home", path: "/home", typed: false })).toBe(true);
  });

  it("leaves a half-filled page, and an owner who has moved on, alone", () => {
    expect(goesThere({ asked: "/home", path: "/home", typed: true })).toBe(false);
    expect(goesThere({ asked: "/home", path: "/stock", typed: false })).toBe(false);
  });

  it("takes only its own marks out of the address", () => {
    expect(withoutShow("/support?focus=sp-time&show=c1&tab=x#a")).toBe("/support?tab=x#a");
    expect(withoutShow("/support?focus=sp-time")).toBe("/support?focus=sp-time");
  });

  it("offers what still waits after the page was left, not what was put aside or done", () => {
    expect(offerAfter("c1", null, [inside()])).toBe("c1");
    expect(offerAfter("c1", "c1", [inside()])).toBeNull();
    expect(offerAfter("c1", null, [inside({ state: "done" })])).toBeNull();
    expect(offerAfter("gone", null, [inside()])).toBeNull();
  });

  it("counts the ones after this one", () => {
    const three = [inside({ id: "a" }), inside({ id: "b" })];
    expect(restOf(["a", "b", "gone"], "a", three)).toEqual(["b"]);
    expect(restOf(["a"], "a", three)).toEqual([]);
  });
});

describe("the rows the conversation keeps", () => {
  it("replaces a row by its newer self, in its place", () => {
    const done = inside({ state: "done" });
    expect(mergeShowing([inside(), leaves()], [done])).toEqual([done, leaves()]);
  });

  it("lets a new draft for the same place stand for the one that waited, never for a done one", () => {
    const next = inside({ id: "c2", next: "6 hours" });
    expect(mergeShowing([inside()], [next])).toEqual([next]);
    const done = inside({ state: "done" });
    expect(mergeShowing([done], [next])).toEqual([done, next]);
    // Two goals not made yet have no place: neither stands for the other.
    const nowhere = { path: "/progress", target: null };
    const a = inside({ id: "a", place: nowhere });
    const b = inside({ id: "b", place: nowhere });
    expect(mergeShowing([a], [b])).toEqual([a, b]);
  });

  it("says a change once: its card is there already", () => {
    expect(shownUnder("r1", [inside(), leaves()], [{ id: "c1" }]).map((v) => v.id)).toEqual(["e1"]);
    expect(shownUnder("other", [inside(), leaves()], [])).toEqual([]);
  });
});

describe("finding the place", () => {
  const there: Candidate = { visible: true, hidden_by: null };
  const inTab: Candidate = { visible: false, hidden_by: "tab" };
  const inFold: Candidate = { visible: false, hidden_by: "fold" };

  it("marks the first one that can be seen", () => {
    expect(placeStep([inTab, there], false, new Set())).toEqual({ do: "mark", at: 1 });
  });

  it("opens the fold or the tab around it, each once", () => {
    expect(placeStep([inFold], false, new Set())).toEqual({ do: "open", at: 0, how: "fold" });
    expect(placeStep([inTab], false, new Set())).toEqual({ do: "open", at: 0, how: "tab" });
    expect(placeStep([inTab], false, new Set(["tab"]))).toEqual({ do: "wait" });
  });

  it("presses what only reveals it, once, and never marks something else", () => {
    expect(placeStep([], true, new Set())).toEqual({ do: "press_opener" });
    expect(placeStep([], true, new Set(["opener"]))).toEqual({ do: "wait" });
    expect(placeStep([], false, new Set())).toEqual({ do: "wait" });
  });

  it("writes beside the value of this subject, else the one that says what is set now", () => {
    const support = [
      { name: "reply_time", text: "within hours" },
      { name: "support_notify", text: "Email me" },
    ];
    expect(pickValue(support, "support_notify", null)).toBe(1);
    const post = [
      { name: "title", text: "Autumn sale Instagram" },
      { name: "", text: "4 Jan" },
    ];
    expect(pickValue(post, "content_item", "Autumn sale")).toBe(0);
    expect(pickValue(post, "content_item", "4 Jan")).toBe(1);
    expect(pickValue(post, "content_item", null)).toBe(1);
    expect(pickValue([], "fact_value", "x")).toBeNull();
    expect(pickValue(support, "goal", null)).toBeNull();
  });

  it("writes a value in only while it waits, and never for the stop", () => {
    expect(writesIn(inside())).toBe(true);
    expect(writesIn(inside({ state: "done" }))).toBe(false);
    expect(writesIn(leaves())).toBe(false);
    expect(writesIn(inside({ subject: "stop", next: "Stopped" }))).toBe(false);
    expect(writesIn(inside({ subject: "resume", next: "Running" }))).toBe(false);
  });

  /** Where each action's element is drawn (the spec's "Attributes to add"). */
  const DRAWN: Record<keyof typeof ACTION_PLACES, string> = {
    review_reply: "components/reviews/ReviewsScreen.tsx",
    social_reply: "components/support/SupportScreen.tsx",
    publish_post: "components/content/ContentScreen.tsx",
    site_change: "components/site/SiteScreen.tsx",
    purchase_order: "components/stock/PurchaseOrders.tsx",
    cancel_order: "components/stock/PurchaseOrders.tsx",
    prepared_payment: "components/payments/PaymentsScreen.tsx",
    promote_station: "components/ladder/LadderScreen.tsx",
    ad_changes: "components/proposals/ProposalCard.tsx",
    reorders: "components/proposals/ProposalCard.tsx",
    clearance: "components/proposals/ProposalCard.tsx",
    margin_review: "components/proposals/ProposalCard.tsx",
    deal_followups: "components/pipeline/PipelineScreen.tsx",
    hours_trials: "components/hours/HoursScreen.tsx",
    customer_emails: "components/crm/CampaignCard.tsx",
    abandoned_carts: "components/crm/CampaignCard.tsx",
  };
  it("has an element for every action on the page the contract names", () => {
    for (const [runner, file] of Object.entries(DRAWN)) {
      const prefix = ACTION_PLACES[runner as keyof typeof ACTION_PLACES].target.replace(
        "{slot}",
        "",
      );
      expect(readFileSync(file, "utf8"), runner).toContain(`data-lex={\`${prefix}\${`);
    }
    // The check itself: a prefix no screen draws is not found.
    expect(readFileSync(DRAWN.site_change, "utf8")).not.toContain("data-lex={`deal-${");
  });
});

describe("what is about to leave", () => {
  it("is listed word for word, the day last, and a part nobody stated has no row", () => {
    const rows = exactRows({ ...EMAIL, when: "Friday at 10:00" });
    expect(rows.map((r) => r.part)).toEqual(["to", "subject", "text", "when"]);
    expect(rows[2]).toEqual({ part: "text", text: EMAIL.text });
    expect(exactRows(null)).toEqual([]);
  });

  it("a TikTok post's settings stand under its words, with the music terms", () => {
    const rows = exactRows({ ...EMAIL, settings: "Comments off.", terms: "The music terms." });
    expect(rows).toContainEqual({
      part: "settings",
      text: "Comments off.",
      terms: "The music terms.",
    });
    expect(exactRows(EMAIL).some((r) => r.part === "settings")).toBe(false);
  });

  it("says an order has no price, never zero", () => {
    const none: ShowExact = { ...EMAIL, amount: { kind: "not_stated" } };
    expect(exactRows(none)).toContainEqual({ part: "amount", totals: null });
    const some: ShowExact = {
      ...EMAIL,
      amount: { kind: "stated", totals: [{ amount_minor: 2500, currency: "EUR" }], unpriced: 2 },
    };
    expect(exactRows(some)).toContainEqual({
      part: "amount",
      totals: [{ amount_minor: 2500, currency: "EUR" }],
      unpriced: 2,
    });
  });
});

/* ── as it is drawn ── */

const draw = (el: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      el,
    ),
  );
/** The line as the markup writes its apostrophe. */
const CHECKING = en.lexShow.checking.replace("'", "&#x27;");
/** What can be pressed here: the buttons, and the links that open in place (TASKS-TEDI 128). */
const buttons = (html: string) =>
  [...html.matchAll(/<(button|a)(?=[^>]*data-in-place|(?<=button)[^>]*>)[^>]*>([^<]+)<\/\1>/g)].map(
    (m) => m[2],
  );

describe("the bar on the screen", () => {
  const drawBar = (view: ShowingView, over: Partial<BarInput> = {}, rest = 0) =>
    draw(
      createElement(LexBar, {
        bar: bar(view, over),
        view,
        rest,
        locale: "en",
        tr: englishTr("lexShow"),
        signIn: "/login?next=%2Fpipeline",
        acts: { press: () => {}, undo: () => {}, show: () => {}, leave: () => {} },
        onOpen: null,
      }),
    );

  it("shows who, what and the words above one press and Not now", () => {
    const html = drawBar(leaves());
    expect(html).toContain("Anna Kiss, anna@example.com");
    expect(html).toContain("still interested?");
    expect(buttons(html)).toEqual(["Send it", "Not now"]);
    expect(html.indexOf("still interested?")).toBeLessThan(html.indexOf("Send it"));
  });

  it("shows an order's money and its lines without a price", () => {
    const html = drawBar(
      leaves({
        subject: "purchase_order",
        press: "order",
        exact: {
          ...EMAIL,
          amount: {
            kind: "stated",
            totals: [{ amount_minor: 2500, currency: "EUR" }],
            unpriced: 2,
          },
        },
      }),
    );
    expect(html).toContain("€25");
    expect(html).toContain("2 lines have no price");
    expect(buttons(html)).toEqual(["Order it", "Not now"]);
  });

  it("has no press while the row is being read after no answer", () => {
    const html = drawBar(leaves(), { doing: { is: "checking" } });
    expect(buttons(html)).toEqual(["Close"]);
    expect(html).toContain(CHECKING);
  });

  it("says how many come after this one, and nothing when it is the last", () => {
    expect(drawBar(leaves(), {}, 2)).toContain("2 more after this");
    expect(drawBar(leaves())).not.toContain("more after this");
  });
});

describe("in the conversation", () => {
  const shows = (view: ShowingView, over: Partial<ShownHere> = {}): ShownHere => ({
    showing: [view],
    checking: null,
    onShow: () => {},
    onPress: async () => ({ kind: "answered" }),
    ...over,
  });
  const card: ChangeCardView = {
    id: "c1",
    reply_id: "r1",
    status: "prepared",
    summary: "Reply within 12 hours",
    current: "24 hours",
    proposed: "12 hours",
    link: "/support?focus=sp-time",
    screen: "Support",
    confirm: "Put it in my queue",
    prepare: "proposal",
    result: null,
  };
  const drawCard = (view: ShowingView, over: Partial<ShownHere> = {}) =>
    draw(createElement(ChangeCard, { card, onChanged: () => {}, view, shows: shows(view, over) }));

  it("presses a change inside ScaleX, or shows it on its page", () => {
    expect(buttons(drawCard(inside()))).toEqual(["Make this change", "Show me"]);
  });

  it("has no press for what leaves: that is under its exact words, on the page", () => {
    const answer = inside({
      subject: "knowledge_answer",
      leaves: true,
      press: "publish",
      exact: { ...EMAIL, where: "Your website" },
    });
    expect(buttons(drawCard(answer))).toEqual(["Show me"]);
    expect(
      buttons(draw(createElement(ShownLine, { view: leaves(), onShow: () => {}, said: "" }))),
    ).toEqual(["Show me"]);
  });

  it("has no press while nobody knows whether the last one went through", () => {
    const html = drawCard(inside(), { checking: "c1" });
    expect(buttons(html)).toEqual(["Show me"]);
    expect(html).toContain(CHECKING);
    // Nor says it isn't made: that isn't known either.
    expect(html).not.toContain("not yet made");
    expect(drawCard(inside())).toContain("not yet made");
  });

  it("doesn't say again what the reply says already", () => {
    const done = leaves({ state: "done", said: "Sent to Anna Kiss." });
    const line = (said: string) =>
      draw(createElement(ShownLine, { view: done, onShow: () => {}, said }));
    expect(line("Done. Sent to Anna Kiss.")).not.toContain("Sent to Anna Kiss.");
    expect(line("I drafted it.")).toContain("Sent to Anna Kiss.");
  });
});
