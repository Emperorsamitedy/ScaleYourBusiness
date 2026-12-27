import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CN_TABS,
  gives,
  headline,
  inGroup,
  lastRead,
  platformGroup,
  socialRows,
  tabCounts,
  tabFromSearch,
} from "./patch";

describe("gives", () => {
  it("takes each scope's subject from the registry's own words", () => {
    expect(
      gives([
        { why: "Your orders, which is where daily revenue, order count and units sold come from." },
        { why: "Your product list, so each product can be matched to what you sell." },
        { why: "Your payment history, meaning every charge." },
      ]),
    ).toBe("Your orders, your product list, your payment history");
  });
  it("leaves out a line said only where the permission is given (TASKS-TEDI 78)", () => {
    const older = { why: "Your older orders too: a full year back." };
    expect(gives([{ why: "Your orders." }, { ...older, only_in_guide: true }])).toBe("Your orders");
    expect(gives([{ why: "Your orders." }, older])).toContain("older orders");
  });
  it("drops repeats and empty lines", () => {
    expect(gives([{ why: "Your orders." }, { why: "your orders, again" }, { why: "" }])).toBe(
      "Your orders",
    );
  });
});

describe("the two groups of platforms (TASKS-TEDI 21)", () => {
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
  const all = [
    "stripe",
    "shopify",
    "woocommerce",
    "ga4",
    "meta_ads",
    "search_console",
    "square",
  ].map((id) => ({ id }));
  it("files Facebook, Instagram and TikTok under social media, whatever the permission", () => {
    for (const id of ["meta_ads", "meta_publish", "instagram", "tiktok", "tiktok_ads"])
      expect(platformGroup(id), id).toBe("social");
  });
  it("files everything else apart, a name that only looks alike included", () => {
    for (const id of ["stripe", "shopify_write", "google_ads", "metabase", "email_campaign"])
      expect(platformGroup(id), id).toBe("other");
  });
  it("lists payments, then shops, then analytics, and loses no platform", () => {
    expect(ids(inGroup(all, "social"))).toEqual(["meta_ads"]);
    expect(ids(inGroup(all, "other"))).toEqual([
      "stripe",
      "square",
      "shopify",
      "woocommerce",
      "ga4",
      "search_console",
    ]);
    // One with no place named still gets its row, at the end.
    expect(ids(inGroup([{ id: "fixture" }, { id: "ga4" }], "other"))).toEqual(["ga4", "fixture"]);
  });
});

describe("Facebook, Instagram and TikTok by name (TASKS-TEDI 92)", () => {
  const none = {
    meta: null,
    metaHasInstagram: false,
    instagram: { configured: true, status: null },
    tiktok: null,
  } as const;
  const row = (held: Parameters<typeof socialRows>[0], id: string) =>
    socialRows(held).find((r) => r.id === id);

  it("lists all three with nothing connected, each opening its own connection", () => {
    expect(socialRows(none).map((r) => [r.label, r.via, r.status])).toEqual([
      ["Instagram", "instagram", null],
      ["Facebook", "meta_publish", null],
      ["TikTok", "tiktok", null],
    ]);
  });
  it("says Instagram is connected when Meta's connection holds it, and only then", () => {
    expect(row({ ...none, meta: "connected", metaHasInstagram: true }, "instagram")).toMatchObject({
      via: "meta_publish",
      status: "connected",
      reads: true,
    });
    expect(row({ ...none, meta: "connected" }, "instagram")).toMatchObject({
      via: "instagram",
      status: null,
    });
    // A Page that was disconnected holds nothing.
    expect(
      row({ ...none, meta: "disconnected", metaHasInstagram: true }, "instagram"),
    ).toMatchObject({ via: "instagram", status: null });
  });
  it("prefers Instagram's own sign-in once it is held, and Meta's where there is none", () => {
    const own = { configured: true, status: "connected" } as const;
    expect(
      row({ ...none, meta: "connected", metaHasInstagram: true, instagram: own }, "instagram"),
    ).toMatchObject({ via: "instagram", status: "connected", reads: false });
    expect(
      row({ ...none, instagram: { configured: false, status: null } }, "instagram"),
    ).toMatchObject({ via: "meta_publish", status: null });
  });
  it("offers TikTok only where it is set up, or already connected", () => {
    const off = { configured: false, status: null } as const;
    expect(row(none, "tiktok")).toMatchObject({ available: true });
    expect(row({ ...none, tiktok: off }, "tiktok")).toMatchObject({ available: false });
    expect(
      row({ ...none, tiktok: { configured: false, status: "connected" } }, "tiktok"),
    ).toMatchObject({ available: true, status: "connected" });
  });
  it("opens a permission each section still draws: the ids the Connect buttons go to", () => {
    const source = (f: string) =>
      readFileSync(join(process.cwd(), "components/connections", f), "utf8");
    expect(source("InstagramLoginSection.tsx")).toContain('aria-controls="cn-grant-instagram"');
    expect(source("TikTokPostingSection.tsx")).toContain('aria-controls="cn-grant-tiktok"');
    expect(source("ExecutionSection.tsx")).toContain("aria-controls={`cn-grant-${p.id}`}");
  });
});

describe("headline", () => {
  it("counts only sources that are actually reading", () => {
    expect(
      headline([{ status: "connected" }, { status: "connected" }, { status: "failed" }], []),
    ).toBe("2 sources read. I can't change anything.");
    expect(headline([{ status: "connected" }], [])).toBe("1 source read. I can't change anything.");
  });
  it("says when nothing is reading, and when nothing is connected", () => {
    expect(headline([{ status: "failed" }], [])).toBe(
      "Nothing is reading right now. I can't change anything.",
    );
    expect(headline([], [])).toBe("Nothing is connected yet. I can't change anything.");
  });
  it("never hides a write connection", () => {
    expect(
      headline([{ status: "connected" }], [{ status: "failed", label: "Meta publishing" }]),
    ).toBe("1 source read. Meta publishing can write: only what you approve.");
    expect(
      headline([{ status: "connected" }], [{ status: "disconnected", label: "Meta publishing" }]),
    ).toBe("1 source read. I can't change anything.");
  });
  it("I-45a: a consent held only to read says so, and never hides a real write beside it", () => {
    const google = {
      status: "connected" as const,
      label: "Google Business Profile reviews",
      provider: "google_business_reviews",
    };
    expect(headline([], [google])).toBe(
      "Nothing is connected yet. Google Business Profile reviews holds a permission that could write; ScaleX only reads with it.",
    );
    expect(
      headline(
        [],
        [google, { status: "connected", label: "Meta publishing", provider: "meta_publish" }],
      ),
    ).toBe(
      "Nothing is connected yet. Meta publishing can write: only what you approve. Google Business Profile reviews holds a permission that could write; ScaleX only reads with it.",
    );
    expect(headline([], [{ ...google, status: "disconnected" }])).toBe(
      "Nothing is connected yet. I can't change anything.",
    );
  });
  it("doesn't claim nothing can write when the write side is unknown", () => {
    expect(headline([{ status: "connected" }], null)).toBe(
      "1 source read. Write access couldn't be read.",
    );
  });
});

describe("lastRead", () => {
  it("prints the time today, the day before, a dash for never", () => {
    const at = "2026-10-17T12:00:00Z";
    expect(lastRead(at, Date.parse(at))).toMatch(/^\d\d:\d\d$/);
    expect(lastRead("2026-10-09 12:00:00+00", Date.parse(at))).toBe("9 Oct");
    expect(lastRead(null, Date.parse(at))).toBe("-");
  });
});

// L6: the screen in three parts (what is read, the owner's own files, what may be changed).
describe("the part of the screen an address opens on", () => {
  it("is the first when the address says nothing", () => {
    expect(tabFromSearch("")).toBeNull();
    expect(tabFromSearch("?connected=shopify")).toBeNull(); // a source being read is the first part
  });

  it("is the one the address names, and only one of the three", () => {
    for (const tab of CN_TABS) expect(tabFromSearch(`?tab=${tab}`)).toBe(tab);
    expect(tabFromSearch("?tab=everything")).toBeNull();
    expect(tabFromSearch("?tab=")).toBeNull();
  });

  it("is the last when a sign-in for a permission to change comes back", () => {
    expect(tabFromSearch("?meta=pick&provider=meta_publish")).toBe("write");
    expect(tabFromSearch("?instagram=connected")).toBe("write");
    expect(tabFromSearch("?google=connected")).toBe("write");
    expect(tabFromSearch("?gads=error&reason=denied")).toBe("write");
    expect(tabFromSearch("?tiktok=cancelled")).toBe("write");
    expect(tabFromSearch("?tiktokads=connected")).toBe("write");
    // The page set-up guide lives there too.
    expect(tabFromSearch("?guide=page")).toBe("write");
    // The address's own word wins over a return it also carries.
    expect(tabFromSearch("?tab=read&meta=pick")).toBe("read");
    // A reason alone is nobody's return.
    expect(tabFromSearch("?reason=denied")).toBeNull();
  });
});

describe("the counts on the parts", () => {
  it("counts what is being read now, never what is stalled or gone", () => {
    expect(
      tabCounts(
        [
          { status: "connected" },
          { status: "connected" },
          { status: "failed" },
          { status: "paused" },
        ],
        [],
      ),
    ).toEqual({ read: 2, write: 0 });
  });

  it("counts a permission to change that is held, and not one held only to read", () => {
    const meta = {
      status: "connected" as const,
      label: "Meta publishing",
      provider: "meta_publish",
    };
    const reviews = {
      status: "connected" as const,
      label: "Google Business Profile reviews",
      provider: "google_business_reviews",
    };
    expect(tabCounts([], [meta, reviews])).toEqual({ read: 0, write: 1 });
    expect(tabCounts([], [{ ...meta, status: "failed" }])).toEqual({ read: 0, write: 1 }); // the token is still held
    expect(tabCounts([], [{ ...meta, status: "disconnected" }])).toEqual({ read: 0, write: 0 });
  });

  it("says nothing it does not know: an unread write side counts as none", () => {
    expect(tabCounts([{ status: "connected" }], null)).toEqual({ read: 1, write: 0 });
  });
});
