// The watch's one sentence in the reader's language. Server only: it holds
// every catalogue, and lib/care/watch-words is read by screens too.

import { dayMonthYear } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { watchingUntil } from "./watch-words";

/** The same sentence on a screen, in the reader's language (what is stored stays English). */
export function watchingUntilIn(endsAt: string, locale: AppLocale): string {
  if (locale === "en") return watchingUntil(endsAt);
  return trFor(locale, "stockWords")("held.watching", {
    day: dayMonthYear(endsAt.slice(0, 10), locale),
  });
}
