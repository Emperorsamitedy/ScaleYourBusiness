// Task 123 of TASKS-TEDI — the check end to end over a fake reader, against
// the database: what was read and what was said are kept as facts and
// superseded; "Done" believes the platform where it can see; reads are
// capped; the monthly beat reads what is due and leaves Google alone.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  ownPages,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { givePages } from "../own-pages/store";
import { readCurrentField, readFieldHistory, writeField } from "../profile/field-store";
import type { ReadOpts, SettingsRead, SettingsReader } from "./read";
import type { Facts, SeenAccount } from "./rules";
import {
  LOOKS_PER_DAY,
  SEEN_KEY,
  TOLD_KEY,
  answerSetting,
  askAgain,
  checkNow,
  doneSetting,
  dueForMonth,
  runMonthlySettings,
  sameAsBefore,
  settingsAccounts,
} from "./store";
import type { SettingPlatform } from "./types";

type Who = { accountId: string; profileId: string };
const created: Who[] = [];
const NOW = new Date("2026-12-28T10:00:00Z");
const DAY = 86_400_000;
const later = (days: number) => new Date(NOW.getTime() + days * DAY);

async function business(...providers: string[]): Promise<Who> {
  const s = await bootstrapIntake();
  const who = { accountId: s.account_id, profileId: s.profile_id };
  created.push(who);
  await writeField(
    who.profileId,
    createField<unknown>({
      id: fieldId("legal.country"),
      value: "Magyarország",
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: isoDateTime(NOW.toISOString()),
      recorded_at: isoDateTime(NOW.toISOString()),
    }),
  );
  for (const provider of providers) {
    await db.insert(connections).values({
      account_id: who.accountId,
      provider,
      purpose: "execute",
      status: "connected",
    });
  }
  return who;
}

/** A platform that shows these facts, and every ask made of it. */
function platform(facts: Partial<Record<SettingPlatform, Facts | null>>) {
  const asked: ReadOpts[] = [];
  const reader: SettingsReader = async (opts) => {
    asked.push(opts);
    const out: SettingsRead = { accounts: [], failed: [] };
    for (const [p, f] of Object.entries(facts) as [SettingPlatform, Facts | null][]) {
      if ((opts.only && !opts.only.includes(p)) || (p === "google" && !opts.asked)) continue;
      if (f === null) out.failed.push(p);
      else {
        const at = opts.now.toISOString();
        out.accounts.push({ platform: p, handle: "bodza", url: null, at, facts: { ...f } });
      }
    }
    return out;
  };
  return { reader, asked, facts };
}
const row = async (who: Who, id: string, now = NOW) =>
  (await settingsAccounts(who, now)).flatMap((a) => a.rows).find((r) => r.id === id);

afterAll(async () => {
  const ids = created.map((s) => s.profileId);
  const owners = created.map((s) => s.accountId);
  if (ids.length > 0) {
    await db.delete(connections).where(inArray(connections.account_id, owners));
    await db.delete(ownPages).where(inArray(ownPages.profile_id, ids));
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  }
  for (const a of owners) await db.delete(accounts).where(eq(accounts.id, a));
});

describe("which accounts are checked", () => {
  it("none without a connection or a yes, then the page the owner gave and the connected one", async () => {
    const bare = await business();
    expect(await settingsAccounts(bare, NOW)).toEqual([]);
    const who = await business("tiktok_publish");
    await givePages(who.profileId, "https://www.instagram.com/bodza.szeged/");
    const list = await settingsAccounts(who, NOW);
    expect(list.map((a) => [a.platform, a.connected])).toEqual([
      ["instagram", false],
      ["tiktok", true],
    ]);
    expect(list.every((a) => a.read_at === null)).toBe(true);
    expect(list.flatMap((a) => a.rows).every((r) => r.state === "ask")).toBe(true);
  });
});

describe("an account the posting service holds (TASKS-TEDI 144)", () => {
  it("is there to answer for, with nothing to connect and nothing to read", async () => {
    const who = await business("instagram_service", "facebook_service");
    const list = await settingsAccounts(who, NOW);
    expect(list.map((a) => [a.platform, a.connected, a.posting])).toEqual([
      ["instagram", false, true],
      ["facebook", false, true],
    ]);
    // "Done" is the owner's word: no platform is asked.
    const ig = platform({ instagram: {} });
    expect(await doneSetting(who, "ig_public", { reader: ig.reader, now: NOW })).toBe("right");
    expect(ig.asked).toEqual([]);
  });

  it("is read as before where the business has its own sign-in too", async () => {
    const who = await business("instagram_publish", "instagram_service");
    const [ig] = await settingsAccounts(who, NOW);
    expect(ig).toMatchObject({ platform: "instagram", connected: true });
    expect(ig?.posting).toBeUndefined();
  });
});

describe("checking and answering", () => {
  it("keeps what was read as a fact, and what was said as another, each superseded and kept", async () => {
    const who = await business("tiktok_publish");
    const tt = platform({ tiktok: { public: true, comments: false, remix: false } });
    await checkNow(who, { reader: tt.reader, now: NOW });
    expect(tt.asked[0]?.asked).toBe(true);
    expect(await row(who, "tt_public")).toMatchObject({ state: "right", basis: "seen" });
    expect(await row(who, "tt_comments")).toMatchObject({ state: "change", basis: "seen" });

    await answerSetting(who, "tt_status", "yes", NOW);
    await answerSetting(who, "tt_audience", "no", NOW);
    expect(await row(who, "tt_status")).toMatchObject({ state: "right", basis: "told" });
    expect(await row(who, "tt_audience")).toMatchObject({ state: "change", basis: "told" });
    await askAgain(who, "tt_audience", NOW);
    expect(await row(who, "tt_audience")).toMatchObject({ state: "ask" });

    const told = await readCurrentField(who.profileId, TOLD_KEY);
    expect(told?.source.kind).toBe("owner_input");
    expect(await readFieldHistory(who.profileId, TOLD_KEY)).toHaveLength(3);
    expect((await readCurrentField(who.profileId, SEEN_KEY))?.source.kind).toBe("web_research");
  });

  it("refuses a setting that isn't there, one of an account it doesn't have, and a wrong 'doesn't apply'", async () => {
    const who = await business("tiktok_publish");
    for (const [id, answer] of [
      ["nope", "yes"],
      ["ig_status", "yes"],
      ["tt_status", "none"],
    ] as const) {
      await expect(answerSetting(who, id, answer, NOW)).rejects.toMatchObject({
        code: "unknown_setting",
      });
    }
  });

  it("'Done' believes the platform where it can see, and the owner where it can't", async () => {
    const who = await business("tiktok_publish");
    const tt = platform({ tiktok: { public: true, comments: false, remix: true } });
    const seams = { reader: tt.reader, now: NOW };
    await checkNow(who, seams);
    expect(await doneSetting(who, "tt_comments", seams)).toBe("still");
    expect(await row(who, "tt_comments")).toMatchObject({ state: "change" });
    tt.facts.tiktok = { public: true, comments: true, remix: true };
    expect(await doneSetting(who, "tt_comments", seams)).toBe("right");
    expect(await row(who, "tt_comments")).toMatchObject({ state: "right", basis: "seen" });
    expect(tt.asked.at(-1)?.only).toEqual(["tiktok"]);
    tt.facts.tiktok = null;
    expect(await doneSetting(who, "tt_comments", seams)).toBe("failed");

    const asks = tt.asked.length;
    expect(await doneSetting(who, "tt_status", seams)).toBe("right");
    expect(tt.asked).toHaveLength(asks);
    expect(await row(who, "tt_status")).toMatchObject({ state: "right", basis: "told" });
  });

  it("'Done' on words asks to see new words, then takes the owner's yes for them", async () => {
    const who = await business("meta_publish");
    const fb = platform({ facebook: { category: "Local business" } });
    const seams = { reader: fb.reader, now: NOW };
    await checkNow(who, seams);
    expect(await doneSetting(who, "fb_category", seams)).toBe("still");
    fb.facts.facebook = { category: "Florist" };
    expect(await doneSetting(who, "fb_category", seams)).toBe("right");
    expect(await row(who, "fb_category")).toMatchObject({ state: "right", shown: "Florist" });
  });

  it("reads a business at most so many times a day, and says when nothing could be read", async () => {
    const who = await business("tiktok_publish");
    const tt = platform({ tiktok: { public: true } });
    for (let i = 0; i < LOOKS_PER_DAY; i += 1) await checkNow(who, { reader: tt.reader, now: NOW });
    await expect(checkNow(who, { reader: tt.reader, now: NOW })).rejects.toMatchObject({
      code: "often",
    });
    expect(tt.asked).toHaveLength(LOOKS_PER_DAY);
    await checkNow(who, { reader: tt.reader, now: later(1) });
    await expect(
      checkNow(who, { reader: platform({}).reader, now: later(1) }),
    ).rejects.toMatchObject({ code: "nothing" });
  });

  it("asks again after a month, and one press says nothing changed", async () => {
    const who = await business("tiktok_publish");
    await answerSetting(who, "tt_status", "yes", NOW);
    expect(await row(who, "tt_status", later(29))).toMatchObject({ stale: false });
    expect(await row(who, "tt_status", later(31))).toMatchObject({ stale: true });
    await sameAsBefore(who, "tiktok", later(31));
    expect(await row(who, "tt_status", later(31))).toMatchObject({ stale: false, state: "right" });
  });
});

describe("the monthly beat", () => {
  it("reads a connected business once a month and never Google by itself", async () => {
    const who = await business("tiktok_publish", "google_business_reviews");
    const idle = await business();
    const tt = platform({ tiktok: { public: true }, google: { verified: true } });
    const run = (now: Date) =>
      runMonthlySettings({
        reader: tt.reader,
        now,
        profileIds: [who.profileId, idle.profileId],
      });
    expect(await run(NOW)).toEqual({ due: 1, read: 1, failed: 0 });
    expect(tt.asked).toHaveLength(1);
    expect(tt.asked[0]?.asked).toBe(false);
    expect(await row(who, "gb_verified")).toMatchObject({ state: "ask" });
    expect(await run(later(29))).toEqual({ due: 0, read: 0, failed: 0 });
    expect(await run(later(31))).toMatchObject({ read: 1 });
  });

  it("one business failing is counted and doesn't stop the run", async () => {
    const who = await business("tiktok_publish");
    const reader: SettingsReader = async () => {
      throw new Error("down");
    };
    expect(await runMonthlySettings({ reader, now: NOW, profileIds: [who.profileId] })).toEqual({
      due: 1,
      read: 0,
      failed: 1,
    });
  });

  it("is due by the oldest account of ours, and a failed read waits a week", () => {
    const at = (platform: SettingPlatform, days: number): SeenAccount => ({
      platform,
      handle: null,
      url: null,
      at: later(-days).toISOString(),
      facts: {},
    });
    const seen = (accounts: SeenAccount[], checked: number) => ({
      label_raw: "",
      accounts,
      failed: [],
      looks: { day: "", n: 0 },
      checked_at: later(-checked).toISOString(),
    });
    expect(dueForMonth(null, NOW)).toBe(true);
    expect(dueForMonth(seen([at("tiktok", 31), at("facebook", 10)], 10), NOW)).toBe(true);
    expect(dueForMonth(seen([at("tiktok", 10), at("google", 90)], 10), NOW)).toBe(false);
    expect(dueForMonth(seen([], 2), NOW)).toBe(false);
    expect(dueForMonth(seen([], 8), NOW)).toBe(true);
  });
});
