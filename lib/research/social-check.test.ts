// Item 69 of TASKS-TEDI — a look end to end, over fakes: only the given
// addresses, robots.txt first, no platform page opened, one paid call at
// most and none for a text already judged, stored as research with the day,
// each business its own.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents } from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { readCurrentField, writeField } from "../profile/field-store";
import type { PageFetcher } from "../site/fetch";
import type { JsonAsk } from "./json-call";
import type { ConnectedRead } from "./social-connected";
import {
  NothingToLookAt,
  SOCIAL_CHECK_KEY,
  labelOf,
  latestSocialCheck,
  oembedName,
  runSocialCheck,
} from "./social-check";

const created: { account_id: string; profile_id: string }[] = [];
const NOW = new Date("2026-12-26T10:00:00Z");

async function business(facts: Record<string, string>) {
  const s = await bootstrapIntake();
  created.push(s);
  const at = isoDateTime(NOW.toISOString());
  for (const [key, value] of Object.entries(facts)) {
    await writeField(
      s.profile_id,
      createField<unknown>({
        id: fieldId(key),
        value,
        status: "answered",
        confidence: confidence(0.75),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }
  return s;
}

type Page = { status?: number; html?: string; type?: string };
/** A little web: every request is written down; an address nobody listed is a 404. */
function web(pages: Record<string, Page>) {
  const asked: string[] = [];
  const fetcher: PageFetcher = async (url) => {
    asked.push(url);
    const key = Object.keys(pages).find(
      (k) => url === k || (k.endsWith("*") && url.startsWith(k.slice(0, -1))),
    );
    const p = key ? pages[key]! : { status: 404 };
    return {
      url,
      status: p.status ?? 200,
      html: p.html ?? "",
      headers: { "content-type": p.type ?? "text/html; charset=utf-8" },
      duration_ms: 1,
    };
  };
  return { fetcher, asked };
}
const nothing: ConnectedRead = { profiles: [], tiktok: null, failed: [] };
const connected = (read: Partial<ConnectedRead>) => async () => ({ ...nothing, ...read });
const spent = (calls: number) => async () => ({
  account_calls: calls,
  account_eur: 0,
  total_eur: 0,
});
const noModel = async () => {
  throw new Error("the model must not be asked");
};

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length > 0) {
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  }
  for (const s of created) await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

const SITE = "https://bodza.example/";
const FACTS = {
  "presence.website_url": SITE,
  "marketing.social_accounts": "Instagram @bodza, TikTok @bodza",
};

describe("a look at the profiles", () => {
  it("reads the site and TikTok's lookup, opens no profile, and stores what was seen", async () => {
    const s = await business(FACTS);
    const { fetcher, asked } = web({
      [SITE]: { html: '<a href="https://www.instagram.com/bodza">i</a>' },
      "https://www.tiktok.com/oembed*": {
        type: "application/json",
        html: '{"author_name":"user8812"}',
      },
    });
    const check = await runSocialCheck({
      accountId: s.account_id,
      profileId: s.profile_id,
      fetcher,
      connected: connected({}),
      llm: noModel,
      now: () => NOW,
    });
    expect(asked).toEqual([
      "https://bodza.example/robots.txt",
      SITE,
      "https://www.tiktok.com/robots.txt",
      `https://www.tiktok.com/oembed?url=${encodeURIComponent("https://www.tiktok.com/@bodza")}`,
    ]);
    expect(check.profiles.map((p) => [p.platform, p.how, p.from])).toEqual([
      ["instagram", "closed", ["answer", "website"]],
      ["tiktok", "public", ["answer"]],
    ]);
    // JSON is what TikTok's lookup answers with, and it is read.
    expect(check.profiles[1]!.seen).toEqual({ name: "user8812" });
    expect(check.findings.map((f) => f.code)).toEqual(["site_not_linked"]);

    const f = await readCurrentField(s.profile_id, SOCIAL_CHECK_KEY);
    expect(f).toMatchObject({
      status: "answered",
      confidence: 0.5,
      source: { kind: "web_research", researched_url: SITE },
    });
    expect((f?.value as { label_raw: string }).label_raw).toBe(
      "1 thing to fix, from TikTok, the website's profile links",
    );
  });

  it("respects a robots.txt that says no: the address is not opened and nothing is claimed", async () => {
    const s = await business(FACTS);
    const { fetcher, asked } = web({
      "https://bodza.example/robots.txt": {
        html: "User-agent: *\nDisallow: /",
        type: "text/plain",
      },
      "https://www.tiktok.com/robots.txt": {
        html: "User-agent: *\nDisallow: /",
        type: "text/plain",
      },
    });
    const check = await runSocialCheck({
      accountId: s.account_id,
      profileId: s.profile_id,
      fetcher,
      connected: connected({}),
      llm: noModel,
      now: () => NOW,
    });
    expect(asked.every((u) => u.endsWith("/robots.txt"))).toBe(true);
    expect(check.site?.outcome).toBe("refused");
    expect(check.findings).toEqual([]);
    expect(check.label_raw).toBe("none of the profiles could be looked at");
  });

  it("tells a profile TikTok doesn't know from a lookup that failed", async () => {
    const how = async (status: number) => {
      const s = await business({ "marketing.social_accounts": "TikTok @bodza" });
      const { fetcher } = web({
        "https://www.tiktok.com/oembed*": { status, type: "application/json", html: "{}" },
      });
      const c = await runSocialCheck({
        accountId: s.account_id,
        profileId: s.profile_id,
        fetcher,
        connected: connected({}),
        llm: noModel,
        now: () => NOW,
      });
      return [c.profiles[0]!.how, c.findings.map((f) => f.code)];
    };
    expect(await how(400)).toEqual(["public", ["not_found"]]);
    expect(await how(500)).toEqual(["failed", []]);
  });

  it("asks the model once for a new bio, and not again while the bio stays", async () => {
    const s = await business({ "marketing.social_accounts": "Instagram @bodza" });
    const read = connected({
      profiles: [
        {
          platform: "instagram",
          handle: "bodza",
          url: "https://www.instagram.com/bodza/",
          seen: { bio: "Álmodj nagyot", link: "https://gone.example/" },
        },
      ],
    });
    const asks: JsonAsk[] = [];
    const run = (at: Date) =>
      runSocialCheck({
        accountId: s.account_id,
        profileId: s.profile_id,
        fetcher: web({ "https://gone.example/": { status: 410 } }).fetcher,
        connected: read,
        llm: async (ask) => {
          asks.push(ask);
          return { bios: [{ platform: "instagram", says_what: false, mistakes: [] }] };
        },
        usage: spent(0),
        now: () => at,
      });
    const first = await run(NOW);
    expect(first.findings.map((f) => f.code)).toEqual(["bio_no_offer", "link_broken"]);
    // Within the minute: the same look, nothing opened.
    expect(await run(new Date(NOW.getTime() + 30_000))).toEqual(first);
    const later = await run(new Date(NOW.getTime() + 3_600_000));
    expect(later.checked_at).not.toBe(first.checked_at);
    expect(asks).toHaveLength(1);
    expect(asks[0]!.workload).toBe("research_bios");
  });

  it("goes on without the model when the day's allowance is spent, and says so", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const s = await business({ "marketing.social_accounts": "Instagram @bodza" });
    const check = await runSocialCheck({
      accountId: s.account_id,
      profileId: s.profile_id,
      fetcher: web({}).fetcher,
      connected: connected({
        profiles: [
          {
            platform: "instagram",
            handle: "bodza",
            url: "https://www.instagram.com/bodza/",
            seen: { bio: "Virág", link: null },
          },
        ],
      }),
      llm: noModel,
      usage: spent(10_000),
      now: () => NOW,
    });
    expect(check.bios_judged).toBe(false);
    expect(check.findings.map((f) => f.code)).toEqual(["link_missing"]);
  });

  it("has nothing to look at without an address, and shows one business nothing of another's", async () => {
    const empty = await business({});
    await expect(
      runSocialCheck({
        accountId: empty.account_id,
        profileId: empty.profile_id,
        fetcher: web({}).fetcher,
        connected: connected({}),
        now: () => NOW,
      }),
    ).rejects.toBeInstanceOf(NothingToLookAt);
    expect(await latestSocialCheck(empty.profile_id)).toBeNull();
  });
});

describe("the pieces", () => {
  it("reads the name in TikTok's lookup, or nothing", () => {
    expect(oembedName('{"author_name":" Bodza "}')).toBe("Bodza");
    expect(oembedName('{"title":"x"}')).toBeNull();
    expect(oembedName("<html>")).toBeNull();
  });

  it("never calls a closed platform fine", () => {
    const closed = { platform: "x" as const, handle: "b", url: "u", from: [], at: "", seen: {} };
    expect(labelOf({ findings: [], site: null, profiles: [{ ...closed, how: "closed" }] })).toBe(
      "none of the profiles could be looked at",
    );
    expect(
      labelOf({ findings: [], site: null, profiles: [{ ...closed, how: "connection" }] }),
    ).toBe("nothing to fix, from X");
  });
});
