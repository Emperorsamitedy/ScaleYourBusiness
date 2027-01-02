// Where a business posts (TASKS-TEDI 198), without a database: each rule with a
// case that holds and one that doesn't.
// (The modules beside the functions read rows, so they load the database's address.)

import "dotenv/config";
import { describe, expect, it } from "vitest";
import type { HardLimit } from "../proposals/hard-limits";
import { postsKeptOff } from "../proposals/rule-words";
import type { ChannelView } from "./channel-kind";
import { accountPlatform, readChannels } from "./channel-kind";
import type { PlacesKnown } from "./places";
import { nearLine, placesFor, placesOf, restsOn, withinLimits } from "./places";
import type { Spot } from "./plan";
import { firstPostPlaces, followedSpots, spotsFor, videoChannelOf } from "./plan";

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
    // What counted that channel is led to the account a post can go out on.
    expect(ids(placesFor("both", list))).toEqual(["account:instagram"]);
    expect(placesFor("gone", list)).toEqual([]);
  });

  it("takes messages on a platform for no page there", () => {
    const messages = channel("dm", "direct_message", "instagram");
    const list = places({ channels: [messages], connected: ["instagram"] });
    expect(ids(list)).toEqual(["account:instagram", "dm"]);
    expect(list[1]).toMatchObject({ connected: false });
    expect(ids(firstPostPlaces(list))).toEqual(["account:instagram"]);
    // Not connected and not named, the messages are all there is.
    expect(ids(places({ channels: [messages] }))).toEqual(["dm"]);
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
    // The everyday ways of saying it.
    ["Please don't post on TikTok", ["tiktok"]],
    ["I do not want to be on TikTok", ["tiktok"]],
    ["Avoid TikTok", ["tiktok"]],
    ["Stay away from TikTok", ["tiktok"]],
    ["TikTok is not for us", ["tiktok"]],
    ["Ne posztolj TikTokra", ["tiktok"]],
    ["Kérem, ne posztoljanak a TikTokra", ["tiktok"]],
    ["Kerüljük a TikTokot", ["tiktok"]],
    ["Ne tegyenek ki semmit a TikTokra", ["tiktok"]],
    ["Never on TikTok, Facebook or YouTube", ["tiktok", "facebook", "youtube"]],
    // And what only sounds like it: the opposite, or a rule for how to post there.
    ["Don't forget TikTok", []],
    ["Don't stop posting on TikTok", []],
    ["Ne felejtsük el a TikTokot", []],
    ["Not only on TikTok", []],
    ["Ne csak TikTokra posztolj", []],
    ["Never post on TikTok without music", []],
    ["Ne posztolj TikTokra vasárnap", []],
    ["Avoid TikTok trends", []],
    ["No hashtags on TikTok", []],
    ["Don't post TikToks on Instagram", []],
    ["No TikTok, Instagram and Facebook", ["tiktok", "instagram", "facebook"]],
    // A note with more in it than the rule, and every platform at once.
    ["We write in a warm voice. Never post on TikTok.", ["tiktok"]],
    ["No social media", ["social"]],
  ])("%s", (said, off) => {
    expect(postsKeptOff(said)).toEqual(off);
  });
  it("a bare name says it only where that is the question", () => {
    expect(postsKeptOff("TikTok", true)).toEqual(["tiktok"]);
    expect(postsKeptOff("TikTok")).toEqual([]);
    expect(postsKeptOff("Facebook ads", true)).toEqual([]);
  });
});

const count = (spots: readonly Spot[]) => {
  const n: Record<string, number> = {};
  for (const s of spots) n[s.place.channel_id] = (n[s.place.channel_id] ?? 0) + 1;
  return n;
};

describe("how many pieces a calendar holds", () => {
  it("gives a connected account its full pace, and all those only named one pace between them", () => {
    const named = ["tiktok", "facebook", "youtube", "pinterest", "linkedin"];
    const many = count(spotsFor(places({ connected: ["instagram"], named }), 2));
    expect(many["account:instagram"]).toBe(7);
    expect(many["shop"]).toBe(2);
    expect(named.map((p) => many[`account:${p}`])).toEqual([2, 2, 1, 1, 1]);
    // One named alone has that pace to itself.
    const one = count(spotsFor(places({ connected: ["instagram"], named: ["tiktok"] }), 2));
    expect(one).toEqual({ "account:instagram": 7, "account:tiktok": 7, shop: 2 });
  });

  it("holds what the simulator counted: one pace for each sales channel, told apart or not", () => {
    const both: ChannelView = {
      ...channel("both", "social_organic", "other"),
      several: ["instagram", "facebook"],
    };
    const only = { channelsOnly: true };
    expect(count(spotsFor(places({ channels: [both, shop] }), 4, only))).toEqual({
      both: 14,
      shop: 4,
    });
    const apart = places({ channels: [both, shop], connected: ["instagram"] });
    expect(count(spotsFor(apart, 4, only))).toEqual({ "account:instagram": 14, shop: 4 });
    // An account beside them was never counted.
    const beside = places({ connected: ["instagram"] });
    expect(count(spotsFor(beside, 4, only))).toEqual({ shop: 4 });
  });
});

describe("a calendar under an approved marketing plan", () => {
  const follow = (...channels: [string, number][]) => ({
    channels: channels.map(([channel_id, per_week]) => ({ channel_id, per_week })),
  });

  it("never holds more than the plan says, whatever is connected or named", () => {
    const list = places({ connected: ["instagram"], named: ["tiktok", "facebook"] });
    expect(count(followedSpots(follow(["shop", 1]), list, 2))).toEqual({
      shop: 1,
      "account:instagram": 1,
    });
    // One piece in all: the channel they approved keeps it.
    expect(count(followedSpots(follow(["shop", 1]), list, 1))).toEqual({ shop: 1 });
    expect(count(followedSpots(follow(["shop", 1]), places(), 2))).toEqual({ shop: 2 });
  });

  it("gives an account beside it one piece a week, and never more than half in all", () => {
    const list = places({
      channels: [channel("ig", "social_organic", "instagram")],
      connected: ["instagram", "facebook"],
    });
    const spots = followedSpots(follow(["ig", 5]), list, 2);
    expect(count(spots)).toEqual({ ig: 8, "account:facebook": 2 });
    const weeks = spots
      .filter((s) => s.place.channel_id === "account:facebook")
      .map((s) => Math.floor(s.offset / 7));
    expect(weeks).toEqual([0, 1]);
  });

  it("follows a channel that was told apart to the account that stands in for it", () => {
    const both: ChannelView = {
      ...channel("both", "social_organic", "other"),
      several: ["instagram", "facebook"],
    };
    const list = places({ channels: [both, shop], connected: ["instagram"] });
    expect(count(followedSpots(follow(["both", 2]), list, 2))).toEqual({ "account:instagram": 4 });
  });
});

describe("what a plan says it rests on", () => {
  it("says what a channel in their own words is planned like", () => {
    const fair = { ...shop, type: "social_organic", platform: null, near: "my Telegram group" };
    const [line] = places({ channels: [fair] }).flatMap(nearLine);
    expect(line!.statement).toBe(
      '"my Telegram group" is planned like social media, the nearest to what you wrote: you can change that on your fact sheet',
    );
    expect(places().flatMap(nearLine)).toEqual([]);
  });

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
