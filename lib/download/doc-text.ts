// The small words the document builders share (TASKS-TEDI 129). Pure.

import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";

/** Pure: a cell's words starting with a capital, as a line of its own does. */
export function capitalised(text: string, locale: AppLocale): string {
  const first = [...text][0] ?? "";
  return first.toLocaleUpperCase(intlTag(locale)) + text.slice(first.length);
}

/** "scalex-stock-2026-12-28": no business name in it, only what it is and the day. */
export const fileName = (what: string, now: Date): string =>
  `scalex-${what}-${now.toISOString().slice(0, 10)}`;
