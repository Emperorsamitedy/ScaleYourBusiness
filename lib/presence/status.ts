// Presence: the "open now" line, filled in when a page is served. Pure.
//
// The approved page carries an empty <p class="now" data-now="…"> holding its
// own week (the parsed schedule the owner approved), the business's timezone
// and the line's words in the page's language (./site). This reads the clock
// in that timezone and writes one of:
//
//   Open now · Closes at 15:00
//   Closed now · Opens at 07:00            (later today)
//   Closed now · Opens Tuesday at 07:00    (a later day)
//   Closed now                             (no opening known in the next week)
//
// and marks today's row in the week's hours. A day the owner did not mention
// is unknown, not closed: it is never offered as the next opening. Nothing
// else on the page changes, and nothing is invented: every time shown is one
// the owner gave. No timezone known: UTC, the ladder's fallback (lib/ladder/caps).

import type { OpenPeriod, Weekday } from "../hours/schedule";
import { WEEKDAYS } from "./site";

interface NowData {
  tz: string | null;
  week: Record<Weekday, OpenPeriod[]>;
  unstated: Weekday[];
  words: {
    open: string;
    closes: string;
    closed: string;
    opens: string;
    opensDay: string;
    days: Record<Weekday, string>;
  };
}

const UNESCAPE: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};
const unescapeHtml = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => UNESCAPE[m] ?? m);
const escapeText = (s: string) =>
  s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};

/** The weekday and minute of the day at `now` in `tz` (UTC when the zone is unknown or not real). */
export function clockIn(now: Date, tz: string | null): { day: Weekday; minute: number } {
  const read = (zone: string) => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const day = get("weekday").toLowerCase().slice(0, 3) as Weekday;
    return { day, minute: Number(get("hour")) * 60 + Number(get("minute")) };
  };
  try {
    return read(tz ?? "UTC");
  } catch {
    return read("UTC");
  }
}

/** Pure: the line for a week at a moment, as status and text. */
export function openStatus(
  data: Pick<NowData, "week" | "unstated" | "words">,
  at: { day: Weekday; minute: number },
): { open: boolean; text: string; then: string | null } {
  const today = WEEKDAYS.indexOf(at.day);
  const yesterday = WEEKDAYS[(today + 6) % 7]!;
  // Still open from a period that began yesterday and runs past midnight.
  for (const p of data.week[yesterday] ?? []) {
    if (minutes(p.close) <= minutes(p.open) && at.minute < minutes(p.close)) {
      return {
        open: true,
        text: data.words.open,
        then: data.words.closes.replace("{time}", p.close),
      };
    }
  }
  for (const p of data.week[at.day] ?? []) {
    const o = minutes(p.open);
    const c = minutes(p.close);
    const overnight = c <= o;
    if (at.minute >= o && (overnight || at.minute < c)) {
      return {
        open: true,
        text: data.words.open,
        then: data.words.closes.replace("{time}", p.close),
      };
    }
  }
  // The next opening: later today, then the next six days, skipping days nobody stated.
  const later = (data.week[at.day] ?? [])
    .filter((p) => minutes(p.open) > at.minute)
    .sort((a, b) => minutes(a.open) - minutes(b.open))[0];
  if (later) {
    return {
      open: false,
      text: data.words.closed,
      then: data.words.opens.replace("{time}", later.open),
    };
  }
  for (let i = 1; i <= 7; i++) {
    const d = WEEKDAYS[(today + i) % 7]!;
    if (data.unstated.includes(d)) continue;
    const first = [...(data.week[d] ?? [])].sort((a, b) => minutes(a.open) - minutes(b.open))[0];
    if (first) {
      return {
        open: false,
        text: data.words.closed,
        then: data.words.opensDay
          .replace("{day}", data.words.days[d])
          .replace("{time}", first.open),
      };
    }
  }
  return { open: false, text: data.words.closed, then: null };
}

const NOW_ELEMENT = /<p class="now" data-now="([^"]*)"><\/p>/;

/** Pure: the served page, its "open now" line filled and today's row marked. Unchanged without one. */
export function fillOpenNow(html: string, now: Date): string {
  const m = NOW_ELEMENT.exec(html);
  if (!m?.[1]) return html;
  let data: NowData;
  try {
    data = JSON.parse(unescapeHtml(m[1])) as NowData;
  } catch {
    return html;
  }
  if (!data?.week || !data.words) return html;
  const at = clockIn(now, data.tz);
  const status = openStatus(data, at);
  const line =
    `<p class="now${status.open ? " open" : ""}">${escapeText(status.text)}` +
    (status.then ? ` <span class="then">· ${escapeText(status.then)}</span>` : "") +
    `</p>`;
  return html
    .replace(NOW_ELEMENT, line)
    .replace(`<tr data-day="${at.day}">`, `<tr data-day="${at.day}" class="today">`);
}
