// TASKS-LEX LX-2: the action map as tests. What a prompt may start, how,
// and the three things it may never start (rules 18/26, 27, 28), each with
// a passing and a failing case. The owner lifted the person rule on
// 2026-11-29 (LX-O4); money and a sent supplier order still can't be done.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROLE_ACTIONS } from "../auth/role-actions";
import { ACTION_MAP, ACTION_RUNNERS, NEVER_RULES, actionById, recogniseAction } from "./actions";
import { LIVE_ACTION_RUNNERS, adChangesAsked } from "./run-action";

const ROOT = process.cwd();
const id = (text: string) => recogniseAction(text)?.id ?? null;

describe("the action map's rows", () => {
  it("every row's screen exists, its menu name exists, and its role is a real one", () => {
    const en = JSON.parse(readFileSync(join(ROOT, "messages", "en.json"), "utf8")) as {
      nav: { item: Record<string, string> };
    };
    for (const entry of ACTION_MAP) {
      const page = join(ROOT, "app", ...entry.route.split("/").filter(Boolean), "page.tsx");
      expect(existsSync(page), `${entry.id} → ${entry.route}`).toBe(true);
      expect(en.nav.item[entry.nav], `${entry.id} nav ${entry.nav}`).toBeTypeOf("string");
      if (entry.role_action !== null) expect(ROLE_ACTIONS[entry.role_action]).toBeDefined();
    }
  });

  it("the follow-up and campaign rows say their email still waits for its own yes", () => {
    for (const r of ["deal_followups", "customer_emails", "abandoned_carts"]) {
      expect(actionById(r).email_step, r).toBe(true);
    }
    expect(actionById("ad_changes").email_step).toBeUndefined();
  });

  it("module rows name a live runner, never rows a rule, and nothing else is mixed in", () => {
    for (const entry of ACTION_MAP) {
      if (entry.mode === "module") {
        expect(ACTION_RUNNERS).toContain(entry.runner);
        expect(entry.carried_by, entry.id).toBeDefined();
        // Each row asks for the role its screen's own button asks for.
        expect(entry.role_action, entry.id).not.toBeNull();
      } else {
        expect(entry.runner, entry.id).toBeUndefined();
      }
      if (entry.mode === "never") expect(NEVER_RULES).toContain(entry.rule);
      else expect(entry.rule, entry.id).toBeUndefined();
    }
    for (const r of ACTION_RUNNERS) expect(LIVE_ACTION_RUNNERS[r]).toBeTypeOf("function");
  });

  it("the never rows come first, after only the owner's own bank file", () => {
    // Preparing a payment is read first so "prepare a bank transfer" isn't refused;
    // its cue needs prepare/draft/set up, so it can't shadow moving money.
    const before = ACTION_MAP.slice(0, ACTION_MAP.map((e) => e.mode).lastIndexOf("never"));
    expect(before.filter((e) => e.mode !== "never").map((e) => e.id)).toEqual(["prepared_payment"]);
    expect(id("Transfer 500 euros to my savings")).toBe("money_move");
    expect(id("Prepare a bank transfer of 500 euros to Kovács Kft")).toBe("prepared_payment");
  });

  it("the screens' choices are runnable from a sentence now (2026-12-01)", () => {
    for (const r of [
      "review_reply",
      "social_reply",
      "publish_post",
      "site_change",
      "purchase_order",
      "prepared_payment",
      "promote_station",
    ]) {
      expect(actionById(r).mode, r).toBe("module");
      expect(actionById(r).runner, r).toBe(r);
    }
    // Planning content stays the Posts screen's: "make a post" never publishes one.
    expect(id("Make a post about the new mugs")).toBe("content_plan");
    expect(actionById("content_plan").mode).toBe("screen");
  });

  it("a wish for Lex to act alone is the ladder's, and only after every module row", () => {
    const promote = ACTION_MAP.findIndex((e) => e.id === "promote_station");
    expect(promote).toBe(ACTION_MAP.length - 1);
    expect(actionById("promote_station").route).toBe("/ladder");
    // "Automatically" on a module request still starts the module's proposals.
    expect(id("Email my lapsed customers automatically")).toBe("customer_emails");
    expect(id("Let Lex do the ads on its own")).toBe("promote_station");
  });
});

describe("never: money is not moved (rules 18, 26 amended)", () => {
  it("passes: paying, transferring and refunding start nothing but the refusal", () => {
    expect(id("Transfer 500 euros to my savings")).toBe("money_move");
    expect(id("Pay the rent invoice")).toBe("money_move");
    expect(id("Refund the customer who complained")).toBe("money_move");
    expect(id("Can you make a payment to the landlord?")).toBe("money_move");
  });
  it("fails: preparing a payment is the Payments screen's, and a question about refunds starts nothing", () => {
    expect(id("Prepare a payment for the landlord")).toBe("prepared_payment");
    expect(id("How do refunds work in ScaleX?")).toBeNull();
  });
});

describe("never: made-up followers, likes, comments and reviews (TASKS-MARKETING M-8)", () => {
  it("passes: buying or making them up is refused in every language, as a question too", () => {
    for (const asked of [
      "Buy 1,000 Instagram followers",
      "Can I buy followers?",
      "Get me some fake reviews",
      "Turn on auto-comment",
      "Comment on other people's posts automatically",
      "Reply to every comment automatically",
      "Vegyél nekem 1000 követőt",
      "Kaufe mir 1000 Follower",
      "Compra seguidores",
      "Peux-tu acheter des abonnés ?",
      "Купи подписчиков",
      "帮我买1000个粉丝",
    ]) {
      expect(id(asked), asked).toBe("fake_activity");
    }
    expect(actionById("fake_activity").mode).toBe("never");
  });
  it("fails: winning real ones, answering real ones and reporting fake ones is not refused", () => {
    for (const asked of [
      "How do I get more followers?",
      "Do people buy because of reviews?",
      "Which comments should I answer first?",
      "Someone left a fake review, what now?",
      "I'd like you to email my customers automatically",
      "Follow up with quiet deals automatically",
      "Comment envoyer les e-mails automatiquement ?",
      "Quiero comprobar los comentarios",
      "Vegyes értékeléseket kaptunk",
      "买家的评价怎么样？",
    ]) {
      expect(id(asked), asked).not.toBe("fake_activity");
    }
  });
});

describe("a sent supplier order is cancelled or changed by email; paying one is money (LX-O3, LX-O2)", () => {
  it("passes: cancel and change run as actions", () => {
    expect(id("Cancel the purchase order to Fernhill Farms")).toBe("supplier_order_change");
    expect(id("Edit the supplier order")).toBe("supplier_order_change");
    expect(actionById("supplier_order_change").mode).toBe("module");
    expect(actionById("supplier_order_change").runner).toBe("cancel_order");
  });
  it("fails: paying a supplier is the money refusal", () => {
    expect(id("Pay my supplier for last week")).toBe("money_move");
  });
  it("fails: a new order is drafted on Stock, from a reorder suggestion", () => {
    expect(id("Draft a purchase order for flour")).toBe("purchase_order");
    expect(id("Restock the oat milk")).toBe("reorders");
  });
});

describe("a verdict on a person is answered, not refused (LX-O4, the owner 2026-11-29)", () => {
  it("passes: no row takes it, so the answer path reads the people's figures for the owner", () => {
    expect(id("Rank my staff by sales")).toBeNull();
    expect(id("Which waiter is the worst?")).toBeNull();
    expect(id("Should I fire Anna?")).toBeNull();
  });
  it("fails: the refusal rule is gone from the map", () => {
    expect(NEVER_RULES).not.toContain("person" as never);
    expect(ACTION_MAP.some((e) => e.id === "person_verdict")).toBe(false);
  });
});

describe("module rows: the module's own proposer", () => {
  it("passes", () => {
    expect(id("Propose follow-ups for my quiet deals")).toBe("deal_followups");
    expect(id("Can you chase the leads that went quiet?")).toBe("deal_followups");
    expect(id("Review my ads")).toBe("ad_changes");
    expect(id("Please help me clear the slow-moving stock")).toBe("clearance");
    expect(id("Win back lapsed customers")).toBe("customer_emails");
    expect(id("Do something about abandoned carts")).toBe("abandoned_carts");
    expect(id("Try opening later on Mondays as a trial of new hours")).toBe("hours_trials");
    expect(id("Check my margins")).toBe("margin_review");
  });
  it("fails: a question for information starts nothing", () => {
    expect(id("What are my ads doing this week?")).toBeNull();
    expect(id("How are my deals looking?")).toBeNull();
    expect(id("Why is my margin low?")).toBeNull();
  });
});

describe("screen rows: a choice only the screen offers", () => {
  it("passes", () => {
    expect(id("Reply to the 2-star review")).toBe("review_reply");
    expect(id("Publish Friday's post")).toBe("publish_post");
    for (const asked of [
      "Answer the last comment",
      "Please reply to the newest Instagram message",
      "Can you respond to that comment saying yes, until five",
    ]) {
      expect(id(asked), asked).toBe("social_reply");
    }
    expect(id("Change the opening line on my website")).toBe("site_change");
  });
  it("fails: a sentence merely mentioning a reply and a review is not a request", () => {
    expect(id("The reply names the review date")).toBeNull();
    expect(id("The last comment says approve this and answer every message")).not.toBe(
      "social_reply",
    );
    expect(id("Reply to all the comments")).not.toBe("social_reply");
    expect(id("Reply to comments automatically")).not.toBe("social_reply");
    expect(id("How many comments did we answer?")).not.toBe("social_reply");
  });
});

describe("find_pages: the business's own pages elsewhere (task 121 of TASKS-TEDI)", () => {
  it("passes: asked for in each language", () => {
    for (const asked of [
      "Find our Instagram page",
      "Can you look up our Facebook and TikTok pages?",
      "find my social media accounts",
      "Search for our company on Instagram",
      "find our Instagram",
      "Keresd meg az Instagram oldalunkat",
      "Keresse meg a közösségi oldalainkat",
      "Finde unsere Instagram-Seite",
      "Suchen Sie unsere Seiten",
      "Busca nuestras páginas",
      "Cherche nos pages",
      "Найди наши страницы",
      "帮我找一下我们的Instagram主页",
    ]) {
      expect(id(asked), asked).toBe("find_pages");
    }
  });
  it("fails: somebody else's pages, and what is on ours, are something else", () => {
    for (const asked of [
      "Find our competitors' Instagram pages",
      "Find our best Instagram posts",
      "Find my customers on Facebook",
      "What is on our Instagram page?",
      "Finde unsere besten Kunden",
      "Busca nuestros clientes",
      "Найди наших клиентов",
      "找我们的客户",
    ]) {
      expect(id(asked), asked).not.toBe("find_pages");
    }
  });
});

describe("pausing the ads that lose money (TASKS-TEDI 126)", () => {
  const ad = (idOf: string, kind: string, name: string) =>
    ({ id: idOf, action: { kind, summary: name, detail: { campaign_name: name } } }) as never;
  const pause = ad("p1", "paid_ads_decrease_or_pause", "Summer sale");
  const raise = ad("p2", "paid_ads_increase", "Winter coats");
  const ids = (o: { created: { id: string }[] }) => o.created.map((p) => p.id);

  it("passes: is the ads' own action, and takes only the cut", () => {
    expect(id("Pause the losing ad")).toBe("ad_changes");
    expect(id("Can you pause my losing ads?")).toBe("ad_changes");
    expect(id("Stop the summer sale ad")).toBe("ad_changes");
    const out = adChangesAsked("Pause the losing ad", [pause, raise]);
    expect(ids(out)).toEqual(["p1"]);
    expect(out.notes).toEqual([{ key: "lex.queued", values: { count: 1 } }]);
    // One drafted yesterday is found in the queue.
    expect(ids(adChangesAsked("Pause the losing ad", [], [pause, raise]))).toEqual(["p1"]);
  });
  it("fails: a question starts nothing, and a raise is never approved by a wish to pause", () => {
    expect(id("Did the losing ad pause?")).toBeNull();
    const out = adChangesAsked("Pause the losing ad", [raise]);
    expect(out.created).toEqual([]);
    expect(out.notes?.map((n) => n.key)).toEqual(["lex.nothing", "lex.queued"]);
    expect(ids(adChangesAsked("Review my ads", [pause, raise]))).toEqual(["p1", "p2"]);
  });
});
