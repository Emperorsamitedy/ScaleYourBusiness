// Instagram, a Facebook Page and TikTok through the posting service, as /connections
// shows them (TASKS-TEDI 144): which card stands in a platform's row, whose
// account it is, how a sign-in came back and where that is put right. Pure,
// so it is tested; the server's side is lib/execution/posting-service-login.ts,
// of which only the types are used here.

import type { PostingCard, PostingServiceReason } from "../../lib/execution/posting-service-login";
import type { FixPoint } from "./fix";

export type PostingPlatform = PostingCard["platform"];

/** Each platform's connection in the guides, the fixes and the opening words. */
export const SERVICE_ID = {
  instagram: "instagram_service",
  facebook: "facebook_service",
  tiktok: "tiktok_service",
} as const satisfies Record<PostingPlatform, string>;

export const POSTING_NAME: Readonly<Record<PostingPlatform, PostingCard["name"]>> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};

/** The platforms whose row can hold the service's sign-in and the business's own. */
export function isPostingPlatform(id: string | null): id is PostingPlatform {
  return id !== null && Object.hasOwn(SERVICE_ID, id);
}

/** The service's own name, the same in every language. */
export const POSTING_SERVICE_NAME = "Zernio";

/**
 * Whether the service's sign-in stands in the platform's row. The business's
 * own sign-in on the platform always comes first, also one that stopped and
 * waits for its owner, unless posts already go through the service.
 */
export function serviceStands(card: PostingCard | null, ownHeld: boolean): boolean {
  if (card === null || card.route === "own") return false;
  return card.route === "service" || card.connection_id !== null || !ownHeld;
}

/** The service's connection as the row's status; null when it holds none. */
export function serviceStatus(card: PostingCard): "connected" | "paused" | null {
  if (card.state === "sign_in_again" || card.state === "not_working") return "paused";
  return card.connection_id === null ? null : "connected";
}

/** Whose account it is, as people say it there: @name on Instagram and TikTok, the Page's name on Facebook. */
export function postingWho(card: Pick<PostingCard, "platform" | "as">): string | null {
  const { as } = card;
  if (as === null) return null;
  const handle = as.handle === null ? null : `@${as.handle.replace(/^@/, "")}`;
  return card.platform === "facebook" ? (as.name ?? handle) : (handle ?? as.name);
}

/** The account's own page, where the service gave an address that can be opened. */
export function postingLink(card: Pick<PostingCard, "as">): string | null {
  const url = card.as?.url ?? null;
  return url !== null && url.startsWith("https://") ? url : null;
}

export interface PostingReturn {
  kind: "connected" | "cancelled" | "error";
  /** Null when the sign-in ended before the server knew which it was. */
  platform: PostingPlatform | null;
  reason: string | null;
  /**
   * After "Give more access" that didn't work: what there was surely works on,
   * or the same account was signed in again with less. Null = nobody knows.
   */
  kept?: boolean | null;
}

/** How a sign-in came back, from the address; null when it carries none. */
export function readPostingReturn(search: string): PostingReturn | null {
  const q = new URLSearchParams(search);
  const kind = q.get("posting");
  if (kind !== "connected" && kind !== "cancelled" && kind !== "error") return null;
  const platform = q.get("platform");
  const kept = q.get("kept");
  return {
    kind,
    platform: isPostingPlatform(platform) ? platform : null,
    reason: q.get("reason"),
    ...(kept === "yes" || kept === "no" ? { kept: kept === "yes" } : {}),
  };
}

/** The address without it, so a reload doesn't say it again. */
export function clearPostingReturn(): void {
  const url = new URL(window.location.href);
  for (const key of ["posting", "platform", "reason", "kept"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

/** Said the same whichever platform it was, so also when that isn't known. */
const FOR_BOTH: ReadonlySet<string> = new Set<PostingServiceReason>([
  "start_here",
  "signed_out",
  "owner_only",
  "word",
  "start_again",
  "foreign",
  "no_pages",
  "permissions",
  "not_open",
  "later",
  "team",
  "cant_tell",
  "posting_now",
  "internal",
]);
/** Said with the platform's name in it. */
const NAMED: ReadonlySet<string> = new Set<PostingServiceReason>([
  "already_connected",
  "own_sign_in",
]);
/** Put right differently on each platform: each has its own words. */
const OWN_WORDS: ReadonlySet<string> = new Set<PostingServiceReason>(["not_finished", "refused"]);

/**
 * Where the words for a reason are, under connections.posting: a code from the
 * closed set, never the address's text. `who` is the account that was
 * connected, so a sign-in with another one can name it.
 */
export function postingReasonKey(
  reason: string | null,
  platform: PostingPlatform | null,
  who: string | null = null,
): string {
  if (reason !== null) {
    if (FOR_BOTH.has(reason)) return `reason.${reason}`;
    if (platform !== null && NAMED.has(reason)) return `reason.${reason}`;
    if (platform !== null && reason === "other_account") {
      return `reason.other_account.${who === null ? "plain" : "named"}`;
    }
    if (platform !== null && OWN_WORDS.has(reason)) return `reason.${reason}.${platform}`;
  }
  return "reason.generic";
}

/** The step that puts it right; null where the words already say all there is to do. */
export function postingReasonPoint(
  reason: string | null,
  platform: PostingPlatform,
): FixPoint | null {
  switch (reason) {
    case "not_finished":
    case "refused":
      return platform === "instagram" ? "account" : "permissions";
    case "permissions":
      return "permissions";
    default:
      return null;
  }
}
