// TASKS-TEDI 187: what a channel in the owner's own words is. A nearest is
// enough to plan a pace by and is named; a platform is only ever read.

import "dotenv/config";
import { describe, expect, it } from "vitest";
import { chose, nearest, ownWords, said } from "../profile/choices.fixtures";
import { channelView } from "./channel-kind";
import { videoChannelOf } from "./plan";
import { publishBlockOf } from "./publish";

const TYPE = "channels.c1.type";
const PLATFORM = "channels.c1.platform";
const view = (facts: Record<string, { value: unknown; status: string }>) =>
  channelView("c1", (key) => facts[key]);

describe("what a channel is", () => {
  it("is the options that were picked, and nothing beside them", () => {
    expect(
      view({ [TYPE]: said({ code: "social_organic" }), [PLATFORM]: said({ code: "instagram" }) }),
    ).toEqual({
      channel_id: "c1",
      type: "social_organic",
      platform: "instagram",
      label: "instagram",
    });
    expect(view({ [TYPE]: said("email") })).toEqual({
      channel_id: "c1",
      type: "email",
      platform: null,
      label: "email",
    });
  });

  it("plans own words like the nearest on the list, under their own name and saying so", () => {
    expect(view(chose(TYPE, "my Telegram group", "social_organic"))).toEqual({
      channel_id: "c1",
      type: "social_organic",
      platform: null,
      label: "my Telegram group",
      words: "my Telegram group",
      near: "my Telegram group",
    });
  });

  it("has nothing to say once the owner placed them, and is no type when nothing is near", () => {
    const placed = view(chose(TYPE, "livestream selling", "social_organic", { confirmed: true }));
    expect([placed.type, placed.near]).toEqual(["social_organic", undefined]);
    const none = view(chose(TYPE, "church fairs"));
    expect([none.type, none.label, none.near]).toEqual(["other", "church fairs", undefined]);
    const beside = view({ ...chose(TYPE, "church fairs"), [PLATFORM]: said({ code: "other" }) });
    expect(beside.label).toBe("church fairs");
  });

  it("reads the one platform the words name, and keeps the words as its name", () => {
    const reels = view({
      [TYPE]: said({ code: "social_organic" }),
      ...chose(PLATFORM, "Insta reels"),
    });
    expect([reels.platform, reels.label, reels.several]).toEqual([
      "instagram",
      "Insta reels",
      undefined,
    ]);
    expect(videoChannelOf([reels])?.channel_id).toBe("c1");
  });

  it("takes no platform from a likeness, a denial, or a group, shop or ad on one", () => {
    const platformOf = (words: string, near?: string) =>
      view({ [TYPE]: said("social_organic"), ...chose(PLATFORM, words, near) }).platform;
    expect(platformOf("Snapchat", "tiktok")).toBe("other");
    expect(platformOf("a local Facebook group")).toBe("other");
    expect(platformOf("helyi Facebook-csoport")).toBe("other");
    expect(platformOf("not Instagram")).toBe("other");
    for (const theirs of [
      "influencers on TikTok",
      "my sister's Instagram",
      "a friend's TikTok",
      "Influencer auf TikTok",
      "Instagram meiner Schwester",
      "el Instagram de mi hermana",
      "l’Instagram d’une amie",
      "a nővérem Instagramja",
      "Instagram моей сестры",
      "抖音网红",
    ])
      expect(platformOf(theirs), theirs).toBe("other");
    expect(platformOf("our TikTok videos")).toBe("tiktok");
    // The owner's own yes to it is another matter.
    expect(
      view({
        [PLATFORM]: said(ownWords("the gram")),
        [`${PLATFORM}_nearest`]: nearest({ code: "instagram" }, "the gram", { confirmed: true }),
      }).platform,
    ).toBe("instagram");
  });

  it("makes no video for the business's own page out of somebody else's", () => {
    const typed = (words: string) => view(chose(TYPE, words, "social_organic"));
    const theirs = typed("influencers on TikTok");
    expect([theirs.platform, theirs.label]).toEqual([null, "influencers on TikTok"]);
    expect(videoChannelOf([theirs])).toBeNull();
    expect(videoChannelOf([typed("TikTok videos")])?.platform).toBe("tiktok");
  });

  it("films for a channel that names two platforms, and publishes to neither", () => {
    const both = view({
      [TYPE]: said("social_organic"),
      ...chose(PLATFORM, "Instagram and TikTok"),
    });
    expect([both.platform, both.several]).toEqual(["other", ["instagram", "tiktok"]]);
    expect(videoChannelOf([both])?.channel_id).toBe("c1");
    const item = {
      kind: "post",
      status: "drafted",
      channel_label: both.label,
      scheduled_for: "2027-02-01",
      media_path: "a.jpg",
      publish_proposal_id: null,
    };
    const ask = { item, assets: { page_id: "p", ig_user_id: "i" }, zone: "Europe/Budapest" };
    expect(publishBlockOf({ ...ask, platform: both.platform, several: both.several! })).toEqual({
      code: "severalPlatforms",
      values: { channel: "Instagram and TikTok" },
    });
    expect(publishBlockOf({ ...ask, platform: "instagram" })).toBeNull();
  });
});
