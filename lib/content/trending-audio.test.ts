// TB-4 (D102) — Instagram's trending audio for the trend form, and HW-5's
// screen constant. Meta is never reached: the transport is a fake.

import "dotenv/config";
import { describe, expect, it } from "vitest";
import { WINNER_MIN_BASELINE } from "../../components/content/content-view";
import type {
  MetaExecFetch,
  MetaExecRequestInit,
  TrendingSound,
} from "../execution/providers/meta";
import {
  META_AUDIO_REQUEST,
  META_EXEC_REQUESTS,
  createMetaExecution,
  parseTrendingAudio,
} from "../execution/providers/meta";
import { TRENDING_AUDIO_LIMIT, rankSounds, trendingSounds } from "./trending-audio";
import { WINNER_RULE } from "./winners";

const CRED = {
  access_token: "EAAFakeAudioToken",
  page_id: null,
  ig_user_id: "1784",
  ad_account_id: null,
};

describe("TB-4 — Instagram's trending audio", () => {
  it("is one registered GET on /ig_audio, which changes nothing", () => {
    expect(META_EXEC_REQUESTS.ig_audio).toEqual({ method: "GET", path: "/ig_audio" });
    expect(Object.keys(META_AUDIO_REQUEST)).toEqual(["ig_audio"]);
  });

  it("asks for trending music for the connected Instagram account, the token in a header only", async () => {
    const calls: { url: URL; init: MetaExecRequestInit }[] = [];
    const fetch: MetaExecFetch = async (raw, init) => {
      calls.push({ url: new URL(raw), init });
      return {
        status: 200,
        json: async () => ({
          audio: [
            {
              audio_id: "587784541076604",
              title: "Sunny Loop",
              display_artist: "Studio Band",
              duration_in_ms: 30500,
              audio_type: "music",
              is_ads_eligible: true,
              on_platform_audio_preview_link:
                "https://www.instagram.com/reels/audio/587784541076604",
            },
          ],
        }),
      };
    };
    const exec = createMetaExecution({ fetch, sleep: async () => {} });
    const sounds = await exec.audio.trending(CRED, "music", "acct");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method).toBe("GET");
    expect(calls[0]!.url.pathname).toMatch(/\/ig_audio$/);
    expect(calls[0]!.url.searchParams.get("audio_type")).toBe("music");
    expect(calls[0]!.url.searchParams.get("user_id")).toBe("1784");
    expect(calls[0]!.url.toString()).not.toContain(CRED.access_token);
    expect(sounds).toEqual([
      {
        audio_id: "587784541076604",
        title: "Sunny Loop",
        artist: "Studio Band",
        duration_ms: 30500,
        ads_eligible: true,
        preview_url: "https://www.instagram.com/reels/audio/587784541076604",
      },
    ]);
  });

  it("refuses a connection with no Instagram account before asking Meta", async () => {
    let asked = 0;
    const exec = createMetaExecution({
      fetch: async () => {
        asked += 1;
        return { status: 200, json: async () => ({}) };
      },
      sleep: async () => {},
    });
    await expect(
      exec.audio.trending({ ...CRED, ig_user_id: null }, "music", "acct"),
    ).rejects.toThrow(/no Instagram account/);
    expect(asked).toBe(0);
  });

  it("parses what it can: no id or title is dropped, an unknown flag stays unknown, a non-https link is not kept", () => {
    expect(
      parseTrendingAudio({
        audio: [
          { title: "no id" },
          { audio_id: "2", title: "  " },
          {
            audio_id: "3",
            title: "Original",
            ig_username: "someone",
            on_platform_audio_preview_link: "javascript:alert(1)",
          },
        ],
      }),
    ).toEqual([
      {
        audio_id: "3",
        title: "Original",
        artist: "someone",
        duration_ms: null,
        ads_eligible: null,
        preview_url: null,
      },
    ]);
    expect(parseTrendingAudio({})).toEqual([]);
  });

  it("ranks tracks cleared for ads first, keeps Meta's order within each, and shows at most the limit", () => {
    const t = (id: string, ads: boolean | null): TrendingSound => ({
      audio_id: id,
      title: id,
      artist: null,
      duration_ms: null,
      ads_eligible: ads,
      preview_url: null,
    });
    expect(
      rankSounds([t("a", false), t("b", null), t("c", true), t("d", true)]).map((s) => s.audio_id),
    ).toEqual(["c", "d", "b", "a"]);
    expect(rankSounds(Array.from({ length: 40 }, (_, i) => t(String(i), true)))).toHaveLength(
      TRENDING_AUDIO_LIMIT,
    );
  });

  it("says when there is no Instagram publishing connection, and asks nobody", async () => {
    let asked = 0;
    const out = await trendingSounds(crypto.randomUUID(), {
      audio: {
        trending: async () => {
          asked += 1;
          return [];
        },
      },
    });
    expect(out).toEqual({ status: "not_connected" });
    expect(asked).toBe(0);
  });
});

describe("HW-5 — the screen's minimum is the winner rule's", () => {
  it("shows the same number of earlier videos the rule needs", () => {
    expect(WINNER_MIN_BASELINE).toBe(WINNER_RULE.min_baseline);
  });
});
