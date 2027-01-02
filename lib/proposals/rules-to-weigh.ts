// The owner's own rules (13.5) a proposal carries for them to weigh: the
// limits code can't check, or can't check for this one (lib/proposals/
// hard-limits). Wherever a yes is taken, they are read first. Pure, and
// carries nothing of the server: the screens use it too.

import type { AppLocale } from "../i18n/locales";
import { quoteMarks } from "../i18n/punctuation";

/** Pure: those rules, in the owner's words. */
export function rulesToWeigh(action: unknown): string[] {
  const rules = (action as { detail?: { manual_limits?: unknown } } | null)?.detail?.manual_limits;
  return Array.isArray(rules)
    ? rules.filter((r): r is string => typeof r === "string" && r.trim() !== "")
    : [];
}

/** Pure: the same as they stand between the quotation marks of one sentence; null when there are none. */
export function rulesQuoted(action: unknown, locale: AppLocale = "en"): string | null {
  const rules = rulesToWeigh(action);
  const [before, after] = quoteMarks(locale);
  // The sentence closes after the quotation: a rule's own full stop would double it.
  return rules.length === 0
    ? null
    : rules.map((r) => r.trim().replace(/[.。]$/, "")).join(`${after} · ${before}`);
}
