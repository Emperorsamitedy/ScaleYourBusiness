// Where a business posts (TASKS-TEDI 198), without a database: each rule with a
// case that holds and one that doesn't.
// (The modules beside the functions read rows, so they load the database's address.)

import "dotenv/config";
import { describe, expect, it } from "vitest";
import { postsRefused } from "../marketing/plan-words";
import type { HardLimit } from "../proposals/hard-limits";
import type { ChannelView } from "./channel-kind";
import { accountPlatform, readChannels } from "./channel-kind";
import type { PlacesKnown } from "./places";
import { placesOf, restsOn, withinLimits } from "./places";
import { firstPostPlaces, videoChannelOf } from "./plan";

const channel = (id: string, type: string, platform: string): ChannelView => ({
  channel_id: id,
  type,
  platform,
  label: platform,
});
const shop = channel("shop", "website", "shopify_shop");
const places = (over: Partial<Record<keyof PlacesKnown, unknown>> = {}) => {
  const set = (v: unknown) => new Set((v as string[] | undefined) ?? []);
  return placesOf({
    channels: (over.channels as ChannelView[] | undefined) ?? [shop],
    connected: set(over.connected),
    named: (over.named as string[] | undefined) ?? [],
    refused: set(over.refused),
    doubted: set(over.doubted),
    notNeeded: set(over.notNeeded),
  });
};
const ids = (list: readonly { channel_id: string }[]) => list.map((p) => p.channel_id);
const limit = (code: string, quote: string) =>
  ({ code, quote, enforcement: "auto" }) as unknown as HardLimit;

describe("where a business posts", () => {
  it("is its sales channels, and what it connected or named, the connected first", () => {
    const list = places({ connected: ["instagram"], named: ["tiktok", "instagram"] });
    expect(ids(list)).toEqual(["account:instagram", "shop", "account:tiktok"]);
    expect(list[0]).toMatchObject({ connected: true, account: true, type: "social_organic" });
    expect(list[0]!.evidence).toEqual(["account:instagram", "marketing.platforms"]);
    expect(list[2]!.evidence).toEqual(["marketing.platforms"]);
    // Nothing connected and nothing named: the sales channels alone, as before.
    expect(ids(places())).toEqual(["shop"]);
  });

  it("is never one platform twice: where they sell there too, that channel is the place", () => {
    const sold = channel("ig", "social_organic", "instagram");
    const list = places({ channels: [shop, sold], connected: ["instagram"], named: ["instagram"] });
    expect(ids(list)).toEqual(["ig", "shop"]);
    expect(list[0]).toMatchObject({ connected: true, account: false });
    // Ads there are no posts there, so the account still counts.
    const ads = channel("ads", "paid_ads", "instagram");
    expect(ids(places({ channels: [ads], connected: ["instagram"] }))).toContain(
      "account:instagram",
    );
  });

  it("names only platforms of posts: an email list or a search page is no account", () => {
    expect(ids(places({ named: ["email", "google", "website", "none_yet", "other"] }))).toEqual([
      "shop",
    ]);
  });

  it("leaves out what they ruled out, and what they don't need and haven't connected", () => {
    const named = ["instagram", "tiktok"];
    expect(ids(places({ named, refused: ["tiktok"] }))).toEqual(["shop", "account:instagram"]);
    expect(ids(places({ connected: named, refused: ["tiktok"] }))).not.toContain("account:tiktok");
    expect(ids(places({ named, notNeeded: ["tiktok"] }))).not.toContain("account:tiktok");
    expect(ids(places({ named, doubted: ["tiktok"] }))).not.toContain("account:tiktok");
    // Connected all the same: it is theirs, and in use.
    expect(ids(places({ connected: ["tiktok"], notNeeded: ["tiktok"] }))).toContain(
      "account:tiktok",
    );
  });

  it("tells one channel named for two platforms apart once one of them is connected", () => {
    const both: ChannelView = {
      ...channel("both", "social_organic", "other"),
      label: "Insta and Face",
      several: ["instagram", "facebook"],
    };
    expect(ids(places({ channels: [both], named: ["instagram"] }))).toEqual(["both"]);
    const list = places({ channels: [both], connected: ["instagram"] });
    expect(ids(list)).toEqual(["account:instagram", "account:facebook"]);
    expect(list[1]!.evidence).toEqual(["channels.both.platform"]);
  });

  it("gives a new Page's first posts a connected account, and not one only named", () => {
    const list = places({ connected: ["facebook"], named: ["instagram"] });
    expect(ids(firstPostPlaces(list))).toEqual(["account:facebook"]);
  });

  it("films for a connected account before a channel that isn't", () => {
    const yt = channel("tt", "social_organic", "tiktok");
    const list = places({ channels: [yt], connected: ["instagram"] });
    expect(videoChannelOf(list)?.channel_id).toBe("account:instagram");
    expect(videoChannelOf(places())).toBeNull();
  });
});

describe("an account's id", () => {
  it("names its platform by itself, with no fact read", async () => {
    expect(accountPlatform("account:instagram")).toBe("instagram");
    expect(accountPlatform("account:somewhere")).toBeNull();
    expect(accountPlatform("0b7c2f0e-0000-4000-8000-000000000000")).toBeNull();
    expect(await readChannels("no-profile", ["account:tiktok"])).toEqual([
      {
        channel_id: "account:tiktok",
        type: "social_organic",
        platform: "tiktok",
        label: "tiktok",
      },
    ]);
  });
});

describe("the hard limits (rule 14)", () => {
  const all = places({ connected: ["instagram"], named: ["tiktok"] });

  it("take the platform they name out, and the rest is planned", () => {
    const out = withinLimits(all, [limit("no_new_platforms", "Never on TikTok")]);
    expect(ids(out.places)).toEqual(["account:instagram", "shop"]);
    expect(out.verdict.verdict).toBe("pass");
    expect(ids(withinLimits(all, []).places)).toEqual(ids(all));
  });

  it("with no social media at all, leave the web shop; with nothing left, hold the plan back", () => {
    const none = [limit("no_new_platforms", "No social media")];
    const out = withinLimits(all, none);
    expect(ids(out.places)).toEqual(["shop"]);
    expect(out.verdict.verdict).toBe("pass");
    const only = placesOf({
      channels: [channel("tt", "social_organic", "tiktok")],
      connected: new Set(),
      named: [],
      refused: new Set(),
      doubted: new Set(),
      notNeeded: new Set(),
    });
    const held = withinLimits(only, [limit("no_new_platforms", "Never on TikTok")]);
    expect(held.verdict.verdict).toBe("blocked");
    expect(ids(held.places)).toEqual(["tt"]);
  });
});

describe("words that keep posts off a platform", () => {
  it.each([
    ["Never on TikTok", ["tiktok"]],
    ["TikTok? Never again", ["tiktok"]],
    ["Soha nem TikTok", ["tiktok"]],
    ["No Instagram on Sundays", []],
    ["Instagram at six every evening", []],
    ["No Facebook ads", []],
  ])("%s", (said, off) => {
    expect(postsRefused(said)).toEqual(off);
  });
  it("a bare name says it only where that is the question", () => {
    expect(postsRefused("TikTok", true)).toEqual(["tiktok"]);
    expect(postsRefused("TikTok")).toEqual([]);
    expect(postsRefused("Facebook ads", true)).toEqual([]);
  });
});

describe("what a plan says it rests on", () => {
  it("names the accounts in plain words, connected, named and sold through apart", () => {
    const lines = restsOn(places({ connected: ["instagram"], named: ["tiktok"] }));
    expect(lines.map((l) => [l.statement, l.source_field])).toEqual([
      ["Connected to ScaleX: Instagram", "account:instagram"],
      ["You said you post on: TikTok", "marketing.platforms"],
      ["You sell through: your web shop", "channels.shop.type"],
    ]);
    expect(restsOn(places())).toHaveLength(1);
  });
});
