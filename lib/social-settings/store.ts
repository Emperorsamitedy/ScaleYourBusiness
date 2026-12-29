// The account settings of one business: what its connections showed, what the
// owner said, and the card made of both (task 123 of TASKS-TEDI,
// specs/account-settings-v1.md).
//
// Two facts, each superseded by the next one and kept (rules 2 and 3):
//   presence.settings_seen   what the connections showed, with the day
//   presence.settings_told   what the owner said, setting by setting
// Nothing is written to a platform: ScaleX says what to change and where to
// tap, and the owner changes it.

import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import { withAdvisoryLock } from "../../db/advisory-lock";
import { businessProfiles, connections } from "../../db/schema";
import { countryCode } from "../core/country";
import { createField } from "../core/field";
import { enumCode } from "../core/enum-value";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { logSafeError } from "../core/log-safe";
import { ownerConfidence } from "../intake/basis";
import { readKnown } from "../own-pages/store";
import { readCurrentField, writeField } from "../profile/field-store";
import { RESEARCH_CONFIDENCE } from "../research/competitor";
import { socialInputs } from "../research/social-check";
import type { Setting } from "./data";
import { SETTING_PLATFORM_NAME, isSettingPlatform, settingById } from "./data";
import type { SettingsReader } from "./read";
import { liveSettingsReader } from "./read";
import type { AccountGiven, BusinessKnown, SeenAccount, Told } from "./rules";
import { MONTH_MS, accountsView } from "./rules";
import type { DoneOutcome, SettingAnswer, SettingPlatform, SettingsAccount } from "./types";

export const SEEN_KEY = "presence.settings_seen";
export const TOLD_KEY = "presence.settings_told";
/** Reads one business may cause in a day, "Done" and "Check now" together. */
export const LOOKS_PER_DAY = 20;
/** Businesses the daily beat reads again at most. */
export const MONTHLY_PER_RUN = 40;

export interface SettingsSeen {
  label_raw: string;
  accounts: SeenAccount[];
  /** Platforms whose last read gave nothing back. */
  failed: SettingPlatform[];
  looks: { day: string; n: number };
  checked_at: string;
}
export interface SettingsTold {
  label_raw: string;
  answers: Record<string, Told>;
}

export type SettingsProblem = "running" | "often" | "nothing" | "unknown_setting";
export class SettingsError extends Error {
  constructor(readonly code: SettingsProblem) {
    super(code);
  }
}

interface Who {
  accountId: string;
  profileId: string;
}
export interface Seams {
  reader?: SettingsReader;
  now?: Date;
}

const value = async <T>(profileId: string, key: string): Promise<T | null> => {
  const f = await readCurrentField<T>(profileId, key);
  return f?.status === "answered" ? f.value : null;
};

interface Loaded {
  biz: BusinessKnown;
  accounts: AccountGiven[];
  seen: SettingsSeen | null;
  told: Record<string, Told>;
}

async function load({ accountId, profileId }: Who): Promise<Loaded> {
  const [known, inputs, type, seen, told] = await Promise.all([
    readKnown(accountId, profileId),
    socialInputs(profileId),
    readCurrentField<unknown>(profileId, "presence.type"),
    value<SettingsSeen>(profileId, SEEN_KEY),
    value<SettingsTold>(profileId, TOLD_KEY),
  ]);
  const accounts = new Map<SettingPlatform, AccountGiven>();
  // The posting service posts there but shows no settings: those are the owner's to answer.
  const posting = (p: SettingPlatform) => p !== "youtube" && known.posting_only.includes(p);
  const read = (p: SettingPlatform) =>
    p !== "youtube" && known.connected.includes(p) && !posting(p);
  const live = (p: SettingPlatform) =>
    read(p) ||
    // Meta's one sign-in holds the Instagram account beside the Page.
    (p === "instagram" &&
      read("facebook") &&
      (seen?.accounts.some((a) => a.platform === "instagram") ?? false));
  for (const p of ["instagram", "facebook", "tiktok", "google"] as const) {
    if (!live(p)) {
      if (posting(p)) {
        accounts.set(p, {
          platform: p,
          handle: null,
          url: null,
          connected: false,
          posting: true,
          seen: null,
          failed: false,
        });
      }
      continue;
    }
    const s = seen?.accounts.find((a) => a.platform === p) ?? null;
    accounts.set(p, {
      platform: p,
      handle: s?.handle ?? null,
      url: s?.url ?? null,
      connected: true,
      seen: s,
      failed: seen?.failed.includes(p) ?? false,
    });
  }
  const add = (platform: string, handle: string | null, url: string) => {
    if (!isSettingPlatform(platform)) return;
    const held = accounts.get(platform);
    if (held) {
      held.handle ??= handle;
      held.url ??= url;
      return;
    }
    accounts.set(platform, { platform, handle, url, connected: false, seen: null, failed: false });
  };
  // Only pages the owner said yes to, or wrote down themselves.
  for (const p of known.pages)
    if (p.state === "confirmed") add(p.platform, p.handle ?? p.name, p.url);
  for (const p of inputs.given) add(p.platform, p.handle, p.url);
  return {
    biz: {
      town: known.town,
      country: known.country === null ? null : countryCode(known.country),
      online_only: enumCode(type?.value) === "online_only",
    },
    accounts: [...accounts.values()],
    seen,
    told: told?.answers ?? {},
  };
}

const viewOf = (l: Loaded, now: Date): SettingsAccount[] =>
  accountsView(l.accounts, l.told, l.biz, now);

/** The accounts as the card shows them. Asks no platform anything. */
export async function settingsAccounts(
  who: Who,
  now: Date = new Date(),
): Promise<SettingsAccount[]> {
  return viewOf(await load(who), now);
}

const locked = <T>(profileId: string, run: () => Promise<T>): Promise<T> =>
  withAdvisoryLock(`account-settings:${profileId}`, run, () => {
    throw new SettingsError("running");
  });

async function saveSeen(profileId: string, seen: SettingsSeen, at: string): Promise<void> {
  await writeField(
    profileId,
    createField<SettingsSeen>({
      id: fieldId(SEEN_KEY),
      value: seen,
      status: "answered",
      confidence: RESEARCH_CONFIDENCE,
      source: {
        kind: "web_research",
        researched_url: seen.accounts.find((a) => a.url)?.url ?? "https://business.google.com/",
      },
      observed_at: isoDateTime(at),
      recorded_at: isoDateTime(at),
    }),
  );
}

async function saveTold(profileId: string, answers: Record<string, Told>, at: string) {
  const n = Object.keys(answers).length;
  await writeField(
    profileId,
    createField<SettingsTold>({
      id: fieldId(TOLD_KEY),
      value: { label_raw: `${n} account settings answered`, answers },
      status: "answered",
      confidence: ownerConfidence("answered"),
      source: { kind: "owner_input" },
      observed_at: isoDateTime(at),
      recorded_at: isoDateTime(at),
    }),
  );
}

/** Read what the connections show now. Under the caller's lock. */
async function look(
  who: Who,
  { reader = liveSettingsReader, now = new Date() }: Seams,
  opts: { only?: readonly SettingPlatform[]; asked: boolean },
): Promise<SettingsSeen> {
  const last = await value<SettingsSeen>(who.profileId, SEEN_KEY);
  const at = now.toISOString();
  const day = at.slice(0, 10);
  const n = last?.looks.day === day ? last.looks.n : 0;
  if (n >= LOOKS_PER_DAY) throw new SettingsError("often");
  const read = await reader({
    accountId: who.accountId,
    now,
    asked: opts.asked,
    ...(opts.only ? { only: opts.only } : {}),
  });
  if (read.accounts.length === 0 && read.failed.length === 0) throw new SettingsError("nothing");
  // What wasn't read this time stands as it was, with its own day.
  const fresh = new Set(read.accounts.map((a) => a.platform));
  const accounts = [
    ...(last?.accounts ?? []).filter((a) => !fresh.has(a.platform)),
    ...read.accounts,
  ];
  const tried = new Set<SettingPlatform>([...fresh, ...read.failed]);
  const seen: SettingsSeen = {
    label_raw: `settings read on ${accounts.map((a) => SETTING_PLATFORM_NAME[a.platform]).join(", ") || "no account"}`,
    accounts,
    failed: [...(last?.failed ?? []).filter((p) => !tried.has(p)), ...read.failed],
    looks: { day, n: n + 1 },
    checked_at: at,
  };
  await saveSeen(who.profileId, seen, at);
  return seen;
}

/** "Check now": the person asked, so the Google listing is read as well. */
export async function checkNow(who: Who, seams: Seams = {}): Promise<void> {
  await locked(who.profileId, () => look(who, seams, { asked: true }));
}

function theSetting(id: unknown): Setting {
  const s = settingById(id);
  if (!s) throw new SettingsError("unknown_setting");
  return s;
}

const rowIn = (accounts: readonly SettingsAccount[], s: Setting) =>
  accounts.find((a) => a.platform === s.platform)?.rows.find((r) => r.id === s.id);

async function tell(who: Who, l: Loaded, s: Setting, answer: SettingAnswer, now: Date) {
  const row = rowIn(viewOf(l, now), s);
  if (!row || (answer === "none" && !s.may_not_apply)) throw new SettingsError("unknown_setting");
  const about =
    s.see.how === "connection" && s.see.answers === "shows" && row.shown !== null
      ? { about: row.shown }
      : {};
  const at = now.toISOString();
  await saveTold(who.profileId, { ...l.told, [s.id]: { answer, at, ...about } }, at);
}

/** The owner's word on one setting. */
export async function answerSetting(
  who: Who,
  id: unknown,
  answer: SettingAnswer,
  now: Date = new Date(),
): Promise<void> {
  const s = theSetting(id);
  await locked(who.profileId, async () => tell(who, await load(who), s, answer, now));
}

/** The owner takes their word back: the setting is a question again. */
export async function askAgain(who: Who, id: unknown, now: Date = new Date()): Promise<void> {
  const s = theSetting(id);
  await locked(who.profileId, async () => {
    const { told } = await load(who);
    if (!told[s.id]) return;
    const rest = Object.fromEntries(Object.entries(told).filter(([k]) => k !== s.id));
    await saveTold(who.profileId, rest, now.toISOString());
  });
}

/**
 * "Done": the setting was changed. Where a connection can see it, the
 * platform is asked and its answer decides; everywhere else the owner's word
 * is kept.
 */
export async function doneSetting(who: Who, id: unknown, seams: Seams = {}): Promise<DoneOutcome> {
  const now = seams.now ?? new Date();
  const s = theSetting(id);
  return locked(who.profileId, async () => {
    const before = await load(who);
    const account = before.accounts.find((a) => a.platform === s.platform);
    if (!account?.connected || s.see.how === "owner") {
      await tell(who, before, s, "yes", now);
      return "right";
    }
    const was = rowIn(viewOf(before, now), s);
    const seen = await look(who, seams, { only: [s.platform], asked: true });
    if (seen.failed.includes(s.platform)) return "failed";
    const after = await load(who);
    const is = rowIn(viewOf(after, now), s);
    if (is?.state === "right") return "right";
    if (is?.state === "change" && is.basis === "seen") return "still";
    // Words the account shows: changed since, or never shown to us at all.
    if (is?.shown != null && is.shown === was?.shown) return "still";
    await tell(who, after, s, "yes", now);
    return "right";
  });
}

/** "Nothing changed": everything the owner said more than a month ago, said again today. */
export async function sameAsBefore(
  who: Who,
  platform: unknown,
  now: Date = new Date(),
): Promise<void> {
  await locked(who.profileId, async () => {
    const l = await load(who);
    const stale = viewOf(l, now)
      .filter((a) => a.platform === platform)
      .flatMap((a) => a.rows.filter((r) => r.stale));
    if (stale.length === 0) return;
    const at = now.toISOString();
    const told = { ...l.told };
    for (const r of stale) {
      const t = told[r.id];
      if (t) told[r.id] = { ...t, at };
    }
    await saveTold(who.profileId, told, at);
  });
}

const MONTHLY_PROVIDERS = ["meta_publish", "instagram_publish", "tiktok_publish"];

export interface MonthlyRun {
  due: number;
  read: number;
  failed: number;
}

/** A read that gave nothing back is tried again after this. */
const AGAIN_MS = 7 * 86_400_000;

/** Pure: whether the daily beat reads this business again. The Google listing is the person's to ask for. */
export function dueForMonth(seen: SettingsSeen | null, now: Date): boolean {
  if (seen === null) return true;
  const since = (at: string) => now.getTime() - Date.parse(at);
  if (since(seen.checked_at) < AGAIN_MS) return false;
  const ours = seen.accounts.filter((a) => a.platform !== "google");
  return ours.length === 0 || ours.some((a) => since(a.at) >= MONTH_MS);
}

/**
 * The daily beat: every business whose posting accounts were last read more
 * than a month ago is read again. Google is left for the person to ask for.
 * One business failing never stops the rest; counts only are reported.
 */
export async function runMonthlySettings(
  opts: Seams & { profileIds?: readonly string[] } = {},
): Promise<MonthlyRun> {
  const now = opts.now ?? new Date();
  const rows = await db
    .selectDistinct({ profileId: businessProfiles.id, accountId: businessProfiles.account_id })
    .from(connections)
    .innerJoin(businessProfiles, eq(businessProfiles.account_id, connections.account_id))
    .where(
      and(
        eq(connections.status, "connected"),
        inArray(connections.provider, MONTHLY_PROVIDERS),
        ...(opts.profileIds ? [inArray(businessProfiles.id, [...opts.profileIds])] : []),
      ),
    );
  const run: MonthlyRun = { due: 0, read: 0, failed: 0 };
  for (const who of rows) {
    if (run.due >= MONTHLY_PER_RUN) break;
    if (!dueForMonth(await value<SettingsSeen>(who.profileId, SEEN_KEY), now)) continue;
    run.due += 1;
    try {
      await locked(who.profileId, () => look(who, { ...opts, now }, { asked: false }));
      run.read += 1;
    } catch (error) {
      if (error instanceof SettingsError) {
        // Nothing could be read, or a person is reading it this moment: not this run's work.
        run.due -= 1;
        continue;
      }
      run.failed += 1;
      console.error(
        JSON.stringify({
          event: "account_settings_read_failed",
          account_id: who.accountId,
          ...logSafeError(error),
        }),
      );
    }
  }
  return run;
}
