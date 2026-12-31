// What a refused connection says to an owner: one plain sentence on what to do
// next, and the step that does it (TASKS-TEDI 117). The server's sentences name
// permissions by their codes; those stay one press away, in plain words. Pure.

import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import type { FixPoint } from "./fix";
import { sayServer, serverKey } from "./server-words";
import { sentence } from "./words";

/** Why a permission to change something was refused (lib/execution/verify.ts compares the two lists). */
export type ScopeCase = "reader" | "none" | "missing" | "extra" | "mixed";

export interface ScopeRefusal {
  why: ScopeCase;
  /** Held, and not part of the consent. */
  extra: string[];
  /** Part of the consent, and not held. */
  missing: string[];
}

const REFUSED = /^refusing to connect .+? for execution: ([\s\S]+)$/;
const codes = (part: string | undefined): string[] =>
  [...(part ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1] as string);
/** A permission that only reads, as Shopify and Meta name theirs. */
const onlyReads = (scope: string) => scope.startsWith("read_") || scope === "ads_read";

/**
 * Pure: the two lists read back out of the refusal, and which case they are;
 * null for any other sentence. `writes` is what the consent may change: with
 * none of it held and nothing but reading beside it, it is the key ScaleX reads
 * with, or one made like it.
 */
export function scopeRefusal(text: string, writes: readonly string[]): ScopeRefusal | null {
  const parts = REFUSED.exec(text)?.[1]?.split("; ");
  if (parts === undefined) return null;
  const extra = codes(parts.find((p) => p.startsWith("granted ")));
  const missing = codes(parts.find((p) => p.startsWith("missing ")));
  if (extra.length + missing.length === 0) return null;
  const canChange = writes.some((w) => !missing.includes(w)) || !extra.every(onlyReads);
  const why: ScopeCase =
    extra.length === 0
      ? canChange
        ? "missing"
        : "none"
      : missing.length === 0
        ? "extra"
        : canChange
          ? "mixed"
          : "reader";
  return { why, extra, missing };
}

/** The place in the owner's own app each case is put right at. */
export function scopeFix(why: ScopeCase): FixPoint {
  return why === "reader" ? "start" : "permissions";
}

/** Pure: the permissions a sentence names by their codes. */
export function permissionsIn(text: string): string[] {
  return [...new Set(text.match(/\b(?:read|write|ads|pages|instagram|business)_[a-z_]+\b/g) ?? [])];
}

/** What a refusal of a connection that reads comes to. */
type ReadCase = "waiting" | "stopped" | "retry" | "lacks" | "over" | "closed" | "other";

const NO_ANSWER: ReadonlySet<string> = new Set([
  "netFailure",
  "statusFailed",
  "statusFailedSaid",
  "requestFailedSaid",
  "throttled",
  "busy",
  "squarePathFailed",
  "squarePathFailedSaid",
  "squarePerms",
  "shopifyScopesUnread",
  "googlePerms",
  "metaPerms",
  "gaReportFailed",
  "gaReportFailedSaid",
  "scQueryFailed",
  "scQueryFailedSaid",
]);
const BY_KEY: Readonly<Record<string, ReadCase>> = {
  keyMissing: "lacks",
  stripeMissingSaid: "lacks",
  wooMissingSaid: "lacks",
  squareMissing: "lacks",
  squareMissingSaid: "lacks",
  shopifyMissing: "lacks",
  shopifyNeeds: "lacks",
  metaNeedsAdsRead: "lacks",
  shopifyExtra: "over",
  shopifyExtraNow: "over",
  gaNotReadOnly: "over",
  scNotReadOnly: "over",
  gaCantRead: "closed",
  scCantRead: "closed",
  metaCantRead: "closed",
  "meta.codePublished": "other",
  "meta.codeChanged": "other",
  "meta.statusPublished": "other",
  "meta.statusChanged": "other",
};

/** A name out of a program, or a number out of an answer: not a sentence for an owner. */
const CODED = /\b[a-z]+_[a-z_]+\b|^\w*Error\b|\bstatus \d{3}\b|\bcode \d+\b|[{}<>]/;

/** Pure: which plain sentence stands for a refusal; null where its own words are plain already. */
export function readCase(
  text: string,
  /** The connection's own standing, for a stored error; null while it is being connected. */
  status: string | null,
): ReadCase | null {
  const key = serverKey(text);
  const name = key?.replace(/^source\./, "") ?? null;
  if (name !== null && NO_ANSWER.has(name)) {
    if (status === null) return "retry";
    return status === "connected" ? "waiting" : "stopped";
  }
  if (name !== null && Object.hasOwn(BY_KEY, name)) return BY_KEY[name] ?? null;
  return key === null && CODED.test(text) ? "other" : null;
}

/**
 * One of ScaleX's own sentences as an owner reads it, in English too: the
 * platform's name in place of its id, a capital, a full stop. Any other text
 * as it came.
 */
export function sayPlainly(text: string, tr: Tr, locale: AppLocale): string {
  if (serverKey(text) === null) return text;
  return sentence(sayServer(text, tr, locale, true), locale);
}
