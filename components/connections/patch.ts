// Connections — the words the list of platforms prints, pure so they are tested
// (the owner's Connections design, 2026-10-17). Every line is read off the
// API: what a source gives is the scope registry's own "why" (SCOPE_GUIDE),
// trimmed to its subject; the headline counts the platforms that are
// connected and working, and says so the moment anything can write (P3-20h).
//
// L-3d: the headline's words are the "connections" catalogue and the
// last-read time is the reader's writing; English, the default, is what
// these always printed.

import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { englishTr } from "../../lib/i18n/tr";
import type { PostingCard } from "../../lib/execution/posting-service-login";
import { serviceStands, serviceStatus } from "./posting";

export interface GuideLine {
  why: string;
  only_in_guide?: true;
}

/** "Your orders, which is where…" → "your orders"; joined for the row. */
export function gives(guide: readonly GuideLine[]): string {
  const parts: string[] = [];
  for (const g of guide) {
    if (g.only_in_guide) continue;
    const head = (g.why.split(/[,.]/)[0] ?? "").trim();
    if (head === "") continue;
    const word = parts.length === 0 ? head : head.charAt(0).toLowerCase() + head.slice(1);
    if (!parts.some((p) => p.toLowerCase() === word.toLowerCase())) parts.push(word);
  }
  return parts.join(", ");
}

export interface CountedConnection {
  status: "connected" | "paused" | "failed" | "disconnected";
}

export interface WriteConnection extends CountedConnection {
  label: string;
  provider?: string;
  /** Given before the consent covered all it does now. */
  earlier_consent?: boolean | null;
}

/**
 * I-45a: Google's one Business Profile permission was once given for reading
 * only. Held under that wording it changes nothing (lib/google-business/consent
 * refuses it), so it is said as what it is. Given under today's, it also posts
 * the replies and hours the owner approves.
 */
const readsOnly = (c: WriteConnection): boolean =>
  c.provider === "google_business_reviews" && c.earlier_consent === true;

/** Sentences side by side: a space, except in Chinese. */
export function joinSentences(parts: readonly string[], locale: AppLocale = "en"): string {
  return parts.filter((p) => p !== "").join(locale === "zh-Hans" ? "" : " ");
}

/** A label list: "A and B" in English, as the screen always said; the language's own list elsewhere. */
export function labelList(labels: readonly string[], locale: AppLocale = "en"): string {
  if (locale === "en" && labels.length < 3) return labels.join(" and ");
  return new Intl.ListFormat(intlTag(locale), { type: "conjunction" }).format(labels);
}

/** The screen's one line: how much is connected, and what may be changed. */
export function headline(
  /** The rows of the list: each platform once, whichever way it is connected. */
  rows: readonly { held: boolean; broken: boolean; reading?: boolean }[],
  /** null when the write side couldn't be read — then the line doesn't guess. */
  writes: readonly WriteConnection[] | null,
  tr: Tr = englishTr("connections"),
  locale: AppLocale = "en",
): string {
  // One with only its permission to change things isn't connected yet: nothing of it is read.
  const connected = rows.filter((r) => r.held && !r.broken && r.reading !== false).length;
  const broken = rows.filter((r) => r.broken).length;
  const parts: string[] = [
    connected > 0 ? tr("headline.connected", { count: connected }) : "",
    broken > 0 ? tr("headline.broken", { count: broken }) : "",
    connected + broken === 0 ? tr("headline.none") : "",
  ];
  if (writes === null) return joinSentences([...parts, tr("headline.writesUnknown")], locale);
  // Any permission still on record counts, working or not: the token is held.
  const held = writes.filter((c) => c.status !== "disconnected");
  const reading = held.filter(readsOnly);
  const writing = held.filter((c) => !readsOnly(c));
  const names = (cs: readonly WriteConnection[]) =>
    // One platform can be held twice, by the business's own sign-in and the posting service's.
    labelList([...new Set(cs.map((c) => c.label))], locale);
  if (writing.length > 0) parts.push(tr("headline.canWrite", { labels: names(writing) }));
  else if (reading.length === 0) parts.push(tr("headline.nothingWritten"));
  if (reading.length > 0) parts.push(tr("headline.readOnly", { labels: names(reading) }));
  return joinSentences(parts, locale);
}

/** Social media, and everything else (TASKS-TEDI 21). */
export type PlatformGroup = "social" | "other";

/** The three social platforms an owner looks for by name, each with its own row (TASKS-TEDI 92). */
export type SocialPlatform = "facebook" | "instagram" | "tiktok";

export interface SocialRow {
  id: SocialPlatform;
  /** The platform's own name, the same in every language. */
  label: string;
  /** The connection that holds it, or would: Meta's one covers a Page and its Instagram. */
  via:
    | "meta_publish"
    | "instagram"
    | "tiktok"
    | "instagram_service"
    | "facebook_service"
    | "tiktok_service";
  /** Null when it isn't connected. */
  status: CountedConnection["status"] | null;
  /** Meta's connection and the posting service's read how a post did (lib/content/insights.ts). */
  reads: boolean;
  /** False when this app can't offer it yet: nothing to press. */
  available: boolean;
}

/** Pure: where Facebook, Instagram and TikTok stand, and which connection each one opens. */
export function socialRows(held: {
  /** The Meta publishing connection still on record, if any. */
  meta: CountedConnection["status"] | null;
  /** That connection's Page has its Instagram account with it. */
  metaHasInstagram: boolean;
  /** Instagram's own sign-in; null while it is unknown. */
  instagram: { configured: boolean; status: CountedConnection["status"] | null } | null;
  /** TikTok posting; null while it is unknown. */
  tiktok: { configured: boolean; status: CountedConnection["status"] | null } | null;
  /** The posting service's own; null or absent where this server hasn't got it. */
  service?: Readonly<Record<PostingCard["platform"], PostingCard | null>> | null;
}): SocialRow[] {
  const on = (s: CountedConnection["status"] | null) => (s === "disconnected" ? null : s);
  const meta = on(held.meta);
  const own = on(held.instagram?.status ?? null);
  const tiktok = on(held.tiktok?.status ?? null);
  const throughMeta =
    own === null &&
    ((meta !== null && held.metaHasInstagram) || held.instagram?.configured === false);
  const service = (
    card: PostingCard | null,
    ownHeld: boolean,
    via: "instagram_service" | "facebook_service" | "tiktok_service",
  ): Pick<SocialRow, "via" | "status" | "reads" | "available"> | null =>
    card !== null && serviceStands(card, ownHeld)
      ? { via, status: serviceStatus(card), reads: true, available: true }
      : null;
  return [
    {
      id: "instagram",
      label: "Instagram",
      via: throughMeta ? "meta_publish" : "instagram",
      status: throughMeta ? (held.metaHasInstagram ? meta : null) : own,
      reads: throughMeta,
      available: true,
      ...service(
        held.service?.instagram ?? null,
        own !== null || (meta !== null && held.metaHasInstagram),
        "instagram_service",
      ),
    },
    {
      id: "facebook",
      label: "Facebook",
      via: "meta_publish",
      status: meta,
      reads: true,
      available: true,
      ...service(held.service?.facebook ?? null, meta !== null, "facebook_service"),
    },
    {
      id: "tiktok",
      label: "TikTok",
      via: "tiktok",
      status: tiktok,
      reads: false,
      available: tiktok !== null || held.tiktok?.configured !== false,
      ...service(held.service?.tiktok ?? null, tiktok !== null, "tiktok_service"),
    },
  ];
}

/** Pure: Facebook, Instagram and TikTok are social media, whatever the permission; the rest is not. */
export function platformGroup(id: string): PlatformGroup {
  return /^(meta|facebook|instagram|tiktok)(_|$)/.test(id) ? "social" : "other";
}

/** How many platforms stand under "Best to connect first". */
export const START_WITH = 3;

/**
 * Pure: the list's three parts (TASKS-TEDI 116 to 119). What is connected, with
 * what must be put right first; the few worth connecting first; everything
 * else, with what can't be connected yet at the end. Each part in the order of
 * `first` (lib/connectors/first.ts); a platform it doesn't name keeps its place
 * after those it does.
 */
export function listParts<
  T extends { id: string; held: boolean; broken: boolean; available: boolean },
>(rows: readonly T[], first: readonly string[]): { connected: T[]; start: T[]; more: T[] } {
  const place = (r: T) => {
    const i = first.indexOf(r.id);
    return i < 0 ? first.length : i;
  };
  const ordered = [...rows].sort((a, b) => place(a) - place(b));
  const held = ordered.filter((r) => r.held);
  const open = ordered.filter((r) => !r.held && r.available);
  return {
    connected: [...held.filter((r) => r.broken), ...held.filter((r) => !r.broken)],
    start: open.slice(0, START_WITH),
    more: [...open.slice(START_WITH), ...ordered.filter((r) => !r.held && !r.available)],
  };
}

/**
 * Square's own key opens the whole account and can't be limited, and ScaleX
 * takes only keys that read (rule 9): walking an owner to it would end in a
 * refusal. Its sign-in is the only way there is.
 */
export const keyOnlyRefused = (id: string): boolean => id === "square";

/** Whether a platform a key reads can be connected here now. */
export const canConnect = (id: string, oneButton: boolean): boolean =>
  oneButton || !keyOnlyRefused(id);

/** Postgres prints "2026-10-17 15:20:35.26+00"; make it ISO before parsing. */
export function parseTs(s: string): number {
  const iso = s
    .trim()
    .replace(" ", "T")
    .replace(/([+-]\d\d)$/, "$1:00");
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? Date.parse(s) : ms;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:00" today, "9 Oct" before, "-" never — in the reader's writing outside English. */
export function lastRead(iso: string | null, now: number, locale: AppLocale = "en"): string {
  if (iso === null) return "-";
  const ms = parseTs(iso);
  if (Number.isNaN(ms)) return "-";
  const d = new Date(ms);
  const today = new Date(now).toDateString() === d.toDateString();
  if (locale !== "en") {
    return d.toLocaleString(
      intlTag(locale),
      today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" },
    );
  }
  if (today) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return `${d.getDate()} ${MONTHS[d.getMonth()] ?? ""}`;
}
