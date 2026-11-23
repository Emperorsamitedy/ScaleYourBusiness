// Presence: its rules, held by reading the source (TASKS-PRESENCE.md, rules
// 1 to 4; specs/presence-v1.md).
//
//   1. The owner creates every account; ScaleX prepares. Nothing in presence
//      asks a platform for anything: no request to Meta, TikTok or Google.
//   2. No platform password, ever. The screen has no field to type into.
//   3. Nothing goes public from here. Presence imports neither the execution
//      engine nor a provider, so it cannot publish, post or create; it
//      records proposals only through createProposal (rules 7 and 12).
//   4. Free on every plan: nothing in it reads what the owner pays.
//
// Each check has a planted failing case, so the scanner can't pass by being blind.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const SOURCES = [
  ...readdirSync(join(ROOT, "lib/presence"))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => `lib/presence/${f}`),
  "app/api/presence/route.ts",
  "components/site/PresenceSection.tsx",
];

const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

export interface Breach {
  rule: "asks_a_platform" | "takes_typing" | "can_execute" | "writes_directly" | "reads_the_plan";
  match: string;
}

const PLATFORM_CALL =
  /graph\.facebook\.com|graph\.instagram\.com|open\.tiktokapis\.com|business-api\.tiktok\.com|mybusiness[a-z]*\.googleapis\.com|googleapis\.com|META_GRAPH_ORIGIN|metaExecution|\/me\/accounts|locations\.create|pages\/create/;
const TYPING =
  /<input\b|<textarea\b|type=["']password["']|contentEditable|[{,]\s*["']?password["']?\s*:/i;
const EXECUTES =
  /lib\/execution\/(engine|providers)|\.\.\/execution\/(engine|providers)|executeProposal|runExecution|SESSION_D_REAL_WRITES/;
const DIRECT_WRITE = /\.insert\(|\.update\(|\.delete\(/;
const PLAN = /lib\/billing|\/billing\/|planOf\(|subscription|paymentsConfigured|entitle/i;

export function breaches(source: string): Breach[] {
  const text = code(source);
  const out: Breach[] = [];
  const hit = (rule: Breach["rule"], re: RegExp) => {
    const m = re.exec(text);
    if (m) out.push({ rule, match: m[0] });
  };
  hit("asks_a_platform", PLATFORM_CALL);
  hit("takes_typing", TYPING);
  hit("can_execute", EXECUTES);
  hit("writes_directly", DIRECT_WRITE);
  hit("reads_the_plan", PLAN);
  return out;
}

describe("presence keeps its rules", () => {
  it("finds its files", () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        "lib/presence/detect.ts",
        "lib/presence/site.ts",
        "lib/presence/load.ts",
        "lib/presence/propose.ts",
        "app/api/presence/route.ts",
        "components/site/PresenceSection.tsx",
      ]),
    );
  });

  for (const file of SOURCES) {
    it(`${file} asks no platform, takes no typing, cannot execute, writes nothing directly`, () => {
      expect(breaches(read(file)), file).toEqual([]);
    });
  }

  it("records a proposal only through the one path that logs it", () => {
    const propose = code(read("lib/presence/propose.ts"));
    expect(propose).toMatch(/createProposal\(/);
    expect(propose).toMatch(/checkHardLimits\(/);
  });

  it("the screen asks only its own route", () => {
    const screen = code(read("components/site/PresenceSection.tsx"));
    const calls = [...screen.matchAll(/fetch\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
    expect(new Set(calls)).toEqual(new Set(["/api/presence"]));
  });

  it("shows the page only in a frame with every permission off", () => {
    const screen = code(read("components/site/PresenceSection.tsx"));
    expect(screen).toMatch(/<iframe[^>]*sandbox=""/);
  });

  it("catches each breach it is meant to (planted cases)", () => {
    expect(breaches(`await fetch("https://graph.facebook.com/v21.0/me/accounts")`)[0]?.rule).toBe(
      "asks_a_platform",
    );
    expect(
      breaches(`post("https://${"mybusiness"}businessinformation.googleapis.com/v1/x")`)[0]?.rule,
    ).toBe("asks_a_platform");
    expect(breaches(`<input type="password" />`)[0]?.rule).toBe("takes_typing");
    expect(breaches(`const body = { password: secret }`)[0]?.rule).toBe("takes_typing");
    expect(breaches(`import { executeProposal } from "../execution/engine";`)[0]?.rule).toBe(
      "can_execute",
    );
    expect(breaches(`await db.insert(proposals).values(x)`)[0]?.rule).toBe("writes_directly");
    expect(breaches(`const plan = planOf(account)`)[0]?.rule).toBe("reads_the_plan");
    expect(breaches(`// graph.facebook.com is never called`)).toEqual([]);
  });
});
