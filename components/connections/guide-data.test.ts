// TASKS-MARKETING G-4, G-5, G-6: every connection on the screen is walked from
// its first screen to its last, each step says what to see, what to press, how
// to know its page and where on it to look (TASKS-TEDI 141), and every word
// exists in every language.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import type { FixPoint } from "./fix";
import { POINTS } from "./fix";
import type { ConnectGuide, WalkStep } from "./guide";
import { SAY, guideFaults, sayGuide } from "./guide";
import { looksLikeKey } from "./guide/key-like";
import { GUIDE_DATA, guideFor } from "./guide-data";
import type { WalkId } from "./guide-data";
import { CONNECT_IDS } from "./openings";

type Tree = { [key: string]: string | Tree };
type Walk = ConnectGuide<string>;

const words = (l: string): Tree =>
  (JSON.parse(readFileSync(join(process.cwd(), "messages", `${l}.json`), "utf8")) as Tree)[
    "connections"
  ] as Tree;
const WORDS = new Map(LOCALES.map((l) => [l, words(l)]));

function flat(tree: Tree, under = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === "string") out.set(under + k, v);
    else for (const [inner, said] of flat(v, `${under}${k}.`)) out.set(inner, said);
  }
  return out;
}
const FLAT = new Map([...WORDS].map(([l, tree]) => [l, flat(tree)]));

/** Every catalogue key a walk asks for, found by saying it. */
function keysOf(guide: Walk): string[] {
  const keys: string[] = [];
  const ask = (k: string) => {
    keys.push(k);
    return k;
  };
  sayGuide(guide, { text: ask, rich: ask });
  return keys;
}

/**
 * The steps on a page of no website, whose address can't be said: ScaleX's own
 * boxes and lists, a window of files, the owner's own inbox and their bank. And
 * TikTok's sign-in for ads and the posting service's there, whose address
 * nobody has confirmed.
 */
const NO_ADDRESS = new Set(["word", "account", "file", "currency"]);
const UNSAID = new Set([
  "tiktok_ads/start",
  "tiktok_ads/sign_in",
  "tiktok_service/sign_in",
  "tiktok_service/permissions",
]);
const elsewhere = (id: string, step: string) =>
  id !== "instagram" && id !== "instagram_service"
    ? NO_ADDRESS.has(step) || id === "bank_statement" || UNSAID.has(`${id}/${step}`)
    : step === "word";

/** What a walk lacks, for the owner who follows it. */
function lacks(id: string, guide: Walk): string[] {
  const out: string[] = guideFaults(guide);
  if (guide.id !== id) out.push("another id");
  for (const s of guide.steps) {
    for (const part of ["name", "expect", "do"] as const) {
      if (s[part].trim() === "") out.push(`${s.id}: no ${part}`);
    }
    if ((s.place.address === undefined) !== elsewhere(id, s.id)) out.push(`${s.id}: address`);
  }
  const { platform, form, do: press } = guide.done;
  if (platform === "") out.push("done: no platform");
  // A key ends in ScaleX's box; a sign-in says there is nothing more to do.
  if (form === undefined && press === undefined) out.push("done: no result");
  return out;
}

const WALKS = Object.entries(GUIDE_DATA) as [WalkId, Walk][];

describe("every connection's walk", () => {
  it("is there for each one the screen shows, and for Facebook and the bank's file", () => {
    for (const id of CONNECT_IDS) expect(guideFor(id), id).not.toBeNull();
    expect(WALKS.map(([id]) => id).filter((id) => !(id in POINTS))).toEqual([
      "facebook.meta_publish",
      "facebook.meta_ads",
      "bank_statement",
    ]);
    expect(guideFor("stripe", {})).toBeNull();
  });

  it("says at each step what to see and what to press, where to look, and ends in a result", () => {
    for (const [id, guide] of WALKS) expect(lacks(id, guide), id).toEqual([]);
  });

  it("a walk that lacks something is caught", () => {
    const [first, ...rest] = GUIDE_DATA.stripe.steps;
    if (first === undefined) throw new Error("no steps");
    const bad = (s: Partial<WalkStep<string>>): string[] =>
      lacks("stripe", { ...GUIDE_DATA.stripe, steps: [{ ...first, ...s }, ...rest] });
    expect(bad({ do: "" })).toEqual(["start: no do"]);
    expect(bad({ place: { where: "a" } })).toEqual(["start: address"]);
    expect(bad({ place: { ...first.place, where: "" } })).toEqual(["start: no_place"]);
    const done = { platform: "Stripe" };
    expect(lacks("stripe", { ...GUIDE_DATA.stripe, done })).toEqual(["done: no result"]);
    expect(lacks("shopify", GUIDE_DATA.stripe)).toEqual(["another id"]);
  });

  it("has a step for each place a refused key goes back to", () => {
    const missing = (id: keyof typeof POINTS, guide: Walk) =>
      (Object.keys(POINTS[id]) as FixPoint[]).filter((p) => !guide.steps.some((s) => s.id === p));
    for (const id of CONNECT_IDS) expect(missing(id, GUIDE_DATA[id]), id).toEqual([]);
    expect(missing("shopify", GUIDE_DATA.stripe)).toEqual(["customer_data", "install", "address"]);
  });

  it("opens the platform's page only where a step starts there, with an address and never a key", () => {
    const opens = WALKS.flatMap(([id, g]) =>
      g.steps.flatMap((s) => (s.open ? [{ at: `${id}/${s.id}`, ...s.open }] : [])),
    );
    const wrong = (address: string) =>
      !/^[a-z0-9.-]+\.[a-z]+(\/[a-z0-9/-]*)?$/.test(address) || looksLikeKey(address);
    for (const o of opens) expect(wrong(o.address), o.at).toBe(false);
    for (const bad of ["https://example.com", "example.com?key=1", "nowhere"]) {
      expect(wrong(bad), bad).toBe(true);
    }
    // The first step of every connection made on the platform's own pages has one.
    for (const id of [
      "stripe",
      "shopify",
      "ga4",
      "search_console",
      "square",
      "meta_ads",
    ] as const) {
      expect(GUIDE_DATA[id].steps[0]?.open, id).toBeTruthy();
    }
    expect(guideFor("instagram")?.steps[0]?.devices?.phone?.open).toBeNull();
  });

  it("a step that opens the page itself sends nobody through a menu to it", () => {
    // The first words of what to do, where the button beside it has already gone there.
    const menu = (did: string) => /^In the menu/.test(did);
    const opened = WALKS.flatMap(([id, g]) =>
      g.steps
        .filter((s) => s.open?.address.includes("/") && s.open.address === s.place.address)
        .map((s) => [`${id}/${s.id}`, FLAT.get("en")?.get(s.do) ?? ""] as const),
    );
    expect(opened.map(([at]) => at)).toContain("ga4/project");
    expect(opened.filter(([, did]) => menu(did))).toEqual([]);
    expect(menu("In the menu, choose <b>IAM & Admin</b>, then <b>Create a Project</b>.")).toBe(
      true,
    );
  });

  it("names no address nobody has confirmed", () => {
    const at = (id: WalkId, step: string) =>
      GUIDE_DATA[id].steps.find((s) => s.id === step)?.place.address;
    expect(at("tiktok_ads", "sign_in")).toBeUndefined();
    expect(at("tiktok_service", "sign_in")).toBeUndefined();
    expect(at("google_ads", "sign_in")).toBeDefined();
  });

  it("shows ScaleX's own box for the word of consent alone", () => {
    const here = WALKS.flatMap(([, g]) => g.steps.filter((s) => s.here).map((s) => s.id));
    expect(here.length).toBeGreaterThan(0);
    expect(new Set(here)).toEqual(new Set(["word"]));
  });

  it("differs by device only where a file or the clipboard does, or the platform's own app opens", () => {
    const own = new Set(
      WALKS.flatMap(([, g]) => g.steps.filter((s) => s.devices).map((s) => s.id)),
    );
    expect([...own].sort()).toEqual([
      "account",
      "address",
      "copy_key",
      "file",
      "format",
      "number",
      "reader_address",
      "secret",
      "sign_in",
      "switch",
    ]);
  });
});

/** The advice in a guide's last step that speaks of a step the reader isn't on. */
const strays = (guide: Walk): string[] => {
  const inSteps = new Set(guide.steps.flatMap((s) => (s.stuck ?? []).map((w) => w.do)));
  return (guide.done.stuck ?? []).map((w) => w.do).filter((d) => inSteps.has(d));
};

describe("the last step", () => {
  it("sends the reader to the step by name, never to 'this step'", () => {
    expect(strays(GUIDE_DATA.shopify)).toEqual([]);
    const refused = GUIDE_DATA.shopify.steps.find((s) => s.id === "request")?.stuck ?? [];
    const { done } = GUIDE_DATA.shopify;
    expect(strays({ ...GUIDE_DATA.shopify, done: { ...done, stuck: refused } })).toHaveLength(1);
    for (const l of LOCALES) {
      const said = (k: string) => FLAT.get(l)?.get(k) ?? "";
      expect(said("guides.shopify.done.refused.do"), l).toContain(
        `<b>${said("guides.shopify.request.name")}</b>`,
      );
    }
  });
});

describe("the walks' words", () => {
  const asked = new Set(WALKS.flatMap(([, g]) => keysOf(g)));
  const unknown = (keys: Iterable<string>) =>
    LOCALES.flatMap((l) => [...keys].filter((k) => !FLAT.get(l)?.has(k)).map((k) => `${l} ${k}`));

  it("exist in every language, the page's titles too", () => {
    expect(unknown(asked)).toEqual([]);
    expect([...asked]).toContain("guides.top.settings");
    expect(unknown(["guides.stripe.start.nowhere"])).toHaveLength(LOCALES.length);
  });

  it("are all used: none is left over", () => {
    const guides = [...(FLAT.get("en")?.keys() ?? [])].filter((k) => k.startsWith("guides."));
    const left = (used: ReadonlySet<string>) => guides.filter((k) => !used.has(k));
    expect(left(asked)).toEqual([]);
    const but = new Set([...asked].filter((k) => k !== "guides.top.settings"));
    expect(left(but)).toEqual(["guides.top.settings"]);
  });

  it("are still right once said, in every language", () => {
    for (const l of LOCALES) {
      const said = (k: string) => FLAT.get(l)?.get(k) ?? "";
      for (const [id, guide] of WALKS) {
        const told = sayGuide(guide, { text: said, rich: said });
        expect(guideFaults(told), `${l} ${id}`).toEqual([]);
        expect(JSON.stringify(told), `${l} ${id}`).not.toContain(SAY);
      }
    }
  });

  it("hold nothing that looks like a real key", () => {
    const keyLike = (said: string) => said.split(/[\s<>()（）,。，]+/).filter(looksLikeKey);
    for (const l of LOCALES) {
      for (const k of asked) expect(keyLike(FLAT.get(l)?.get(k) ?? ""), `${l} ${k}`).toEqual([]);
    }
    expect(keyLike(`paste ${["rk", "live", "abc123def456ghi789"].join("_")} here`)).toHaveLength(1);
  });

  it("ask the reader's two questions with the page's own words", () => {
    // Where a step names a button, the place names it the same way.
    const bold = (said: string) => [...said.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1] ?? "");
    const named = (of: string, l: (typeof LOCALES)[number]) => {
      const said = (part: string) => FLAT.get(l)?.get(`guides.${of}.${part}`) ?? "";
      const inDo = bold(said("do"));
      return bold(said("where")).every((b) => inDo.includes(b));
    };
    for (const l of LOCALES) {
      for (const of of ["cloud.project", "cloud.keys", "ga.access", "sc.settings", "ig.switch"]) {
        expect(named(of, l), `${l} ${of}`).toBe(true);
      }
      // "Sandbox" is said to find the button by, and is not the one to press.
      expect(named("square.credentials", l), l).toBe(false);
    }
  });

  it("name ScaleX's buttons as they stand", () => {
    const BUTTONS: Record<string, string> = {
      "guides.device.file.see": "filePick.choose",
      "guides.common.done.word": "write.allowConnect",
      "guides.gads.account.do": "googleAds.connectAccount",
      "guides.gbp.account.do": "google.readLocation",
      "guides.fb.account.page.do": "write.pick.allow.page",
      "guides.fb.account.ad.do": "write.pick.allow.ad",
      "guides.bank.currency.expect": "bank.currency",
      "guides.bank.done.do": "bank.submit",
      "guides.shopify.request.refused.do": "settings.syncNow",
    };
    for (const l of LOCALES) {
      const said = (k: string) => (FLAT.get(l)?.get(k) ?? "").replace(/'/g, "’");
      for (const [words, button] of Object.entries(BUTTONS)) {
        expect(said(words), `${l} ${words}`).toContain(`<b>${said(button)}</b>`);
      }
      // Until the orders are read once there is no connection, so no Read now either.
      const connect = said("connect.button").replace("{label}", "Shopify");
      expect(said("guides.shopify.done.refused.do"), l).toContain(`<b>${connect}</b>`);
    }
  });
});
