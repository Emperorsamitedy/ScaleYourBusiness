// Guided page set-up: its three rules, held by reading the source
// (specs/page-setup-v1.md).
//
//   1. The owner creates; ScaleX prepares. Nothing in the guide's code asks a
//      platform for anything: no request leaves for Facebook or Instagram,
//      and the route only reads.
//   2. No platform password, ever. The guide has no field to type into at
//      all, let alone one for a password.
//   3. Free on every plan. Nothing in the guide reads what the owner pays.
//
// Each check has a planted failing case, so the scanner can't pass by being
// blind.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** Every file the guide is made of. */
const SOURCES = [
  ...readdirSync(join(ROOT, "lib/pages"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => `lib/pages/${f}`),
  "app/api/page-setup/route.ts",
  "components/connections/PageSetupSection.tsx",
];

/** Comments say what the code must not do; only the code is held to it. */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

export interface Breach {
  rule: "asks_a_platform" | "takes_typing" | "reads_the_plan" | "writes";
  match: string;
}

// G-5 widens "a platform" to Google, X and TikTok: their APIs, and SYB's own
// Google Business write consent and TikTok providers, are never touched here.
const PLATFORM_CALL =
  /graph\.facebook\.com|graph\.instagram\.com|META_GRAPH_ORIGIN|metaExecution|createMetaExecution|\/me\/accounts|googleapis\.com|mybusiness|google-business|api\.x\.com|api\.twitter\.com|tiktokapis\.com|business-api\.tiktok\.com|providers\/tiktok|tiktok-posting/;
const TYPING = /<input\b|<textarea\b|type=["']password["']|contentEditable/;
const PLAN = /lib\/billing|\/billing\/|planOf\(|subscription|paymentsConfigured|entitle/i;
const WRITES = /\.insert\(|\.update\(|\.delete\(|method:\s*["'](POST|PUT|PATCH|DELETE)["']/;

/**
 * G-5: the guide's one request that changes anything, exactly as written:
 * asking for the first three posts, which makes a proposal in the owner's
 * queue (rule 12) and nothing else. One copy of it is allowed on the screen.
 */
const FIRST_POSTS_REQUEST =
  /fetch\("\/api\/content",\s*\{\s*method:\s*"POST",\s*headers:\s*\{[^}]*\},\s*body:\s*JSON\.stringify\(\{\s*action:\s*"first_posts"\s*\}\),?\s*\}\)/;

export function breaches(source: string, allow: RegExp | null = null): Breach[] {
  const text = allow === null ? code(source) : code(source).replace(allow, "");
  const out: Breach[] = [];
  const hit = (rule: Breach["rule"], re: RegExp) => {
    const m = re.exec(text);
    if (m) out.push({ rule, match: m[0] });
  };
  hit("asks_a_platform", PLATFORM_CALL);
  hit("takes_typing", TYPING);
  hit("reads_the_plan", PLAN);
  hit("writes", WRITES);
  return out;
}

describe("the guide's own files keep its three rules", () => {
  it("finds the guide's files", () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        "lib/pages/kit.ts",
        "lib/pages/kit-load.ts",
        "app/api/page-setup/route.ts",
        "components/connections/PageSetupSection.tsx",
      ]),
    );
  });

  it("finds the files G-5 added", () => {
    expect(SOURCES).toContain("lib/pages/places.ts");
  });

  for (const file of SOURCES) {
    const allow =
      file === "components/connections/PageSetupSection.tsx" ? FIRST_POSTS_REQUEST : null;
    it(`${file} asks no platform, takes no typing, reads no plan, writes nothing`, () => {
      expect(breaches(read(file), allow), file).toEqual([]);
    });
  }

  it("the first three posts are asked for once, and the content route only proposes them", () => {
    const screen = code(read("components/connections/PageSetupSection.tsx"));
    expect(screen.match(new RegExp(FIRST_POSTS_REQUEST.source, "g")) ?? []).toHaveLength(1);
    const route = code(read("app/api/content/route.ts"));
    expect(route).toMatch(
      /body\.action === "first_posts"\)\s*\{\s*const proposal = await proposeContentPlan\(profileId, \{ firstPosts: true \}\);/,
    );
  });

  it("the route can only be read: it exports GET and nothing that changes anything", () => {
    const route = code(read("app/api/page-setup/route.ts"));
    const verbs = [...route.matchAll(/export\s+(?:async\s+)?function\s+([A-Z]+)\b/g)].map(
      (m) => m[1],
    );
    expect(verbs).toEqual(["GET"]);
  });

  it("the only request the screen makes is for its own data", () => {
    const screen = code(read("components/connections/PageSetupSection.tsx"));
    const calls = [...screen.matchAll(/fetch\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
    expect([...calls].sort()).toEqual(["/api/content", "/api/page-setup"]);
  });

  it("the links out go to the platforms' own sites, in a new tab, with no way back in", () => {
    const screen = code(read("components/connections/PageSetupSection.tsx"));
    const outward = [...screen.matchAll(/<a\b[^>]*>/gs)].map((m) => m[0]);
    expect(outward.length).toBeGreaterThanOrEqual(2);
    for (const tag of outward) {
      expect(tag).toContain('target="_blank"');
      expect(tag).toContain('rel="noopener noreferrer"');
    }
  });
});

describe("the scanner sees what it is looking for", () => {
  it("catches a request to a platform", () => {
    expect(breaches('await fetch("https://graph.facebook.com/v26.0/me/accounts")')).toContainEqual(
      expect.objectContaining({ rule: "asks_a_platform" }),
    );
  });

  it("catches a field to type into, and a password field above all", () => {
    expect(breaches('<input type="password" name="fb" />')).toContainEqual(
      expect.objectContaining({ rule: "takes_typing" }),
    );
    expect(breaches("<textarea />")).toContainEqual(
      expect.objectContaining({ rule: "takes_typing" }),
    );
  });

  it("catches a look at what the owner pays", () => {
    expect(breaches('import { planOf } from "../../lib/billing/plan";')).toContainEqual(
      expect.objectContaining({ rule: "reads_the_plan" }),
    );
  });

  it("catches a write", () => {
    expect(breaches("await db.insert(pages).values({})")).toContainEqual(
      expect.objectContaining({ rule: "writes" }),
    );
    expect(breaches('fetch("/api/x", { method: "POST" })')).toContainEqual(
      expect.objectContaining({ rule: "writes" }),
    );
  });

  it("catches a call to Google, X or TikTok, and a reach into the Google write consent", () => {
    for (const planted of [
      // Not a Business Profile host by name: lib/google-business's own gate scans every file for those.
      'fetch("https://www.googleapis.com/business/v1/locations")',
      'import { postReply } from "../google-business/client";',
      'fetch("https://api.x.com/2/users")',
      'fetch("https://open.tiktokapis.com/v2/user/info/")',
    ]) {
      expect(breaches(planted), planted).toContainEqual(
        expect.objectContaining({ rule: "asks_a_platform" }),
      );
    }
  });

  const firstPosts = `const res = await fetch("/api/content", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "first_posts" }),
    });`;

  it("allows the one first-posts request and nothing beside it", () => {
    expect(breaches(firstPosts, FIRST_POSTS_REQUEST)).toEqual([]);
    expect(breaches(firstPosts)).toContainEqual(expect.objectContaining({ rule: "writes" }));
    // A second copy, or the same request asking for something else, is a write.
    expect(breaches(firstPosts + firstPosts, FIRST_POSTS_REQUEST)).toContainEqual(
      expect.objectContaining({ rule: "writes" }),
    );
    expect(
      breaches(firstPosts.replace("first_posts", "produce"), FIRST_POSTS_REQUEST),
    ).toContainEqual(expect.objectContaining({ rule: "writes" }));
  });

  it("does not take a comment about a rule for a breach of it", () => {
    expect(breaches('// never a <input type="password"> here\nconst a = 1;')).toEqual([]);
  });
});
