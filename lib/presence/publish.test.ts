// The page that goes live (TASKS-PRESENCE.md P-4a), pure: its address, what
// a proposal must carry, why a page is refused, and the due runner's route.

import { describe, expect, it } from "vitest";
import { draftSite } from "./site";
import {
  LABEL_MARK,
  pageFor,
  pageRefusal,
  pageSha,
  presencePlanFor,
  siteSlug,
  storedPage,
} from "./publish";

const PROFILE = "3fa9c1d2-0000-4000-8000-000000000000";

const draft = draftSite({
  name: "Anna's Bäckerei & Café",
  description: "Sourdough every morning.",
  business_type: null,
  opening_hours: null,
  address: null,
  offers: [],
});

describe("the address", () => {
  it("is the name in small Latin letters and hyphens, then six characters of the business's id", () => {
    expect(siteSlug("Anna's Bäckerei & Café", PROFILE)).toBe("anna-s-backerei-cafe-3fa9c1");
    expect(siteSlug("Ørsted Søn", PROFILE)).toBe("orsted-son-3fa9c1");
  });
  it("is still an address for a name with no Latin letters", () => {
    expect(siteSlug("北京烤鸭", PROFILE)).toBe("site-3fa9c1");
  });
  it("is never longer than an address may be", () => {
    expect(siteSlug("a".repeat(200), PROFILE).length).toBeLessThanOrEqual(47);
  });
});

describe("the page a proposal carries", () => {
  const page = pageFor(draft, PROFILE, "en");

  it("is the rendered page with its fingerprint and its AI label", () => {
    expect(page.sha256).toBe(pageSha(page.html));
    expect(page.html).toContain(LABEL_MARK);
    expect(pageRefusal(page)).toBeNull();
    expect(storedPage({ detail: { site: page } })).toEqual(page);
  });

  it("is refused when it no longer matches what was approved", () => {
    const changed = { ...page, html: page.html.replace("Sourdough", "Free bread") };
    expect(pageRefusal(changed)).toMatch(/no longer matches the one you approved/);
  });

  it("is refused without its AI label (rule 17)", () => {
    const html = page.html.replace(LABEL_MARK, '<footer class="wrap"><p>');
    expect(pageRefusal({ ...page, html, sha256: pageSha(html) })).toMatch(/lost its AI label/);
  });

  it("is not read from a detail that lacks it or holds a bad address", () => {
    expect(storedPage({ detail: {} })).toBeNull();
    expect(storedPage({ detail: { site: { ...page, slug: "../../etc" } } })).toBeNull();
  });
});

describe("the due runner's route", () => {
  const page = pageFor(draft, PROFILE, "en");
  const row = (over: Record<string, unknown>) => ({
    id: "p1",
    module: "presence",
    originating_finding: "presence:website",
    action: { kind: "channel_expansion", summary: "x", detail: { site: page } },
    ...over,
  });

  it("takes an approved website proposal to presence_site.publish_site with its own id", () => {
    expect(presencePlanFor(row({}))).toEqual({
      provider: "presence_site",
      op: "publish_site",
      params: { proposal_id: "p1" },
    });
  });

  it("takes nothing else", () => {
    expect(presencePlanFor(row({ originating_finding: "presence:meta" }))).toBeNull();
    expect(presencePlanFor(row({ module: "site" }))).toBeNull();
    expect(presencePlanFor(row({ action: { kind: "x", summary: "x", detail: {} } }))).toBeNull();
  });
});
