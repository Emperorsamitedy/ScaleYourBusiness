import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  gives,
  headline,
  canConnect,
  keyOnlyRefused,
  listParts,
  lastRead,
  platformGroup,
  socialRows,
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
  it("files Facebook, Instagram and TikTok under social media, whatever the permission", () => {
    for (const id of ["meta_ads", "meta_publish", "instagram", "tiktok", "tiktok_ads"])
      expect(platformGroup(id), id).toBe("social");
  });
  it("files everything else apart, a name that only looks alike included", () => {
    for (const id of ["stripe", "shopify_write", "google_ads", "metabase", "email_campaign"])
      expect(platformGroup(id), id).toBe("other");
  });
});

describe("the list's parts, in one order (TASKS-TEDI 116 to 119)", () => {
  const row = (
    id: string,
    is: Partial<{ held: boolean; broken: boolean; available: boolean }> = {},
  ) => ({
    id,
    held: false,
    broken: false,
    available: true,
    ...is,
  });
  const first = ["shopify", "stripe", "instagram", "ga4", "square"];
  const names = (p: { id: string }[]) => p.map((r) => r.id);

  it("puts what is broken first, the few worth connecting next, the rest after", () => {
    const parts = listParts(
      [
        row("square"),
        row("ga4", { held: true, broken: true }),
        row("instagram"),
        row("stripe"),
        row("shopify", { held: true }),
        row("fixture"),
        row("woocommerce"),
      ],
      first,
    );
    expect(names(parts.connected)).toEqual(["ga4", "shopify"]);
    expect(names(parts.start)).toEqual(["stripe", "instagram", "square"]);
    expect(names(parts.more)).toEqual(["fixture", "woocommerce"]);
  });

  it("Square is offered by its sign-in only: its own key would be refused", () => {
    expect(canConnect("square", true)).toBe(true);
    expect(canConnect("square", false)).toBe(false);
    expect(keyOnlyRefused("square")).toBe(true);
    for (const id of ["stripe", "shopify", "woocommerce", "ga4"]) {
      expect(canConnect(id, false), id).toBe(true);
      expect(keyOnlyRefused(id), id).toBe(false);
    }
  });

  it("never starts with what can't be connected yet: it stands last", () => {
    const parts = listParts([row("shopify", { available: false }), row("stripe")], first);
    expect(names(parts.start)).toEqual(["stripe"]);
    expect(names(parts.more)).toEqual(["shopify"]);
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
  const on = { held: true, broken: false };
  const off = { held: false, broken: false };
  const bad = { held: true, broken: true };
  it("counts the platforms that are connected and working, and those to put right", () => {
    expect(headline([on, on, bad, off], [])).toBe(
      "2 connected. 1 needs fixing. I can't change anything.",
    );
    expect(headline([on, off], [])).toBe("1 connected. I can't change anything.");
    expect(headline([bad, bad], [])).toBe("2 need fixing. I can't change anything.");
  });
  it("one with only its permission to change things isn't counted as connected", () => {
    const only = { ...on, reading: false };
    expect(headline([on, only], [])).toMatch(/^1 connected\./);
    expect(headline([{ ...on, reading: true }], [])).toMatch(/^1 connected\./);
    expect(headline([only], [])).toMatch(/^Nothing is connected yet\./);
  });
  it("says when nothing is connected", () => {
    expect(headline([off], [])).toBe("Nothing is connected yet. I can't change anything.");
    expect(headline([on], [])).not.toContain("Nothing is connected");
  });
  it("never hides a permission to change things, working or not", () => {
    expect(headline([on], [{ status: "failed", label: "Facebook" }])).toBe(
      "1 connected. Facebook: I may make changes, with your yes each time.",
    );
    expect(headline([on], [{ status: "disconnected", label: "Facebook" }])).toBe(
      "1 connected. I can't change anything.",
    );
  });
  it("I-45a: Google's reviews given for reading only say so, and given for replies they change things", () => {
    const google = {
      status: "connected" as const,
      label: "Google Business Profile",
      provider: "google_business_reviews",
    };
    const earlier = { ...google, earlier_consent: true };
    expect(headline([on], [earlier])).toBe("1 connected. Google Business Profile: I only read.");
    expect(headline([on], [google])).toBe(
      "1 connected. Google Business Profile: I may make changes, with your yes each time.",
    );
    expect(headline([on], [earlier, { status: "connected", label: "Facebook" }])).toBe(
      "1 connected. Facebook: I may make changes, with your yes each time. Google Business Profile: I only read.",
    );
    // Three and more are a list, not a row of "and"s.
    const three = ["Facebook", "Instagram", "Google Business Profile"];
    expect(
      headline(
        [on],
        three.map((label) => ({ status: "connected" as const, label })),
      ),
    ).toBe(
      "1 connected. Facebook, Instagram and Google Business Profile: I may make changes, with your yes each time.",
    );
    // Ads given under earlier wording may still pause and change budgets.
    expect(
      headline(
        [on],
        [{ status: "connected", label: "Meta Ads", provider: "meta_ads", earlier_consent: true }],
      ),
    ).toContain("Meta Ads: I may make changes");
  });
  it("doesn't claim nothing can be changed when that side is unknown", () => {
    expect(headline([on], null)).toBe("1 connected. I couldn't check what I'm allowed to change.");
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
