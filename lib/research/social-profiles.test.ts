// Item 69 of TASKS-TEDI — the plain rules of the social check. Each rule with
// a case that finds and one that doesn't.

import { describe, expect, it } from "vitest";
import type { SiteSeen, SocialPlatform, SocialProfile } from "./social-profiles";
import {
  pictureDistance,
  profileUrl,
  profilesInAnswer,
  socialFindings,
  socialLink,
  socialLinksOnPage,
} from "./social-profiles";

const AT = "2026-12-26T10:00:00.000Z";
const NOW = new Date(AT);

const profile = (
  platform: SocialPlatform,
  handle: string,
  seen: SocialProfile["seen"] = {},
  over: Partial<SocialProfile> = {},
): SocialProfile => ({
  platform,
  handle,
  url: profileUrl(platform, handle),
  from: ["answer"],
  how: "connection",
  at: AT,
  seen,
  ...over,
});
const site = (html: string): SiteSeen => ({
  url: "https://bodza.example/",
  outcome: "read",
  at: AT,
  links: socialLinksOnPage(html),
});
const find = (over: Partial<Parameters<typeof socialFindings>[0]>) =>
  socialFindings({
    profiles: [],
    site: null,
    siteHost: "bodza.example",
    nameFits: null,
    opened: {},
    judged: [],
    now: NOW,
    ...over,
  });
const codes = (over: Partial<Parameters<typeof socialFindings>[0]>) =>
  find(over).map((f) => f.code);

describe("which addresses are a profile", () => {
  it("reads each platform's own form of address", () => {
    const handle = (u: string) => {
      const l = socialLink(u);
      return l?.kind === "profile" ? `${l.platform}:${l.handle}` : l && l.kind;
    };
    expect(handle("https://www.instagram.com/bodza.hu/")).toBe("instagram:bodza.hu");
    expect(handle("facebook.com/profile.php?id=61550001")).toBe("facebook:61550001");
    expect(handle("https://www.tiktok.com/@bodza/video/123")).toBe("tiktok:bodza");
    expect(handle("https://www.youtube.com/@bodza")).toBe("youtube:bodza");
    expect(handle("https://hu.linkedin.com/company/bodza-kft")).toBe("linkedin:bodza-kft");
    expect(handle("https://twitter.com/bodza")).toBe("x:bodza");
    expect(handle("https://hu.pinterest.com/bodza/")).toBe("pinterest:bodza");
  });

  it("takes no post, share button, look-alike host or script for a profile", () => {
    for (const u of [
      "https://www.instagram.com/p/abc123/",
      "https://www.facebook.com/sharer/sharer.php?u=x",
      "https://twitter.com/intent/tweet?text=x",
      "https://www.youtube.com/watch?v=abc",
      "https://instagram.com.evil.example/bodza",
      "https://notfacebook.com/bodza",
      "javascript:alert(1)//instagram.com/bodza",
    ]) {
      expect(socialLink(u), u).toBeNull();
    }
    expect(socialLink("https://www.instagram.com/")?.kind).toBe("front_page");
    expect(socialLink("https://instagram.com/shopify")?.kind).toBe("theme");
  });

  it("reads an answer's addresses and @names, and never guesses one", () => {
    expect(
      profilesInAnswer(
        "Instagram: @bodza.hu, TikTok @bodza és https://facebook.com/bodzakert.",
      ).map((p) => `${p.platform}:${p.handle}`),
    ).toEqual(["instagram:bodza.hu", "tiktok:bodza", "facebook:bodzakert"]);
    expect(profilesInAnswer("Instagram and Facebook, I post weekly")).toEqual([]);
    expect(profilesInAnswer("write to hello@bodza.example")).toEqual([]);
  });
});

describe("what the website's links say", () => {
  it("finds a front-page link, the theme's own link, another account and a missing link", () => {
    const page = site(
      '<a href="https://facebook.com/">f</a><a href="//instagram.com/shopify">i</a>' +
        '<a href="https://www.tiktok.com/@somebody">t</a>',
    );
    const got = find({
      site: page,
      profiles: [profile("tiktok", "bodza"), profile("pinterest", "bodza")],
    });
    expect(got.map((f) => `${f.code}:${f.platforms.join()}`)).toEqual([
      "site_front_page:facebook",
      "site_theme_link:instagram",
      "site_other_profile:tiktok",
      "site_not_linked:pinterest",
    ]);
    // What was seen, where and when travels with each.
    expect(got[2]).toMatchObject({
      seen: "https://www.tiktok.com/@somebody",
      where: "https://bodza.example/",
      seen_at: AT,
    });
  });

  it("says nothing when the site links to the named profile, or could not be read", () => {
    const linked = site('<a href="https://www.instagram.com/bodza">i</a>');
    const p = profile("instagram", "bodza", {}, { from: ["answer", "website"] });
    expect(codes({ site: linked, profiles: [p] })).toEqual([]);
    expect(
      codes({
        site: { ...site(""), outcome: "failed" },
        profiles: [profile("instagram", "bodza")],
      }),
    ).toEqual([]);
  });
});

describe("one name everywhere", () => {
  it("finds different addresses and different names, not different punctuation", () => {
    expect(
      codes({
        profiles: [
          profile("instagram", "bodza.hu", { name: "Bodza Kert" }),
          profile("tiktok", "virag99", { name: "Virág" }),
        ],
      }),
    ).toEqual(["handles_differ", "names_differ"]);
    expect(
      codes({
        profiles: [
          profile("instagram", "bodza.hu", { name: "Bodza Kert" }),
          profile("tiktok", "bodza_hu", { name: "BODZA KERT" }),
          // A page's number is nobody's chosen name.
          profile("facebook", "61550001", { name: "Bodza kert" }),
        ],
      }),
    ).toEqual([]);
  });

  it("compares the name shown with the business's own, when it gave one", () => {
    const profiles = [profile("tiktok", "bodza", { name: "user8812" })];
    expect(codes({ profiles, nameFits: (n) => n === "Bodza" })).toEqual(["name_not_business"]);
    expect(codes({ profiles, nameFits: null })).toEqual([]);
  });

  it("compares two pictures by their prints", () => {
    expect(pictureDistance("ffffffffffffffff", "0000000000000000")).toBe(64);
    const two = (a: string, b: string) => [
      profile("instagram", "bodza", { picture: a }),
      profile("facebook", "bodza", { picture: b }),
    ];
    expect(codes({ profiles: two("ffff0000ffff0000", "0000ffff0000ffff") })).toEqual([
      "pictures_differ",
    ]);
    expect(codes({ profiles: two("ffff0000ffff0000", "ffff0000ffff0001") })).toEqual([]);
  });
});

describe("the bio, its link, the pictures and the last post", () => {
  it("finds what is empty, broken or left behind", () => {
    const profiles = [
      profile("facebook", "bodza", {
        bio: null,
        link: "https://old.example/",
        has_cover: false,
        has_picture: false,
        last_post_at: "2026-10-01T09:00:00.000Z",
      }),
      profile("instagram", "bodza", { bio: "Virágok", link: null, last_post_at: null }),
    ];
    expect(codes({ profiles, opened: { "https://old.example/": false } })).toEqual([
      "bio_empty",
      "link_missing",
      "link_broken",
      "no_picture",
      "no_cover",
      "never_posted",
      "quiet",
    ]);
  });

  it("says nothing about a complete profile, a subdomain or a link page", () => {
    const whole = (link: string) =>
      profile("instagram", "bodza", {
        bio: "Vágott virág Szegeden",
        link,
        has_picture: true,
        has_cover: true,
        last_post_at: "2026-12-20T09:00:00.000Z",
      });
    for (const link of [
      "https://bodza.example/",
      "https://shop.bodza.example/uj",
      "https://linktr.ee/bodza",
    ]) {
      expect(codes({ profiles: [whole(link)] }), link).toEqual([]);
    }
    expect(codes({ profiles: [whole("https://elsewhere.example/")] })).toEqual(["link_elsewhere"]);
  });

  it("gives no finding for anything that was not seen", () => {
    expect(codes({ profiles: [profile("instagram", "bodza", {}, { how: "closed" })] })).toEqual([]);
  });

  it("uses a judgement only on the text it was made on", () => {
    const profiles = [profile("instagram", "bodza", { bio: "Álmodj nagyot" })];
    const j = { platform: "instagram" as const, says_what: false, mistakes: ["nagyot"] };
    expect(codes({ profiles, judged: [{ ...j, bio: "Álmodj nagyot" }] })).toEqual([
      "bio_no_offer",
      "bio_mistake",
    ]);
    expect(codes({ profiles, judged: [{ ...j, bio: "Régi szöveg" }] })).toEqual([]);
  });
});
