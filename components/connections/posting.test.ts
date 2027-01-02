// Connecting Instagram and a Facebook Page through the posting service, as
// people see it (TASKS-TEDI 144): the button, what is asked before, whose
// account it is, and what is said when a sign-in stops.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { POSTING_SERVICE_REASONS } from "../../lib/execution/posting-service-login";
import type { PostingCard } from "../../lib/execution/posting-service-login";
import { EXECUTION_SCOPE_REGISTRY } from "../../lib/execution/scopes";
import { stepAt } from "./fix";
import { GUIDE_DATA } from "./guide-data";
import type { PostingPlatform, PostingReturn } from "./posting";
import {
  POSTING_NAME,
  SERVICE_ID,
  postingLink,
  postingReasonKey,
  postingReasonPoint,
  postingWho,
  readPostingReturn,
} from "./posting";
import {
  OwnWay,
  PostingInstead,
  PostingLeftover,
  PostingServiceSection,
} from "./PostingServiceSection";

const C = en.connections;
const P = C.posting;
const PLATFORMS: readonly PostingPlatform[] = ["instagram", "facebook", "tiktok"];
const onChanged = async () => undefined;

const card = (platform: PostingPlatform, over: Partial<PostingCard> = {}): PostingCard => ({
  platform,
  name: POSTING_NAME[platform],
  state: "not_connected",
  route: null,
  as: null,
  connection_id: null,
  connected_at: null,
  trouble: null,
  next: "sign_in",
  can_take_down: platform === "facebook",
  consent: EXECUTION_SCOPE_REGISTRY[SERVICE_ID[platform]].consent.map((c) => ({
    scope: c.scope,
    why: c.why,
  })),
  ...over,
});
const held = (platform: PostingPlatform, over: Partial<PostingCard> = {}): PostingCard =>
  card(platform, {
    state: "connected",
    route: "service",
    connection_id: "s1",
    connected_at: "2026-12-20T10:00:00Z",
    as:
      platform === "facebook"
        ? { name: "Fernhill Candles", handle: null, url: null }
        : {
            name: "Fernhill Candles",
            handle: "fernhill",
            url: `https://www.${platform}.com/fernhill`,
          },
    next: "none",
    ...over,
  });

const wrap = (child: ReturnType<typeof createElement>): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      child,
    ),
  ).replace(/&#x27;/g, "'");
const draw = (of: PostingCard, came: PostingReturn | null = null): string =>
  wrap(createElement(PostingServiceSection, { card: of, came, onChanged }));
const GIVEN = {
  posting: "granted",
  analytics: "granted",
  comments: "granted",
  messaging: "granted",
} as const;
/** Connected with everything given, or with the messages kept back. */
const whole = (over: Partial<PostingCard> = {}): PostingCard =>
  held("instagram", {
    areas: GIVEN,
    can_ask: ["posting", "analytics", "comments", "messaging"],
    more: null,
    ...over,
  });
const less = (over: Partial<PostingCard> = {}): PostingCard =>
  whole({
    areas: { ...GIVEN, messaging: "missing" },
    more: {
      areas: ["messaging"],
      consent: EXECUTION_SCOPE_REGISTRY.instagram_service.consent
        .filter((c) => c.scope.endsWith("_messages"))
        .map((c) => ({ scope: c.scope, why: c.why })),
    },
    ...over,
  });
const back = (over: Partial<PostingReturn>): PostingReturn => ({
  kind: "error",
  platform: "instagram",
  reason: null,
  ...over,
});

describe("before it is connected", () => {
  it("one button, named for the platform, and nothing filled until the form is open", () => {
    for (const p of PLATFORMS) {
      const html = draw(card(p));
      expect(html).toContain(`>${P.connect[p]}</button>`);
      expect(html).toContain(`aria-controls="cn-grant-posting-${p}"`);
      expect(html).not.toContain('class="next"');
      expect(html).not.toContain("<form");
    }
  });

  it("the form says who posts, what is allowed, and asks for the word before it leaves", () => {
    for (const p of PLATFORMS) {
      // A sign-in stopped on the way opens it again.
      const html = draw(card(p), back({ kind: "cancelled", platform: p }));
      expect(html).toContain(P.who[p]);
      expect(P.who[p]).toContain("Zernio");
      expect(html).toContain(C.consent.approval);
      expect(html).toContain('action="/api/connections/posting-service/start"');
      expect(html).toContain('method="post"');
      expect(html).toContain(`name="platform" value="${p}"`);
      expect(html).toContain('name="confirmation"');
      // One filled button on the page, and not before the word is typed.
      expect(html.match(/class="next"/g)).toHaveLength(1);
      expect(html).toMatch(/class="next" type="submit" disabled=""/);
      // Why it is off stands right under it, and is read with it.
      expect(html).toContain(`aria-describedby="cn-posting-${p}-missing"`);
      expect(html).toContain("Type <strong>allow</strong> in the box above");
      expect(html.indexOf('type="submit"')).toBeLessThan(html.indexOf("in the box above"));
      for (const line of card(p).consent) expect(html).toContain(line.why);
      // Only a Page can sit in a portfolio, and the box starts empty: it asks for more.
      expect(html.includes('name="portfolio"')).toBe(p === "facebook");
      expect(html).not.toContain("checked");
    }
  });

  it("TikTok's says that everyone can see the videos, and who can delete them", () => {
    const html = draw(card("tiktok"), back({ kind: "cancelled", platform: "tiktok" }));
    expect(html).toContain(C.consent.may.tiktok_service.a);
    expect(html).toContain(C.consent.may.tiktok_service.b);
    expect(html).toContain(`>${C.tiktok.signIn}</button>`);
    expect(html).not.toContain(C.guides.ig.ask.question);
    expect(html).not.toContain(C.consent.limit.tiktok_posting);
  });

  it("never names a key, an app or a developer", () => {
    for (const p of PLATFORMS) {
      expect(draw(card(p), back({ kind: "cancelled", platform: p }))).not.toMatch(
        /API|developer|token|ZERNIO_/,
      );
    }
  });
});

describe("whose account it is", () => {
  it("is @name on Instagram and TikTok, and the Page's name on Facebook", () => {
    expect(postingWho(held("instagram"))).toBe("@fernhill");
    expect(postingWho(held("tiktok"))).toBe("@fernhill");
    expect(
      postingWho(held("instagram", { as: { name: null, handle: "@fernhill", url: null } })),
    ).toBe("@fernhill");
    expect(postingWho(held("facebook"))).toBe("Fernhill Candles");
    expect(postingWho(card("facebook"))).toBeNull();
  });

  it("opens only an https address", () => {
    expect(postingLink(held("instagram"))).toBe("https://www.instagram.com/fernhill");
    const odd = { name: null, handle: null, url: "javascript:alert(1)" };
    expect(postingLink({ as: odd })).toBeNull();
  });

  it("is said when the person comes back, and what happens from now on", () => {
    const came = back({ kind: "connected" });
    const html = draw(held("instagram"), came);
    expect(html).toContain("Instagram is connected as @fernhill.");
    expect(html).toContain(C.firstRead.now.instagram_service);
    // Held for this business, it says why, on all three, and not that they go out.
    const why = "Until 31 January ScaleX only practises.";
    for (const platform of ["instagram", "facebook", "tiktok"] as const) {
      const now = C.firstRead.now[`${platform}_service`];
      const at = { ...came, platform };
      expect(draw(held(platform), at)).toContain(now);
      expect(draw(held(platform), at)).not.toContain(why);
      expect(draw(held(platform, { held: why }), at)).toContain(why);
      expect(draw(held(platform, { held: why }), at)).not.toContain(now);
    }
  });

  it("stays in the row with how a post is taken down, and a way to disconnect", () => {
    const ig = draw(held("instagram"));
    expect(ig).toContain("only in the Instagram app");
    expect(ig).toContain(C.instagram.disconnect);
    expect(ig).not.toContain("<form");
    expect(draw(held("facebook"))).toContain("ScaleX asks Facebook to do it");
    const tt = draw(held("tiktok"), back({ kind: "connected", platform: "tiktok" }));
    expect(tt).toContain("TikTok is connected as @fernhill.");
    expect(tt).toContain(C.firstRead.now.tiktok_service);
    expect(tt).toContain("only in the TikTok app");
    expect(tt).toContain(C.instagram.disconnect);
  });
});

describe("when it isn't connected", () => {
  it("every reason the server has, has words, with the platform or without it", () => {
    const said = (key: string): unknown =>
      key.split(".").reduce<unknown>((n, k) => (n as Record<string, unknown>)[k], P);
    for (const reason of POSTING_SERVICE_REASONS) {
      for (const p of [...PLATFORMS, null]) {
        const text = said(postingReasonKey(reason, p));
        expect(typeof text, `${reason} ${p}`).toBe("string");
        // Nothing to name: the words may not ask for a name.
        if (p === null) expect(text, reason).not.toContain("{");
      }
      for (const p of PLATFORMS) expect(postingReasonKey(reason, p)).not.toBe("reason.generic");
    }
    expect(postingReasonKey("made up", "instagram")).toBe("reason.generic");
    // The account that was connected is named when there is one to name.
    expect(postingReasonKey("other_account", "instagram", "@fernhill")).toBe(
      "reason.other_account.named",
    );
    expect(postingReasonKey("other_account", null, "@fernhill")).toBe("reason.generic");
  });

  it("another account than before: it says which one to sign in as", () => {
    const again = held("instagram", { state: "sign_in_again", next: "sign_in" });
    const html = draw(again, back({ reason: "other_account" }));
    expect(html).toContain("That is a different Instagram account. Sign in as @fernhill.");
    const none = draw(card("instagram"), back({ reason: "other_account" }));
    expect(none).toContain("Sign in with the one you used before.");
  });

  it("ScaleX's own side: it says so, and gives nothing to press for it", () => {
    const html = draw(card("instagram"), back({ reason: "team" }));
    expect(html).toContain(P.reason.team);
    const out = draw(held("instagram", { state: "not_working", route: null }));
    expect(out).toContain("Posting to Instagram isn't working right now.");
    expect(out).not.toContain("<form");
    expect(out).toContain(C.instagram.disconnect);
  });

  it("the step that puts it right is one the guide has", () => {
    for (const reason of POSTING_SERVICE_REASONS) {
      for (const p of PLATFORMS) {
        const point = postingReasonPoint(reason, p);
        if (point !== null) expect(stepAt(SERVICE_ID[p], point), `${reason} ${p}`).not.toBeNull();
      }
    }
  });

  it("a personal Instagram account is led to where it becomes a professional one", () => {
    const html = draw(card("instagram"), back({ reason: "not_finished" }));
    expect(html).toContain(P.reason.not_finished.instagram);
    expect(html).toContain("Show me step 1");
    expect(GUIDE_DATA.instagram_service.steps[0]?.id).toBe("account");
    // The form is there again, so the next try is one press.
    expect(html).toContain("<form");
  });

  it("no Page: where to make one, with the form there for the next try", () => {
    const html = draw(card("facebook"), back({ platform: "facebook", reason: "no_pages" }));
    expect(html).toContain('href="https://www.facebook.com/pages/create"');
    expect(html).toContain(P.makePage);
    expect(html).toContain("<form");
    const other = draw(card("facebook"), back({ platform: "facebook", reason: "later" }));
    expect(other).not.toContain(P.makePage);
  });

  it("no Page says what to tick, with the box below it", () => {
    const html = draw(card("facebook"), back({ platform: "facebook", reason: "no_pages" }));
    expect(html.indexOf(P.reason.no_pages)).toBeGreaterThan(-1);
    expect(html.indexOf(P.reason.no_pages)).toBeLessThan(html.indexOf(P.portfolio));
  });

  it("a connection that needs a new sign-in says so, keeps its account and has its button", () => {
    const html = draw(
      held("instagram", {
        state: "sign_in_again",
        route: null,
        trouble:
          "Instagram asks for a new sign-in, and nothing is posted there until then. Sign in again on Connected platforms.",
      }),
    );
    expect(html).toContain("Instagram asks for a new sign-in");
    expect(html).toContain(C.write.reconnect);
    expect(html).toContain("@fernhill");
  });

  it("the address is read once by its own codes, never by its text", () => {
    expect(readPostingReturn("?posting=connected&platform=facebook")).toEqual({
      kind: "connected",
      platform: "facebook",
      reason: null,
    });
    expect(readPostingReturn("?posting=cancelled&platform=tiktok")?.platform).toBe("tiktok");
    expect(readPostingReturn("?posting=error&platform=toString&reason=later")).toMatchObject({
      platform: null,
      reason: "later",
    });
    // Whether what there was works on is one of two words, or nobody said.
    const kept = (said: string) =>
      readPostingReturn(`?posting=error&platform=instagram&reason=permissions${said}`)?.kept;
    expect(kept("&kept=yes")).toBe(true);
    expect(kept("&kept=no")).toBe(false);
    expect(kept("&kept=maybe")).toBeUndefined();
    expect(kept("")).toBeUndefined();
    expect(readPostingReturn("?posting=hello")).toBeNull();
    expect(readPostingReturn("?instagram=connected")).toBeNull();
  });
});

describe("the guide through it", () => {
  it("sends nobody to an invitation, and says the name the page shows", () => {
    const steps = JSON.stringify([GUIDE_DATA.instagram_service, GUIDE_DATA.facebook_service]);
    expect(steps).not.toContain("guides.ig.permissions.invite");
    expect(steps).not.toContain("guides.fb.go_on.off");
    expect(C.guides.posting.fb.go_on.expect).toContain("Social Media Connector");
  });
});

describe("once it is disconnected", () => {
  it("each platform has its own words, whichever way it ended", () => {
    for (const how of ["disconnected", "disconnecting"] as const) {
      expect(new Set(PLATFORMS.map((p) => P[how][p])).size, how).toBe(2);
      // TikTok lists the service by its own name too, as Instagram does.
      for (const p of PLATFORMS) expect(P[how][p], `${how} ${p}`).not.toBe("");
    }
  });

  it("beside the business's own sign-in it never says posting ends", () => {
    for (const how of ["leftoverDisconnected", "leftoverDisconnecting"] as const) {
      for (const p of PLATFORMS) {
        expect(P[how][p], `${how} ${p}`).toContain("Posts still go out through your own sign-in.");
        expect(P[how][p], `${how} ${p}`).not.toContain("no longer posts");
      }
    }
    expect(P.disconnected.instagram).toContain("no longer posts");
    expect(P.leftoverAsk).toContain("Posts still go out through your own sign-in.");
  });
});

describe("the business's own sign-in beside it", () => {
  const way = (aside: boolean, open: boolean) =>
    wrap(
      createElement(OwnWay, {
        platform: "facebook",
        aside,
        open,
        onToggle: () => undefined,
        children: "OWN",
      }),
    );

  it("is one press away while the service's stands, and simply there once it is in use", () => {
    expect(way(true, false)).toContain(P.otherWay);
    expect(way(true, false)).toContain('aria-expanded="false"');
    expect(way(true, false)).toContain('hidden=""');
    expect(way(true, true)).not.toContain("hidden");
    expect(way(false, false)).not.toContain("<button");
    expect(way(false, false)).not.toContain("hidden");
  });

  const offer = (platform: PostingPlatform): NonNullable<PostingCard["instead"]> => ({
    areas: ["comments", "messaging"],
    consent: card(platform).consent,
    now: platform === "instagram" ? "posts" : "results",
    first: null,
  });
  const instead = (
    platform: PostingPlatform,
    over: Partial<PostingCard> = {},
    came: PostingReturn | null = null,
  ) =>
    wrap(
      createElement(PostingInstead, {
        card: card(platform, { route: "own", instead: offer(platform), ...over }),
        came,
        onFirst: () => undefined,
      }),
    );

  it("the business's own sign-in: what it does, what the new one adds, and one button", () => {
    const html = instead("instagram");
    expect(html).toContain("The sign-in you have now only posts.");
    expect(html).toContain("The new one also reads your results, comments and messages.");
    expect(html).toContain(P.instead.ends);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain('action="/api/connections/posting-service/start"');
    expect(html).toContain('name="instead"');
    expect(html).not.toContain('name="more"');
    // What it asks for is there to read before the word is typed, and the button waits for the word.
    expect(html).toContain(C.consent.full);
    expect(html).toMatch(/<button[^>]*disabled=""/);
    // One that reads results already isn't said to only post.
    expect(instead("facebook")).toContain("posts and reads your results");
    expect(instead("facebook")).toContain(P.instead.older);
    expect(html).not.toContain(P.instead.older);
  });

  it("nothing of it where the service is closed, gives nothing more, or already posts", () => {
    expect(instead("instagram", { instead: null })).toBe("");
    expect(instead("instagram", { route: "service" })).toBe("");
  });

  it("the Page waits for its Instagram: where to go first, and no form", () => {
    const html = instead("facebook", { instead: { ...offer("facebook"), first: "instagram" } });
    expect(html).toContain("Instagram uses this sign-in too.");
    expect(html).toContain(">Open Instagram</button>");
    expect(html).not.toContain("<form");
  });

  it("one that didn't succeed says why, and that the old one still works", () => {
    const failed = instead("instagram", {}, back({ reason: "other_account", kept: true }));
    expect(failed).toContain(P.stillWorks);
    expect(instead("instagram", {}, back({ reason: "posting_now", kept: true }))).toContain(
      "A post is going out right now",
    );
    expect(instead("instagram", {}, back({ kind: "cancelled" }))).toContain("Nothing changed.");
  });

  it("a sign-in the service still holds can be ended there", () => {
    const left = (of: PostingCard) => wrap(createElement(PostingLeftover, { card: of, onChanged }));
    const html = left(held("facebook", { route: "own" }));
    expect(html).toContain("Zernio still has a sign-in for Facebook.");
    expect(html).toContain(C.instagram.disconnect);
    expect(left(card("facebook", { route: "own" }))).toBe("");
    // What ends with it is said before the button, and only when there is some.
    expect(html).not.toContain("approved post");
    const some = left(
      held("facebook", { route: "own", leftover: { waiting: 1, can_come_down: 2, reads: null } }),
    );
    expect(some).toContain("1 approved post still waits for this sign-in.");
    expect(some).toContain("2 posts on your Page were sent through Zernio.");
    expect(some).not.toContain("still reads");
  });

  it("what is still read through it is named, and only that", () => {
    const reads = (what: "comments" | "messages" | "both" | null) =>
      wrap(
        createElement(PostingLeftover, {
          card: held("instagram", {
            route: "own",
            leftover: { waiting: 0, can_come_down: 0, reads: what },
          }),
          onChanged,
        }),
      );
    expect(reads("both")).toContain(
      "ScaleX still reads comments and messages on Instagram through it. That ends when you disconnect it.",
    );
    expect(reads("comments")).toContain("still reads comments on Instagram");
    expect(reads("messages")).toContain("still reads messages on Instagram");
    expect(reads(null)).not.toContain("still reads");
  });
});

describe("more access while it works (TASKS-TEDI 191)", () => {
  it("is offered where something is left, and asks for that alone", () => {
    // At rest the button; the form itself once it is open, as after a sign-in that was stopped.
    expect(draw(less())).toContain(C.status.more);
    expect(draw(less())).not.toContain('name="more"');
    const html = draw(less(), back({ kind: "cancelled" }));
    expect(html).toContain('name="more"');
    expect(html).toContain("ScaleX reads the messages people send you.");
    expect(html).not.toContain("ScaleX reads the comments under your posts.");
    expect(html).toContain("Not given. ScaleX can't see messages.");
  });

  it("is not where everything was given, or the service isn't working", () => {
    expect(draw(whole())).not.toContain(C.status.more);
    const stopped = back({ kind: "cancelled" });
    expect(draw(whole(), stopped)).not.toContain('name="more"');
    expect(draw(less({ state: "not_working" }), stopped)).not.toContain('name="more"');
  });

  it("the account can be read at once, and not when its sign-in stopped", () => {
    expect(draw(whole())).toContain(C.settings.syncNow);
    expect(draw(whole({ state: "sign_in_again", next: "sign_in" }))).not.toContain(
      C.settings.syncNow,
    );
  });

  it("when it isn't finished, it says what there was still works", () => {
    const stopped = back({ kind: "cancelled", reason: null });
    expect(draw(less(), stopped)).toContain("Nothing changed.");
    expect(draw(card("instagram"), stopped)).toContain("Nothing was connected.");
    const failed = (kept?: boolean) =>
      back({ reason: "permissions", ...(kept === undefined ? {} : { kept }) });
    expect(draw(less(), failed(true))).toContain(P.stillWorks);
    expect(draw(less(), failed(true))).not.toContain(P.mayHaveStopped);
    expect(draw(card("instagram"), failed(true))).not.toContain(P.stillWorks);
  });

  it("signed in again with less: it says posting may not work, never that all still does", () => {
    const html = draw(less(), back({ reason: "permissions", kept: false }));
    expect(html).toContain(P.mayHaveStopped);
    expect(html).not.toContain(P.stillWorks);
    // Nobody knows: neither is said.
    const unknown = draw(less(), back({ reason: "later" }));
    expect(unknown).not.toContain(P.stillWorks);
    expect(unknown).not.toContain(P.mayHaveStopped);
  });
});
