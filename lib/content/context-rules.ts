// The Posts screen's context, its pure rules (lib/content/context reads the
// data): which of last year's busy and quiet runs fall under way or ahead,
// and which offers were measured selling most. Tested without a database.

import type { SeasonRun } from "../seasons/forecast";

const DAY = 86_400_000;
const YEAR = 364 * DAY;

/** Pure: last year's run shifted onto this year's calendar (52 weeks on, the same weekdays). */
function thisYear(run: Pick<SeasonRun, "start" | "end">): { start: number; end: number } {
  return { start: Date.parse(run.start) + YEAR, end: Date.parse(run.end) + YEAR + DAY };
}

/** Pure: the busy run under way or next, and the quiet run after it, within ten weeks. */
export function pickRuns(
  runs: readonly SeasonRun[],
  today: string,
): { busy: SeasonRun | null; quiet: SeasonRun | null; now: boolean } {
  const t = Date.parse(today);
  const soon = t + 10 * 7 * DAY;
  const ahead = runs
    .map((r) => ({ r, ...thisYear(r) }))
    .filter((x) => x.end > t && x.start <= soon)
    .sort((a, b) => a.start - b.start);
  const busy = ahead.find((x) => x.r.kind === "busy") ?? null;
  const quiet =
    ahead.find((x) => x.r.kind === "quiet" && (busy === null || x.start >= busy.end - DAY)) ?? null;
  return { busy: busy?.r ?? null, quiet: quiet?.r ?? null, now: busy !== null && busy.start <= t };
}

/** Pure: the offers measured selling most, from their name and units-sold facts. */
export function topSellers(
  rows: readonly { field_key: string; value: unknown }[],
): { name: string; sold: number }[] {
  const by = new Map<string, { name?: string; sold?: number }>();
  for (const r of rows) {
    const m = /^offers\.([^.]+)\.(name|volume_period)$/.exec(r.field_key);
    if (!m) continue;
    const at = by.get(m[1]!) ?? {};
    if (m[2] === "name" && typeof r.value === "string" && r.value.trim() !== "")
      at.name = r.value.trim();
    if (m[2] === "volume_period") {
      const n = Number(r.value);
      if (Number.isFinite(n) && n > 0) at.sold = Math.round(n);
    }
    by.set(m[1]!, at);
  }
  return [...by.values()]
    .filter(
      (x): x is { name: string; sold: number } => x.name !== undefined && x.sold !== undefined,
    )
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 2);
}
