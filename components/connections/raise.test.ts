// "Give more access" and the permission cards it leads to (TASKS-TEDI 103).

import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { NO_READ_SIDE, RAISES } from "../../lib/execution/raises";
import type { Raise } from "../../lib/execution/raises";
import { RaiseCard } from "./RaiseCard";
import type { WriteCardId } from "./raise";
import {
  WRITE_CARDS,
  WRITE_CARD_IDS,
  canAsk,
  cardFromSearch,
  isWriteCard,
  stillRaisable,
  writePlaces,
} from "./raise";
import { showCard } from "./show-card";

const C = en.connections;

describe("the permission cards", () => {
  it("has one for every permission an account can be raised to", () => {
    for (const id of Object.values(RAISES).flat()) expect(isWriteCard(id), id).toBe(true);
    // Approved one by one, elsewhere: no card here.
    expect(isWriteCard("purchase_order")).toBe(false);
    for (const id of WRITE_CARD_IDS) {
      expect(
        id in NO_READ_SIDE ||
          Object.values(RAISES)
            .flat()
            .includes(id as never),
        id,
      ).toBe(true);
      expect(C.raise.does, id).toHaveProperty(id);
    }
  });

  it("leads to a title and a button the sections really draw", () => {
    const dir = "components/connections";
    const drawn = readdirSync(dir)
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => readFileSync(`${dir}/${f}`, "utf8"))
      .join("\n");
    for (const id of WRITE_CARD_IDS) {
      const { title, grant } = WRITE_CARDS[id];
      if (id === "meta_ads" || id === "shopify_write") {
        // Drawn by the one card the three pasted-token permissions share.
        expect(drawn).toContain("WRITE_CARDS[provider].title");
      } else expect(drawn, id).toContain(`"${title}"`);
      if (grant === id) expect(drawn).toContain("aria-controls={`cn-grant-${p.id}`}");
      else expect(drawn, id).toContain(`aria-controls="cn-grant-${grant}"`);
    }
  });
});

describe("taking someone to a card", () => {
  /** A page whose form is drawn after the press, as React does it, and what happened on it, in order. */
  const page = (expanded: string | null) => {
    const did: string[] = [];
    let form = false;
    const heading = {
      tabIndex: 0,
      closest: () => ({ scrollIntoView: () => did.push(form ? "scroll, form drawn" : "scroll") }),
      focus: () => did.push("focus"),
    };
    const button = { getAttribute: () => expanded, click: () => did.push("press") };
    const doc = {
      getElementById: (id: string) => (id === WRITE_CARDS.shopify_write.title ? heading : null),
      querySelector: (q: string) =>
        expanded !== null && q.includes("cn-grant-shopify_write") ? button : null,
    } as unknown as Document;
    const drawn = (then: () => void) => {
      form = did.includes("press");
      then();
    };
    return { did, doc, drawn };
  };

  it("opens it, and scrolls only once the form is on the page", () => {
    const p = page("false");
    let then = () => undefined as void;
    showCard({ card: "shopify_write", open: true }, p.doc, (f) => {
      then = f;
    });
    // The page is still short here: scrolling now would stop halfway.
    expect(p.did).toEqual(["press"]);
    p.drawn(then);
    expect(p.did).toEqual(["press", "scroll, form drawn", "focus"]);
  });

  it("never closes one already open, and opens none when only shown", () => {
    for (const [expanded, open] of [
      ["true", true],
      ["false", false],
      [null, true],
    ] as const) {
      const p = page(expanded);
      showCard({ card: "shopify_write", open }, p.doc, p.drawn);
      expect(p.did).toEqual(["scroll", "focus"]);
    }
  });
});

describe("whether a permission can be asked for here", () => {
  const listed = ["shopify_write", "tiktok_publish"];

  it("one with its own sign-in only where that is set up and its card was read", () => {
    const ask = (view: { configured: boolean } | null) =>
      canAsk("tiktok_publish", { signIns: { tiktok_publish: view }, listed });
    expect(ask({ configured: true })).toBe(true);
    expect(ask({ configured: false })).toBe(false);
    expect(ask(null)).toBe(false);
  });

  it("the others where the write side lists them, and never one without a card", () => {
    expect(canAsk("shopify_write", { signIns: {}, listed })).toBe(true);
    expect(canAsk("meta_ads", { signIns: {}, listed })).toBe(false);
    expect(canAsk("purchase_order", { signIns: {}, listed: ["purchase_order"] })).toBe(false);
  });
});

describe("what is said after connecting", () => {
  it("goes once the account is disconnected or its access given, so the next time is said anew", () => {
    const row: Raise = { write: "shopify_write", from: "shopify", how: "allow" };
    expect(stillRaisable(["shopify_write"], [row])).toEqual(["shopify_write"]);
    expect(stillRaisable(["shopify_write"], [])).toEqual([]);
    expect(stillRaisable([], [row])).toEqual([]);
    expect(stillRaisable(["shopify_write"], [{ ...row, from: null, how: "reconnect" }])).toEqual(
      [],
    );
  });
});

describe("the card an address is about", () => {
  it("is the one it names, or the one a sign-in comes back for", () => {
    expect(cardFromSearch("?tab=write&focus=cn-gads-title")).toBe("google_ads");
    expect(cardFromSearch("?tab=write&focus=cn-write-title-social")).toBe("meta_publish");
    expect(cardFromSearch("?meta=pick&provider=meta_ads")).toBe("meta_ads");
    expect(cardFromSearch("?meta=error&reason=signed_out")).toBe("meta_publish");
    expect(cardFromSearch("?instagram=error&reason=scope")).toBe("instagram_publish");
    expect(cardFromSearch("?tiktok=cancelled")).toBe("tiktok_publish");
    expect(cardFromSearch("?tiktokads=error")).toBe("tiktok_ads");
    expect(cardFromSearch("?google=pick")).toBe("google_business_reviews");
  });

  it("is none for a source being read, the set-up guide or a plain address", () => {
    for (const s of ["", "?tab=write", "?focus=cn-src-shopify", "?guide=page", "?reason=scope"]) {
      expect(cardFromSearch(s), s).toBeNull();
    }
  });
});

describe("which cards are in sight", () => {
  const places = (i: Partial<Parameters<typeof writePlaces>[0]>) =>
    writePlaces({
      drawn: WRITE_CARD_IDS,
      held: new Set(),
      raisable: new Set(),
      asked: null,
      kept: new Set(),
      ...i,
    });
  const some = (...ids: WriteCardId[]) => new Set<string>(ids);

  it("puts what is given first and folds the rest, losing none", () => {
    const p = places({ held: some("google_ads"), raisable: some("shopify_write") });
    expect(p.given).toEqual(["google_ads"]);
    expect(p.next).toEqual(["shopify_write"]);
    expect([...p.given, ...p.next, ...p.rest].sort()).toEqual([...WRITE_CARD_IDS].sort());
  });

  it("asked for one, folds the others not given, but never one given", () => {
    const p = places({
      held: some("google_ads"),
      raisable: some("shopify_write", "meta_ads"),
      asked: "meta_ads",
    });
    expect(p).toMatchObject({ given: ["google_ads"], next: ["meta_ads"] });
    expect(p.rest).toContain("shopify_write");
  });

  it("once the one asked for is given, the others that can be are back in sight", () => {
    const p = places({
      held: some("meta_ads"),
      raisable: some("shopify_write"),
      asked: "meta_ads",
    });
    expect(p).toMatchObject({ given: ["meta_ads"], next: ["shopify_write"] });
  });

  it("keeps in sight a card that just said something, and draws none it couldn't read", () => {
    expect(places({ kept: some("tiktok_publish") }).next).toEqual(["tiktok_publish"]);
    expect(places({ drawn: ["email_campaign"], raisable: some("shopify_write") })).toEqual({
      given: [],
      next: [],
      rest: ["email_campaign"],
    });
  });
});

describe("the card beside the platforms", () => {
  const card = (rows: Raise[], why: string | null = null, instagramApart = true) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        createElement(RaiseCard, { rows, why, instagramApart, onRaise: () => undefined }),
      ),
    );
  const shop: Raise = { write: "shopify_write", from: "shopify", how: "allow" };
  const page: Raise = { write: "meta_publish", from: "meta_ads", how: "allow" };

  it("is not drawn with nothing to raise", () => {
    expect(card([])).toBe("");
  });

  it("one row each: the account, what it allows, one button that works", () => {
    const html = card([shop, page]);
    expect(html.match(/<li/g)).toHaveLength(2);
    expect(html).toContain("Shopify");
    expect(html).toContain(C.raise.does.shopify_write);
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).not.toContain("disabled");
    expect(html).toContain(C.consent.approval);
  });

  it("a paused one says so and reconnects", () => {
    const html = card([{ write: "instagram_publish", from: null, how: "reconnect" }]);
    expect(html).toContain(C.write.status.paused);
    expect(html).toContain(C.write.reconnect);
    expect(html).not.toContain(`>${C.raise.allow}<`);
  });

  it("one given under earlier wording is reconnected, and isn't called paused", () => {
    const html = card([{ write: "google_business_reviews", from: null, how: "renew" }]);
    expect(html).toContain(C.write.reconnect);
    expect(html).not.toContain(`>${C.raise.allow}<`);
    expect(html).toContain(C.raise.does.google_business_reviews);
    expect(html).not.toContain(C.write.status.paused);
  });

  it("names Instagram with the Page only where it has no sign-in of its own", () => {
    expect(card([page], null, false)).toContain("Facebook and Instagram");
    expect(card([page])).not.toContain("Instagram");
  });

  it("a role that can't give access sees the rows, no working button, and why", () => {
    const html = card([shop], "Only an owner can.");
    expect(html).toContain("Shopify");
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).toContain("Only an owner can.");
  });
});
