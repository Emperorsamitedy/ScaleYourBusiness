// /watch — Insights · Watching (P1-47, the owner's Watching design).
//
// The signals table is read here, on the server, behind the same door
// every profile route uses (lib/auth/access): the series a connection
// holds are many rows, and only their verdicts and the watch's own days
// (at most 42 per signal, lib/watch/watch-view) need to reach the browser.

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { WatchScreen } from "../../components/watch/WatchScreen";
import { resolveAccess } from "../../lib/auth/access";
import { logSafeError } from "../../lib/core/log-safe";
import { latestDecision } from "../../lib/mode/service";
import { loadOutside } from "../../lib/signals/outside";
import type { OutsideView } from "../../lib/signals/view";
import { daySpan } from "../../lib/signals/view";
import type { WatchReading } from "../../lib/watch/signals";
import { loadWatchReading } from "../../lib/watch/signals";
import { watchDays } from "../../lib/watch/watch-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("watch.meta");
  return { title: t("title") };
}
export const dynamic = "force-dynamic";

async function reading(): Promise<WatchReading | null> {
  const access = await resolveAccess();
  if (!access) return null;
  const w = watchDays(await latestDecision(access.profile_id), new Date());
  if (!w) return null;
  const read = await loadWatchReading(access.profile_id, w.start);
  return { ...read, outside: await holidaysShown(access.profile_id, read) };
}

/**
 * S-6: the public holidays of the days the series show, so a quiet day can say
 * it was one. Beside the series, never in them; a failure costs only the reason.
 */
async function holidaysShown(profileId: string, read: WatchReading): Promise<OutsideView | null> {
  const dates = read.signals.flatMap((s) => (s.series ?? []).map((p) => p.date.slice(0, 10)));
  if (dates.length === 0) return null;
  const first = dates.reduce((a, b) => (b < a ? b : a));
  const last = dates.reduce((a, b) => (b > a ? b : a));
  try {
    return await loadOutside(profileId, first, daySpan(first, last));
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "watch_holidays_failed",
        profile_id: profileId,
        ...logSafeError(error),
      }),
    );
    return null;
  }
}

export default async function WatchPage() {
  let data: WatchReading | null = null;
  try {
    data = await reading();
  } catch (error) {
    // The table is a read; the screen still shows the watch without it.
    console.error(JSON.stringify({ event: "watch_reading_failed", ...logSafeError(error) }));
  }
  return <WatchScreen reading={data} />;
}
