// Each platform's permission to change things, and going to it (TASKS-TEDI 103, 142).

import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { NO_READ_SIDE, RAISES } from "../../lib/execution/raises";
import { SERVICE_ID } from "./posting";
import type { WriteCardId } from "./raise";
import { WRITE_CARDS, WRITE_CARD_IDS, canAsk, isWriteCard, returnCard } from "./raise";
import { cardDrawn, openForm, showCard } from "./show-card";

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
      // What it means, and what it says once given, for every one.
      expect(C.change.does, id).toHaveProperty(id);
      expect(C.change.may, id).toHaveProperty(id);
    }
  });

  it("no two stand in one row, so each platform has its own", () => {
    // But for the posting service's own: one of them or the own sign-in stands there (rows.ts).
    const service = new Set<string>(Object.values(SERVICE_ID));
    const rows = WRITE_CARD_IDS.filter((id) => !service.has(id)).map((id) => WRITE_CARDS[id].row);
    expect(new Set(rows).size).toBe(rows.length);
    for (const id of service) expect(rows).toContain(WRITE_CARDS[id as WriteCardId].row);
    // Read with a key of its own: exactly those an account being read can be raised to in its own row.
    expect(WRITE_CARD_IDS.filter((id) => WRITE_CARDS[id].reads === "apart")).toEqual([
      "meta_ads",
      "shopify_write",
    ]);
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
      else if ((Object.values(SERVICE_ID) as string[]).includes(id)) {
        expect(drawn).toContain("aria-controls={`cn-grant-posting-${platform}`}");
        expect(grant).toBe(`posting-${WRITE_CARDS[id].row}`);
      } else expect(drawn, id).toContain(`aria-controls="cn-grant-${grant}"`);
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

  it("opens the form where it stands, without moving the page, and knows a card that isn't there", () => {
    const p = page("false");
    openForm("shopify_write", p.doc);
    expect(p.did).toEqual(["press"]);
    expect(cardDrawn("shopify_write", p.doc)).toBe(true);
    expect(cardDrawn("google_ads", p.doc)).toBe(false);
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

describe("the card a sign-in comes back for", () => {
  it("is the one its address names", () => {
    expect(returnCard("?meta=pick&provider=meta_ads")).toBe("meta_ads");
    expect(returnCard("?meta=error&reason=signed_out")).toBe("meta_publish");
    expect(returnCard("?instagram=error&reason=scope")).toBe("instagram_publish");
    expect(returnCard("?tiktok=cancelled")).toBe("tiktok_publish");
    expect(returnCard("?tiktokads=error")).toBe("tiktok_ads");
    expect(returnCard("?google=pick")).toBe("google_business_reviews");
    expect(returnCard("?gads=pick")).toBe("google_ads");
    expect(returnCard("?posting=connected&platform=instagram")).toBe("instagram_service");
    expect(returnCard("?posting=error&platform=facebook&reason=no_pages")).toBe("facebook_service");
    expect(returnCard("?posting=cancelled&platform=tiktok")).toBe("tiktok_service");
  });

  it("is none for a source being read, the set-up guide or a plain address", () => {
    // Nor for the posting service's when it doesn't say which platform it was.
    for (const s of [
      "?posting=error&reason=signed_out",
      "",
      "?tab=write",
      "?focus=cn-src-shopify",
      "?guide=page",
      "?reason=scope",
    ]) {
      expect(returnCard(s), s).toBeNull();
    }
  });
});
