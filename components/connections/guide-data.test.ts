// TASKS-MARKETING G-4, G-5, G-6: every connection on the screen is walked from
// its first screen to its last, each step says what to see and what to press
// with a picture that is right, and every word exists in every language.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { consentWord } from "../../lib/execution/consent-word";
import { LOCALES } from "../../lib/i18n/locales";
import type { FixPoint } from "./fix";
import { POINTS } from "./fix";
import type { ConnectGuide, Scene, StepVersion, WalkStep } from "./guide";
import { SAY, guideFaults, sayGuide } from "./guide";
import { looksLikeKey } from "./guide/scene";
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

/** A step's versions: as written, and each device's own. */
const versions = (s: WalkStep<string>): StepVersion<string>[] => [
  s,
  ...Object.values(s.devices ?? {}),
];

const scenesOf = (guide: Walk): Scene[] =>
  guide.steps
    .flatMap(versions)
    .flatMap((v) => [v.scene, ...(v.variants ?? []).map((w) => w.scene)])
    .filter((s): s is Scene => s !== null && s !== undefined);

/** What a walk lacks, for the owner who follows it. */
function lacks(id: string, guide: Walk): string[] {
  const out: string[] = guideFaults(guide);
  if (guide.id !== id) out.push("another id");
  for (const s of guide.steps) {
    for (const part of ["name", "expect", "do"] as const) {
      if (s[part].trim() === "") out.push(`${s.id}: no ${part}`);
    }
    if (!s.scene && id !== "square") out.push(`${s.id}: no picture`);
  }
  const { platform, boxes, do: press } = guide.done;
  if (platform === "") out.push("done: no platform");
  // A key ends in ScaleX's box; a sign-in says there is nothing more to do.
  if ((boxes ?? []).length === 0 && press === undefined) out.push("done: no result");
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

  it("says at each step what to see and what to press, with a right picture, and ends in a result", () => {
    for (const [id, guide] of WALKS) expect(lacks(id, guide), id).toEqual([]);
  });

  it("a walk that lacks something is caught", () => {
    const [first, ...rest] = GUIDE_DATA.stripe.steps;
    if (first === undefined) throw new Error("no steps");
    const bad = (s: Partial<WalkStep<string>>, done: Partial<Walk["done"]> = {}): string[] =>
      lacks("stripe", {
        ...GUIDE_DATA.stripe,
        steps: [{ ...first, ...s }, ...rest],
        done: { ...GUIDE_DATA.stripe.done, ...done },
      });
    expect(bad({ do: "" })).toEqual(["start: no do"]);
    expect(bad({ scene: null })).toEqual(["start: no picture"]);
    expect(bad({ scene: { address: "a", title: "b", action: "press", rows: [] } })).toEqual([
      "start: no_rows",
    ]);
    expect(bad({}, { boxes: [] })).toEqual(["done: no result"]);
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

  it("exist in every language, in the pictures too", () => {
    expect(unknown(asked)).toEqual([]);
    expect([...asked]).toContain("guides.part.agree");
    expect(unknown(["guides.stripe.start.nowhere"])).toHaveLength(LOCALES.length);
  });

  it("are all used: none is left over", () => {
    const guides = [...(FLAT.get("en")?.keys() ?? [])].filter((k) => k.startsWith("guides."));
    // The names the words themselves were written from (guides.name) are drawn or said in bold.
    const left = guides.filter((k) => !asked.has(k) && !k.startsWith("guides.name."));
    expect(left).toEqual([]);
  });

  it("draw a picture that is still right once said, in every language", () => {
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
    for (const [id, guide] of WALKS) {
      const drawn = scenesOf(guide).flatMap((s) => s.rows.flatMap((r) => [r.text, r.typed ?? ""]));
      expect(drawn.flatMap(keyLike), id).toEqual([]);
    }
    expect(keyLike(`paste ${["rk", "live", "abc123def456ghi789"].join("_")} here`)).toHaveLength(1);
  });

  it("draw the word ScaleX asks for, and name its buttons as they stand", () => {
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
      "guides.shopify.done.refused.do": "settings.syncNow",
    };
    for (const l of LOCALES) {
      const said = (k: string) => (FLAT.get(l)?.get(k) ?? "").replace(/'/g, "’");
      expect(said("guides.part.allow_word"), l).toBe(consentWord(l));
      for (const [words, button] of Object.entries(BUTTONS)) {
        expect(said(words), `${l} ${words}`).toContain(`<b>${said(button)}</b>`);
      }
    }
  });
});
