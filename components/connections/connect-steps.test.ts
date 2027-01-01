// What surrounds a connection's steps, as drawn (TASKS-MARKETING G-4): the
// opening, what a pasted key is, the step to go back to, and one line where a
// platform isn't available yet.

import { createElement } from "react";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import type { StepsState } from "./ConnectSteps";
import { FixNote, KeyNote, ShowMeHow, SignInSteps, StepsView, WithSteps } from "./ConnectSteps";
import { stepAt } from "./fix";
import { GUIDE_DATA } from "./guide-data";
import type { GoogleAdsView } from "./GoogleAdsSection";
import { GoogleAdsSection } from "./GoogleAdsSection";
import type { GoogleView } from "./GoogleBusinessSection";
import { GoogleBusinessSection } from "./GoogleBusinessSection";
import type { TikTokView } from "./TikTokAdsSection";
import { TikTokAdsSection } from "./TikTokAdsSection";
import type { TikTokPostingView } from "./TikTokPostingSection";
import { TikTokPostingSection } from "./TikTokPostingSection";

const C = en.connections;
const nothing = () => undefined;

function drawn<P extends object>(of: ComponentType<P>, props: P): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(of, props),
    ),
  ).replace(/&#x27;/g, "'");
}

const steps = (open: boolean): StepsState => ({
  open,
  asked: null,
  toggle: nothing,
  show: nothing,
});

describe("a connection's opening", () => {
  const opening = (id: "ga4" | "google_ads" | "instagram", open: boolean) =>
    drawn(WithSteps, {
      id,
      steps: steps(open),
      written: "THE STEPS",
      children: "THE BOX",
    });

  it("says what it gives, how many steps and what to have ready, beside the box", () => {
    const html = opening("ga4", false);
    expect(html).toContain(C.opening.ga4.gives);
    expect(html).toContain(`About ${GUIDE_DATA.ga4.steps.length + 1} steps.`);
    expect(html).toContain(C.opening.ga4.ready);
    expect(html).toContain(C.opening.computer);
    expect(html).toContain("THE BOX");
    // The way to the steps comes before the box, on a phone too.
    expect(html.indexOf(C.opening.show)).toBeLessThan(html.indexOf("THE BOX"));
    expect(html).not.toContain("THE STEPS");
  });

  it("shows the steps when asked, with the box still there", () => {
    const html = opening("ga4", true);
    // The walk stands in place of the written steps.
    expect(html).toContain(C.guides.cloud.start.name);
    expect(html).not.toContain("THE STEPS");
    expect(html).toContain("THE BOX");
    expect(html).toContain('aria-expanded="true"');
  });

  it("the steps are the filled button only where a key has to be fetched first", () => {
    expect(opening("ga4", false)).toContain('class="next cn-how"');
    // Signing in is on the card itself, and once open the walk has the filled one.
    expect(opening("google_ads", false)).toContain('class="ghost cn-how"');
    expect(opening("ga4", true)).toContain('class="ghost quiet cn-how"');
  });

  it("what opens with words of its own has the same way to its steps, folded at first", () => {
    const html = drawn(ShowMeHow, { id: "bank_statement" });
    expect(html).toContain(C.opening.show);
    expect(html).not.toContain(C.guides.bank.start.name);
    const open = drawn(StepsView, { id: "bank_statement", asked: null, written: null });
    expect(open).toContain(C.guides.bank.start.name);
    expect(open).toContain(C.guides.bank.done.name);
    // A picture's words are said too, never left as a key.
    expect(open).not.toContain("say:");
  });

  it("asks Instagram's own question first, and counts and shows no steps before the answer", () => {
    for (const open of [false, true]) {
      const html = opening("instagram", open);
      expect(html).toContain(C.guides.ig.ask.question);
      expect(html).toContain("THE BOX");
      expect(html).not.toMatch(/About \d+ steps/);
      expect(html).not.toContain(C.guides.ig.account.name);
      expect(html).not.toContain("cn-how");
      expect(html).toContain('data-steps="shut"');
    }
    expect(opening("google_ads", false)).not.toContain('class="gq"');
  });

  it("in one column there is one thing at a time: the question, and nothing else yet", () => {
    const column = (props: Record<string, unknown>) =>
      drawn(WithSteps, {
        id: "instagram_service",
        steps: steps(false),
        column: true,
        children: "THE BOX",
        ...props,
      });
    const asking = column({});
    expect(asking).toContain(C.guides.ig.ask.question);
    expect(asking).not.toContain("THE BOX");
    expect(asking).not.toContain(C.opening.show);
    // Back from a sign-in, the form is there again and the steps come after it.
    const again = column({ ask: false });
    expect(again).not.toContain(C.guides.ig.ask.question);
    expect(again.indexOf("THE BOX")).toBeGreaterThan(-1);
    expect(again.indexOf("THE BOX")).toBeLessThan(again.indexOf(C.opening.show));
    // A platform with no question starts with the sign-in.
    const tiktok = column({ id: "tiktok_service" });
    expect(tiktok).toContain("THE BOX");
    expect(tiktok).toContain(C.opening.tiktok_service.ready);
  });

  it("whoever is sent to a step sees it, answered or not", () => {
    const html = drawn(WithSteps, {
      id: "instagram",
      steps: { ...steps(true), asked: { step: { id: "sign_in", n: 4 }, round: 1 } },
      children: "THE BOX",
    });
    expect(html).not.toContain(C.guides.ig.ask.question);
    expect(html).toContain('data-steps="open"');
    expect(html).toContain("About 6 steps.");
  });

  it("asks for no computer where a phone will do", () => {
    expect(opening("google_ads", false)).not.toContain(C.opening.computer);
  });

  it("a sign-in's steps name its platform, and only Google asks which one to read", () => {
    const google = drawn(SignInSteps, { id: "google_ads", platform: "Google" });
    expect(google).toContain("Google’s own page");
    expect(google).toContain(C.opening.signIn.pick);
    const tiktok = drawn(SignInSteps, { id: "tiktok_ads", platform: "TikTok" });
    expect(tiktok).toContain("TikTok’s own page");
    expect(tiktok).not.toContain(C.opening.signIn.pick);
  });
});

describe("a pasted key", () => {
  it("of the wrong kind is named, with the step to go back to", () => {
    const html = drawn(KeyNote, {
      id: "stripe",
      verdict: { state: "wrong", kind: "stripe_public", point: "copy_key" },
      onStep: nothing,
    });
    expect(html).toContain(C.keyKind.is.stripe_public);
    expect(html).toContain(`Go back to step ${stepAt("stripe", "copy_key")?.n}`);
  });

  it("of the right kind is said to be, with no step", () => {
    const html = drawn(KeyNote, { id: "stripe", verdict: { state: "right" }, onStep: nothing });
    expect(html).toContain(C.keyKind.right);
    expect(html).not.toContain("<button");
    expect(html).toContain("<svg");
  });

  it("a wrong one gets no check", () => {
    const html = drawn(KeyNote, {
      id: "stripe",
      verdict: { state: "wrong", kind: "stripe_public", point: "copy_key" },
      onStep: nothing,
    });
    expect(html).not.toContain("<svg");
  });
});

describe("a refused connection", () => {
  it("names its step, and nothing where no step puts it right", () => {
    const html = drawn(FixNote, { id: "shopify", point: "install", onStep: nothing });
    const n = GUIDE_DATA.shopify.steps.findIndex((s) => s.id === "install") + 1;
    expect(html).toContain(`Show me step ${n}`);
    expect(drawn(FixNote, { id: "shopify", point: null, onStep: nothing })).toBe("");
  });
});

describe("a platform the server isn't set up for", () => {
  const shared = { consent: [], confirm_phrase: "", connection: null, scope: "" };
  const onChanged = async () => undefined;
  const gads = (configured: boolean): GoogleAdsView => ({
    ...shared,
    label: "Google Ads",
    configured,
    access_level: null,
    account: null,
    last_read: null,
    pick: null,
    pick_error: null,
  });
  const google = (configured: boolean): GoogleView => ({
    ...shared,
    label: "Google Business Profile",
    configured,
    not_set_up: configured ? null : "GOOGLE_CLIENT_ID is missing",
    what_it_can_do: "",
    needs: ["ScaleX's approval from Google"],
    nothing_written: "",
    revoke_note: "",
    location_title: null,
    last_read: null,
    pick: null,
    pick_error: null,
  });
  const tiktokAds = (configured: boolean): TikTokView => ({
    label: "TikTok Ads",
    configured,
    consent: [],
    scopes: [],
    confirm_phrase: "",
    connection: null,
    advertisers: null,
    last_read: null,
    pick: null,
    pick_max: 20,
    pick_error: null,
  });
  const tiktok = (configured: boolean): TikTokPostingView => ({
    ...shared,
    label: "TikTok posting",
    configured,
    held: null,
    audited: false,
    readback_scopes: [],
    account: null,
  });
  const cards = (configured: boolean) => ({
    google_ads: drawn(GoogleAdsSection, { view: gads(configured), onChanged }),
    google: drawn(GoogleBusinessSection, { view: google(configured), earlier: false, onChanged }),
    tiktok_ads: drawn(TikTokAdsSection, { view: tiktokAds(configured), onChanged }),
    tiktok: drawn(TikTokPostingSection, { view: tiktok(configured), onChanged }),
  });

  it("says so in one line, with nothing to press and no word of how it is set up", () => {
    for (const [id, html] of Object.entries(cards(false))) {
      expect(html, id).toContain("isn’t available in ScaleX yet.");
      expect(html.match(/<p/g), id).toHaveLength(1);
      expect(html, id).not.toMatch(/<button|<details|[A-Z]+_[A-Z_]+|developer|callback|approval/);
    }
  });

  it("a Google permission given for reading only is not said to post anything", () => {
    const { google: G, change } = en.connections;
    const held = (earlier: boolean) =>
      drawn(GoogleBusinessSection, {
        view: {
          ...google(true),
          connection: {
            id: "g1",
            status: "connected",
            location_title: "Fernhill",
            account_label: null,
            created_at: "2026-10-01T10:00:00Z",
            disconnected_at: null,
            last_error: null,
            granted_scopes: [],
          },
        } as unknown as GoogleView,
        earlier,
        onChanged,
      });
    expect(held(true)).toContain(G.earlier);
    expect(held(true)).not.toContain(change.may.google_business_reviews);
    expect(held(false)).toContain(change.may.google_business_reviews);
    expect(held(false)).not.toContain(G.earlier);
  });

  it("one that stopped is signed in to again in place; one that works is not asked again", () => {
    const held = (status: "connected" | "paused" | "failed") => {
      const connection = {
        id: "c1",
        status,
        granted_scopes: [],
        last_error: null,
        location_title: null,
        account_label: null,
        created_at: "2026-10-01T10:00:00Z",
        disconnected_at: null,
      };
      return {
        google_ads: drawn(GoogleAdsSection, {
          view: { ...gads(true), connection } as unknown as GoogleAdsView,
          onChanged,
        }),
        google: drawn(GoogleBusinessSection, {
          view: { ...google(true), connection } as unknown as GoogleView,
          earlier: false,
          onChanged,
        }),
        tiktok_ads: drawn(TikTokAdsSection, {
          view: { ...tiktokAds(true), connection } as unknown as TikTokView,
          onChanged,
        }),
        tiktok: drawn(TikTokPostingSection, {
          view: { ...tiktok(true), connection } as unknown as TikTokPostingView,
          onChanged,
        }),
      };
    };
    const again = `>${en.connections.write.reconnect}</button>`;
    for (const status of ["paused", "failed"] as const) {
      for (const [id, html] of Object.entries(held(status))) expect(html, id).toContain(again);
    }
    for (const [id, html] of Object.entries(held("connected"))) {
      expect(html, id).not.toContain(again);
    }
    // Reading now is offered while it works, never where it stopped.
    const readNow = `>${en.connections.settings.syncNow}</button>`;
    const works = held("connected");
    const ended = held("failed");
    for (const id of ["google_ads", "google", "tiktok_ads"] as const) {
      expect(works[id], id).toContain(readNow);
      expect(ended[id], id).not.toContain(readNow);
    }
  });

  it("a sign-in waiting for its pick: TikTok's ad accounts, none ticked; or why the list didn't come", () => {
    const picking = drawn(TikTokAdsSection, {
      view: {
        ...tiktokAds(true),
        pick: [
          { id: "1", name: "Shop ads", currency: "EUR" },
          { id: "2", name: "Agency", currency: "USD" },
        ],
      },
      onChanged,
    });
    expect(picking).toContain("Shop ads");
    expect(picking.match(/type="checkbox"/g)).toHaveLength(2);
    expect(picking).not.toContain("checked");
    const failed = drawn(GoogleAdsSection, {
      view: { ...gads(true), pick_error: "google_busy" },
      onChanged,
    });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain(en.connections.signInRead.again);
    // One that expired is started again: reading the list again would only fail.
    const expired = drawn(GoogleAdsSection, {
      view: { ...gads(true), pick_error: "start_again" },
      onChanged,
    });
    expect(expired).not.toContain(en.connections.signInRead.again);
  });

  it("and where it is set up, it can be connected", () => {
    for (const [id, html] of Object.entries(cards(true))) {
      expect(html, id).not.toContain("isn’t available in ScaleX yet.");
      expect(html, id).toContain("<button");
    }
  });
});
