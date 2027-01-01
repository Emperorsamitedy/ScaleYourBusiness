// The creative studio's words, pure — counted from what the API returned,
// never invented. Tested in studio-view.test.ts.
//
// L-3c (TASKS-LANGUAGES.md): the words are the "studio" catalogue through
// an optional translator, English by default from messages/en.json, so
// English says exactly what it always said; dates and counts in the
// reader's locale. An ad's page name, hook and offer are content, shown
// as they are.

import { knowEnglish } from "../../lib/i18n/english";
import studioNiche from "../../lib/i18n/english/studio.niche.json";
import studioVideoRefusal from "../../lib/i18n/english/studio.video.refusal.json";
import { dayMonth } from "../../lib/i18n/format";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import { readStored } from "../../lib/i18n/stored";
import type { Tr } from "../../lib/i18n/tr";
import { englishTr } from "../../lib/i18n/tr";
import type { MarketMovingView, MarketSeen } from "../../lib/research/market";
import type { MarketDirection } from "../../lib/research/market-rules";
import { num } from "../sheet/num";

knowEnglish(studioNiche, studioVideoRefusal);

const EN = (): Tr => englishTr("studio");

/** D110: what a link from /content opens the studio with: a subject, the calendar slot it is for, a trend. */
export function studioLink(search: string): {
  about: string;
  slot: string | null;
  trend: boolean;
} {
  const q = new URLSearchParams(search);
  return {
    about: q.get("about")?.slice(0, 160) ?? "",
    slot: q.get("slot"),
    trend: q.get("trend") === "1",
  };
}

/** D110: the day of the slot the studio was opened for, in a sentence ("28 December"). */
export function slotDay(date: string, locale: AppLocale = "en"): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(intlTag(locale), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

/** The /content side of it: the studio opened for one of the calendar's video slots. */
export function slotLink(slot: { id: string; focus: string; angle?: string | undefined }): string {
  const q = new URLSearchParams({ slot: slot.id, about: slot.focus });
  if (slot.angle === "trend_bridge") q.set("trend", "1");
  return `/studio?${q}`;
}

/** "142 days · LIVE" / "8 days · STOPPED". `word` is the state; its words are `running.live`/`running.stopped`. */
export function runningWords(
  g: { running_days: number; active: boolean },
  tr: Tr = EN(),
): {
  days: string;
  word: "LIVE" | "STOPPED";
} {
  return {
    days: tr("running.days", { count: g.running_days }),
    word: g.active ? "LIVE" : "STOPPED",
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "26 Oct", in UTC so server and browser agree. */
export function dayText(iso: string, locale: AppLocale = "en"): string {
  const d = new Date(iso);
  if (locale !== "en") return dayMonth(d.toISOString().slice(0, 10), locale);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "26 Oct, 14:05 UTC" — when a fresh read becomes allowed. */
export function timeText(iso: string, locale: AppLocale = "en"): string {
  const d = new Date(iso);
  if (locale !== "en") {
    return new Intl.DateTimeFormat(intlTag(locale), {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
      timeZoneName: "short",
    }).format(d);
  }
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${dayText(iso)}, ${hh}:${mm} UTC`;
}

/** A country code as the reader says it: English keeps the code ("IE"), as it always has. */
export function countryText(code: string, locale: AppLocale = "en"): string {
  if (locale === "en") return code;
  try {
    return new Intl.DisplayNames([intlTag(locale)], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A country's name in the reader's language, English included. */
export function countryWord(code: string, locale: AppLocale = "en"): string {
  return new Intl.DisplayNames([intlTag(locale)], { type: "region" }).of(code) ?? code;
}

/** TASKS-TEDI 160: what is moving, by direction, in the order it is shown; an empty one is left out. */
export function movingGroups(
  items: readonly MarketSeen[],
): { direction: MarketDirection; items: MarketSeen[] }[] {
  return (["rising", "fading", "seen"] as const)
    .map((direction) => ({ direction, items: items.filter((i) => i.direction === direction) }))
    .filter((g) => g.items.length > 0);
}

/**
 * What "Use this" was pressed on, as the list has it now: a newer read gives the
 * same thing another id. Null when the list no longer has it, or it fades.
 */
export function stillMoving(
  items: readonly MarketSeen[],
  picked: Pick<MarketSeen, "id" | "name"> | null,
): MarketSeen | null {
  if (!picked) return null;
  const left = items.filter((i) => i.direction !== "fading");
  const plain = (s: string) =>
    s
      .normalize("NFKD")
      .replace(/\p{M}+/gu, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
      .toLowerCase();
  const name = plain(picked.name);
  return left.find((i) => i.id === picked.id) ?? left.find((i) => plain(i.name) === name) ?? null;
}

/** The one sentence over the list: nothing looked for, nothing found, nothing new, nothing for the trade, or what it is. */
export function movingNote(
  m: Pick<MarketMovingView, "read_at" | "items" | "nothing_new">,
): "first" | "nothing" | "older" | "general" | "found" {
  if (m.read_at === null) return "first";
  if (m.items.length === 0) return "nothing";
  if (m.nothing_new) return "older";
  return m.items.some((i) => i.scope === "trade") ? "found" : "general";
}

/** A count in the reader's figures (the studio's versions and candidates). */
export function countText(n: number, locale: AppLocale = "en"): string {
  return locale === "en" ? String(n) : num(n, 0, locale);
}

/** Terms as the owner types them: comma-separated, trimmed, at most two. */
export function parseTerms(raw: string): string[] {
  return raw
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 2);
}

/** What a citation's kind is called on screen (English; the catalogue's `source.<kind>`). */
export const SOURCE_WORD: Readonly<Record<string, string>> = {
  fact: "Your profile",
  finding: "Diagnosis",
  voice: "Your words",
  post: "Your post",
  competitor: "Competitor",
  ad: "Ad from your trade",
  market: "Seen in your market",
  trend: "Trend",
};

/** A citation's kind in the reader's language; an unknown kind shows as its code. */
export function sourceWord(kind: string, tr: Tr = EN()): string {
  return kind in SOURCE_WORD ? tr(`source.${kind}`) : kind;
}

/**
 * What a line rests on, like a footnote: each kind of source once, with the
 * numbers its sources have in the brief's own list ("Your profile (1, 17), Diagnosis (41)").
 */
export function citedWords(
  cites: readonly { id: string; kind: string }[],
  sources: readonly { id: string }[],
  tr: Tr = EN(),
  locale: AppLocale = "en",
): string {
  const comma = locale === "zh-Hans" ? "、" : ", ";
  const kinds = new Map<string, string[]>();
  for (const c of cites) {
    const at = sources.findIndex((s) => s.id === c.id);
    const numbers = kinds.get(c.kind) ?? [];
    const number = at === -1 ? null : countText(at + 1, locale);
    if (number !== null && !numbers.includes(number)) numbers.push(number);
    kinds.set(c.kind, numbers);
  }
  return [...kinds]
    .map(([kind, numbers]) => {
      const source = sourceWord(kind, tr);
      return numbers.length > 0
        ? tr("source.cited", { source, numbers: numbers.join(comma) })
        : source;
    })
    .join(comma);
}

/** One of the Ad Library's always-shown caveats in the reader's language; a line it doesn't know as it is. */
export function caveatWord(line: string, tr: Tr = EN()): string {
  return readStored(line, "studio.niche.caveat", (k, v) => tr(`niche.caveat.${k}`, v));
}

/** Why the Ad Library wasn't read, in the reader's language; a sentence it doesn't know as it is. */
export function nicheWhy(line: string, tr: Tr = EN()): string {
  return readStored(line, "studio.niche.why", (k, v) => tr(`niche.why.${k}`, v));
}

/** Why AI video isn't offered for a shot list, or what a clip waits for, in the reader's language. */
export function videoWhy(line: string, tr: Tr = EN(), locale: AppLocale = "en"): string {
  return readStored(
    line,
    "studio.video.refusal",
    (k, v) => tr(`video.refusal.${k}`, v),
    (name, raw) =>
      name === "day" && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? dayText(`${raw}T00:00:00Z`, locale) : raw,
  );
}

/** What an ad's format is called on screen (English; the catalogue's `format.<code>`). */
export const FORMAT_WORD: Readonly<Record<string, string>> = {
  video: "Video",
  image: "Image",
  multi: "Cards or versions",
};

/** An ad's format in the reader's language; an unknown format shows as its code. */
export function formatWord(format: string, tr: Tr = EN()): string {
  return format in FORMAT_WORD ? tr(`format.${format}`) : format;
}

/** The outcome of a research click, in a sentence. `why` is the server's own words, read in the reader's language. */
export function researchNotice(
  r: { status: string; why: string | null; fresh: boolean },
  tr: Tr = EN(),
): string {
  if (r.status === "read") {
    return r.fresh ? tr("notice.readNow") : tr("notice.stillFresh");
  }
  return r.why === null ? tr("error.generic") : nicheWhy(r.why, tr);
}

/* ── P6-03: AI video, three candidates per brief ── */

/** What the studio is told about AI video's setup (lib/content/generation GenerationSetupView). */
export interface StudioVideoSetup {
  available: boolean;
}

/**
 * Pure: the shot lists the AI video card lists. While AI video is off nothing
 * can be asked for, so only one whose clips are already being made is left.
 */
export function videoTargets<T extends { making_generation_id: string | null }>(
  targets: readonly T[],
  setup: StudioVideoSetup,
): T[] {
  return targets.filter((t) => setup.available || t.making_generation_id !== null);
}

/** The line that says AI video can't run here, or null when it can. What is missing is ours to fix, so it isn't named. */
export function videoSetupLine(setup: StudioVideoSetup, tr: Tr = EN()): string | null {
  return setup.available ? null : tr("video.off");
}

/** The candidate states the screen has words for (the catalogue's `video.state.<code>`). */
export const CANDIDATE_STATES = ["generating", "ready", "failed", "chosen", "not_chosen"] as const;

/** A candidate's state in the reader's language; an unknown state shows as its code. */
export function candidateStateWord(status: string, tr: Tr = EN()): string {
  return (CANDIDATE_STATES as readonly string[]).includes(status)
    ? tr(`video.state.${status}`)
    : status;
}

/** Pure: may this candidate be picked? Only a ready one with its file, while its set has no pick. */
export function canPick(
  set: { chosen_id: string | null },
  candidate: { status: string; url: string | null },
): boolean {
  return set.chosen_id === null && candidate.status === "ready" && candidate.url !== null;
}

/**
 * P6-03 (the owner's decision of 2026-11-09): a set is submitted and
 * collected in the background. While one is being made the studio asks
 * the server to collect every `every_ms`, at most `max_polls` times (an
 * hour), then says it is still being made and stops asking.
 */
export const VIDEO_POLL = { every_ms: 15_000, max_polls: 240 } as const;

/** Pure: is any set still being made? */
export function anyMaking(sets: readonly { status: string }[]): boolean {
  return sets.some((s) => s.status === "generating");
}

/** Pure: a set's progress — how many of its candidates have arrived. */
export function setProgress(set: { ready: number; candidates: readonly unknown[] }): {
  ready: number;
  total: number;
} {
  return { ready: set.ready, total: set.candidates.length };
}

/** Pure: the rows that belong to one brief, in the order the server sent them. */
export function forBrief<T extends { brief_id: string | null }>(
  rows: readonly T[],
  briefId: string,
): T[] {
  return rows.filter((r) => r.brief_id === briefId);
}
