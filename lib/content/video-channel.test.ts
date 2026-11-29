// Which channel a shot list's video is made for, and the day a picked clip is
// offered for when its list names none. Both are pure, so they are held here
// without a database; brief.test.ts and candidates.test.ts hold the same
// rules end to end.
// (The modules beside the functions write rows, so they load the database's address.)

import "dotenv/config";
import { describe, expect, it } from "vitest";
import { PICK_LEAD_DAYS, pickDefaultDay } from "./candidates";
import { type ChannelView, videoChannelOf } from "./plan";

const channel = (id: string, platform: string | null): ChannelView => ({
  channel_id: id,
  type: "social_organic",
  platform,
  label: platform ?? "channel",
});

describe("videoChannelOf", () => {
  it("puts a channel ScaleX can publish to ahead of one it can't", () => {
    const views = [channel("a", "youtube"), channel("b", "instagram"), channel("c", "tiktok")];
    expect(videoChannelOf(views)?.channel_id).toBe("b");
  });

  it("falls back to a video channel it can't publish to", () => {
    expect(
      videoChannelOf([channel("a", "google_business"), channel("b", "youtube")])?.channel_id,
    ).toBe("b");
  });

  it("names none when the profile has no video channel", () => {
    expect(videoChannelOf([])).toBeNull();
    expect(videoChannelOf([channel("a", null), channel("b", "email")])).toBeNull();
  });
});

describe("pickDefaultDay", () => {
  it("is the lead days on, as a day", () => {
    expect(PICK_LEAD_DAYS).toBe(2);
    expect(pickDefaultDay(new Date("2026-11-29T08:00:00Z"))).toBe("2026-12-01");
  });

  it("crosses a year end", () => {
    expect(pickDefaultDay(new Date("2026-12-30T23:59:59Z"))).toBe("2027-01-01");
  });

  it("is not the same day, even late in it", () => {
    const now = new Date("2026-11-29T23:59:59Z");
    expect(pickDefaultDay(now)).not.toBe(now.toISOString().slice(0, 10));
  });
});
