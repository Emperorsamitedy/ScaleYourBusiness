// TASKS-MARKETING G-4: every connection opens with its words, every place a
// refusal can send the owner to is a step they can see, and a walk that is
// written is held to the same.

import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDER_IDS } from "../../lib/connectors/scopes";
import { EXECUTION_SETUP } from "../../lib/execution/setup";
import { GOOGLE_ADS_REASONS } from "../../lib/google-ads/reasons";
import { GOOGLE_REASONS } from "../../lib/google-business/reasons";
import { LOCALES } from "../../lib/i18n/locales";
import { TIKTOK_REASONS } from "../../lib/tiktok/reasons";
import type { FixPoint } from "./fix";
import {
  POINTS,
  canTryAgain,
  heldAt,
  needsFixing,
  needsNewKey,
  reasonAt,
  refusedAt,
  refusedKeys,
  stepAt,
} from "./fix";
import type { ConnectGuide } from "./guide";
import type { GuideData } from "./guide-data";
import { GUIDE_DATA, guideFor } from "./guide-data";
import type { ConnectId } from "./openings";
import {
  CONNECT_IDS,
  NEEDS_COMPUTER,
  isConnectId,
  nowKey,
  openingKey,
  stepCount,
} from "./openings";
import { serverKey } from "./server-words";

type Tree = { [key: string]: string | Tree };
const load = (l: string): Tree =>
  JSON.parse(readFileSync(join(process.cwd(), "messages", `${l}.json`), "utf8")) as Tree;
const at = (tree: Tree, path: string): string | Tree | undefined =>
  path
    .split(".")
    .reduce<string | Tree | undefined>((n, k) => (typeof n === "object" ? n[k] : undefined), tree);

const points = (id: ConnectId) => Object.keys(POINTS[id]) as FixPoint[];

/** A walk as guide-data.ts holds one, with these steps. */
const walk = (id: ConnectId, steps: string[]): GuideData => ({
  [id]: {
    id,
    steps: steps.map((s) => ({ id: s, name: "n", expect: "e", do: "d" })),
    done: {},
  } as unknown as ConnectGuide<string>,
});

const REFUSED =
  "that is a publishable key, which cannot read payments. Create a secret key in Stripe with custom permissions instead";

describe("how a connection opens", () => {
  it("every one says what it gives, what to have ready and what it can do now, in every language", () => {
    for (const l of LOCALES) {
      const words = load(l)["connections"] as Tree;
      for (const id of CONNECT_IDS) {
        for (const key of [`${openingKey(id)}.gives`, `${openingKey(id)}.ready`, nowKey(id)]) {
          expect(typeof at(words, key), `${l} ${key}`).toBe("string");
        }
      }
    }
  });

  it("every platform read with a key is one of them, and the fixture is not", () => {
    for (const id of PROVIDER_IDS) expect(isConnectId(id), id).toBe(id !== "fixture");
    expect(isConnectId("toString")).toBe(false);
  });

  it("asks for a computer where a file has to be saved, not for a sign-in", () => {
    expect(NEEDS_COMPUTER.ga4).toBe(true);
    expect(NEEDS_COMPUTER.google_ads).toBe(false);
  });

  it("counts the steps it will show: the walk's where there is one, with its result", () => {
    expect(stepCount("stripe", null, {})).toBe(7);
    expect(stepCount("google_ads", null, {})).toBe(4);
    expect(stepCount("stripe", null, walk("stripe", ["start", "copy_key"]))).toBe(3);
    expect(stepCount("own_app.meta_ads", 6, {})).toBe(6);
    expect(stepCount("own_app.meta_ads", null, {})).toBeNull();
  });
});

describe("the step that puts it right", () => {
  it("every place is a step the owner can see", () => {
    for (const id of CONNECT_IDS) {
      for (const point of points(id)) {
        const step = stepAt(id, point, {});
        expect(step, `${id} ${point}`).not.toBeNull();
        const count =
          stepCount(id, null, {}) ??
          EXECUTION_SETUP[id.replace("own_app.", "") as "meta_ads"]?.own_app_steps.length ??
          0;
        expect(step?.n, `${id} ${point}`).toBeLessThanOrEqual(count);
      }
    }
    expect(stepAt("stripe", "install", {})).toBeNull();
  });

  it("a written walk has a step for each of them", () => {
    for (const id of CONNECT_IDS) {
      if (guideFor(id) === null) continue;
      expect(guideFor(id)?.id, id).toBe(id);
      for (const point of points(id)) {
        expect(stepAt(id, point, GUIDE_DATA), `${id} ${point}`).not.toBeNull();
      }
    }
    const data = walk("stripe", ["start", "copy_key"]);
    expect(stepAt("stripe", "copy_key", data)).toEqual({ id: "copy_key", n: 2 });
    expect(stepAt("stripe", "make_key", data)).toBeNull();
  });

  it("is found from each refusal the server knows, also as it was stored", () => {
    const said = at(load("en"), "connectionsWords.said") as Tree;
    for (const key of refusedKeys()) expect(typeof at(said, key), key).toBe("string");
    expect(refusedAt(REFUSED)).toBe("copy_key");
    expect(refusedAt(`ProviderError: ${REFUSED}`)).toBe("copy_key");
    expect(serverKey("something else")).toBeNull();
    expect(refusedAt("something else")).toBeNull();
  });

  it("is found for a sign-in, and not where the owner can do nothing", () => {
    expect(reasonAt("scope")).toBe("permissions");
    expect(reasonAt("start_again")).toBe("sign_in");
    expect(reasonAt("not_professional")).toBe("account");
    expect(reasonAt("internal")).toBeNull();
    expect(reasonAt("access_level")).toBeNull();
    const reasons: [ConnectId, string[]][] = [
      ["google_ads", Object.keys(GOOGLE_ADS_REASONS)],
      ["google_business_reviews", Object.keys(GOOGLE_REASONS)],
      ["tiktok_ads", Object.keys(TIKTOK_REASONS)],
    ];
    for (const [id, codes] of reasons) {
      for (const code of codes) {
        const point = reasonAt(code);
        if (point !== null) expect(stepAt(id, point, {}), `${id} ${code}`).not.toBeNull();
      }
    }
  });

  it("a connection waits for the owner when it stopped or was refused, not when a read just failed", () => {
    expect(needsFixing("failed", null)).toBe(true);
    expect(needsFixing("connected", `ProviderError: ${REFUSED}`)).toBe(true);
    expect(
      needsFixing("connected", "ProviderError: shopify: network failure after 3 attempts"),
    ).toBe(false);
    expect(needsFixing("disconnected", REFUSED)).toBe(false);
    expect(heldAt("paused", "something else")).toBe("sign_in");
    expect(heldAt("connected", "something else")).toBeNull();
  });

  it("asks for a new key only where the old one can't work", () => {
    expect(needsNewKey("make_key")).toBe(true);
    expect(needsNewKey("start")).toBe(true);
    // The platform's side is put right there; the key stays. So it does where a read only failed.
    expect(needsNewKey("permissions")).toBe(false);
    expect(needsNewKey(null)).toBe(false);
  });

  it("a source that stopped can read again with its key, unless the permission ended", () => {
    expect(canTryAgain("failed", null)).toBe(true);
    expect(canTryAgain("paused", "permissions")).toBe(true);
    expect(canTryAgain("connected", null)).toBe(false);
    const ended =
      "AccessEndedError: shopify: the permission you gave ScaleX has ended. Connect it again and sign in";
    expect(canTryAgain("failed", refusedAt(ended))).toBe(false);
    expect(needsNewKey(refusedAt(ended))).toBe(true);
  });
});
