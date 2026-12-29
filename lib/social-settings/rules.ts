// Which settings are right, which to change and which only the owner can
// answer (task 123 of TASKS-TEDI). Pure: no request, no database, no model.
//
// A setting is judged on what the platform's own answer said, never on what
// it left out: a field that didn't come back is a question for the owner,
// not a gap (rule 5). Nothing here is a score, and nothing says how many
// people a setting would bring.

import { fold, holdsTown, townNames } from "../own-pages/town";
import { publicHolidays, shiftDays } from "../signals/holidays";
import type { Setting } from "./data";
import { SOURCES, settingsOf } from "./data";
import type {
  SettingAnswer,
  SettingPlatform,
  SettingRow,
  SettingState,
  SettingsAccount,
} from "./types";
import { SETTING_PLATFORMS } from "./types";

const DAY_MS = 86_400_000;
/** Everything is looked at again after this. */
export const MONTH_MS = 30 * DAY_MS;
/** How far ahead a public holiday asks for its own hours. */
export const HOLIDAY_DAYS = 45;

/** What a connection's answer said. A field it left out is undefined, never a no. */
export interface Facts {
  /** Only a professional account can be connected, and that is always public. */
  professional?: true;
  name?: string;
  bio?: string;
  published?: boolean;
  category?: string;
  place?: boolean;
  about?: boolean;
  username?: boolean;
  public?: boolean;
  comments?: boolean;
  remix?: boolean;
  verified?: boolean;
  open?: boolean;
  hours?: boolean;
  /** Days with hours of their own, YYYY-MM-DD. */
  special?: string[];
  phone?: boolean;
  website?: boolean;
}

export interface SeenAccount {
  platform: SettingPlatform;
  handle: string | null;
  url: string | null;
  at: string;
  facts: Facts;
}

/** The owner's word on one setting. */
export interface Told {
  answer: SettingAnswer;
  at: string;
  /** The words it was said about, when the connection showed some. */
  about?: string;
}

export interface BusinessKnown {
  town: string | null;
  country: string | null;
  /** The business says it works online only. */
  online_only: boolean;
}

export interface Judgement {
  state: "right" | "change" | "ask";
  shown?: string;
}

const yes = (v: boolean | undefined): Judgement =>
  v === undefined ? { state: "ask" } : { state: v ? "right" : "change" };
const words = (v: string | undefined): Judgement =>
  v === undefined
    ? { state: "ask" }
    : v.trim() === ""
      ? { state: "change" }
      : { state: "ask", shown: v.trim() };

/** Facebook's own example of a category that says too little. */
const TOO_WIDE = new Set(["local business"]);

/** Pure: what the connection's answer says about one setting. */
export function judge(id: string, f: Facts, biz: BusinessKnown, now: Date): Judgement {
  switch (id) {
    case "ig_public":
    case "ig_professional":
      return yes(f.professional);
    case "ig_name":
      return words(f.name);
    case "ig_bio":
      return words(f.bio);
    case "ig_place": {
      if (f.bio === undefined) return { state: "ask" };
      if (f.bio.trim() === "") return { state: "change" };
      if (biz.town === null) return { state: "ask", shown: f.bio.trim() };
      return yes(holdsTown(`${f.bio} ${f.name ?? ""}`, townNames(biz.town)));
    }
    case "fb_published":
      return yes(f.published);
    case "fb_category":
      return f.category !== undefined && TOO_WIDE.has(fold(f.category))
        ? { state: "change", shown: f.category }
        : words(f.category);
    case "fb_place":
    case "gb_place":
      return yes(f.place);
    case "fb_about":
    case "gb_about":
      return yes(f.about);
    case "fb_username":
      return yes(f.username);
    case "tt_public":
      return yes(f.public);
    case "tt_comments":
      return yes(f.comments);
    case "tt_remix":
      return yes(f.remix);
    case "gb_verified":
      return yes(f.verified);
    case "gb_open":
      return yes(f.open);
    case "gb_category":
      return words(f.category);
    case "gb_hours":
      return yes(f.hours);
    case "gb_special": {
      if (f.special === undefined) return { state: "ask" };
      const next = nextHoliday(biz.country, now);
      if (next === undefined) return { state: "ask" };
      if (next === null) return { state: "right" };
      return { state: f.special.includes(next) ? "right" : "change", shown: next };
    }
    case "gb_contact":
      return yes(f.phone === undefined ? undefined : f.phone && f.website === true);
    default:
      return { state: "ask" };
  }
}

/** Pure: the next public holiday in the weeks ahead; null when none falls there, undefined when the country has no calendar here. */
export function nextHoliday(country: string | null, now: Date): string | null | undefined {
  const today = now.toISOString().slice(0, 10);
  const a = publicHolidays(country, today, shiftDays(today, HOLIDAY_DAYS));
  return a.covered ? (a.holidays[0]?.date ?? null) : undefined;
}

/** Pure: the settings this business's account has: one without a place isn't asked for an address. */
export const settingsFor = (platform: SettingPlatform, biz: BusinessKnown): Setting[] =>
  settingsOf(platform).filter((s) => !(s.needs_place && biz.online_only));

/**
 * Pure: one setting's row. What the platform's answer settles, stands. The
 * owner's word stands for the rest, and for words the account shows only as
 * long as the account still shows them. "Doesn't apply" is always theirs.
 */
export function rowOf(
  setting: Setting,
  seen: SeenAccount | null,
  told: Told | undefined,
  biz: BusinessKnown,
  now: Date,
): SettingRow {
  const j: Judgement = seen ? judge(setting.id, seen.facts, biz, now) : { state: "ask" };
  const base = {
    id: setting.id,
    shown: j.shown ?? null,
    may_not_apply: setting.may_not_apply === true,
    source: setting.sources.map((id) => SOURCES[id]).find((s) => s?.verified)?.url ?? null,
  };
  const old = (at: string) => now.getTime() - Date.parse(at) >= MONTH_MS;
  const row = (
    state: SettingState,
    basis: SettingRow["basis"],
    at: string | null,
    stale = false,
  ) => ({ ...base, state, basis, at, stale });
  if (told?.answer === "none" && setting.may_not_apply && j.state !== "right") {
    return row("none", "told", told.at, old(told.at));
  }
  if (seen && j.state !== "ask") return row(j.state, "seen", seen.at);
  const about =
    setting.see.how === "connection" && setting.see.answers === "shows" ? j.shown : undefined;
  if (told && told.answer !== "none" && (about === undefined || told.about === about)) {
    return told.answer === "yes"
      ? row("right", "told", told.at, old(told.at))
      : row("change", "told", told.at);
  }
  return row("ask", null, null);
}

const ORDER: readonly SettingState[] = ["change", "ask", "right", "none"];

export interface AccountGiven {
  platform: SettingPlatform;
  handle: string | null;
  url: string | null;
  connected: boolean;
  /** Connected for posting only: nothing of it can be read, and there is nothing to connect. */
  posting?: boolean;
  seen: SeenAccount | null;
  failed: boolean;
}

/** Pure: the accounts with their rows: what to change first, then what to answer. */
export function accountsView(
  given: readonly AccountGiven[],
  told: Readonly<Record<string, Told>>,
  biz: BusinessKnown,
  now: Date,
): SettingsAccount[] {
  return [...given]
    .sort((a, b) => SETTING_PLATFORMS.indexOf(a.platform) - SETTING_PLATFORMS.indexOf(b.platform))
    .map(({ seen, ...a }) => ({
      ...a,
      read_at: seen?.at ?? null,
      rows: settingsFor(a.platform, biz)
        .map((s) => rowOf(s, seen, told[s.id], biz, now))
        .sort((x, y) => ORDER.indexOf(x.state) - ORDER.indexOf(y.state)),
    }));
}

/** Pure: how many are right, to change and to answer. Counts, never a score. */
export function countsOf(a: Pick<SettingsAccount, "rows">): Record<SettingState, number> {
  const n = { right: 0, change: 0, ask: 0, none: 0 };
  for (const r of a.rows) n[r.state] += 1;
  return n;
}
