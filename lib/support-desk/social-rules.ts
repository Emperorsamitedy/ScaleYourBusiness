// The rules for answering a comment or a message — TASKS-TEDI 190. Pure: what
// may be sent, until when, and every sentence the owner reads about it. The
// screen, the check before the yes and the run that sends ask the same
// functions, so they can't say different things.
//
// The platforms' windows are theirs (specs/posting-service-v1.md, F30, F38);
// the lengths are ScaleX's own, since the service states none for answers.

import type { Hold } from "../execution/outlook";
import { maskContacts } from "../review-desk/draft";
import type { SocialPlatform } from "../support/social";
import { ANSWERED_IN_APP, NOT_DELIVERED, OTHER_APP } from "../support/social";

export const REPLIES_MODULE = "replies";
export const SOCIAL_REPLY_KIND = "social_reply";
export const SOCIAL_HIDE_KIND = "social_hide";

export type SocialKind = "comment" | "message";

export const PLATFORM_NAME: Readonly<Record<SocialPlatform, string>> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
};

const HOUR = 3_600_000;

/** The longest answer, its AI line included. */
export const ANSWER_MAX: Readonly<Record<SocialPlatform, number>> = {
  instagram: 1000,
  facebook: 2000,
  tiktok: 6000,
};
export const COMMENT_ANSWER_MAX = 1000;
/** How long after the person last wrote a message may still go out. */
export const WINDOW_HOURS: Readonly<Record<SocialPlatform, number>> = {
  instagram: 24,
  facebook: 24,
  tiktok: 48,
};
/** TikTok also counts: this many messages until the person writes again. */
export const TIKTOK_MESSAGES = 10;
/** A comment has no window, but an answer approved this long ago no longer fits. */
export const COMMENT_ANSWER_DAYS = 14;

/* ── what the owner reads ──────────────────────────────────────────── */

export { ANSWERED_IN_APP, NOT_DELIVERED };
export const WROTE_AGAIN = "They wrote again. Look at it once more before you send.";
export const CUT_OFF =
  "This was cut off before it was sent, so nothing went out. Look at it once more before you send.";
export const MAYBE_ANSWERED = "This may have been sent. Look in the app before you answer again.";
export const OTHER_APP_HAS_IT = "Another app is handling this conversation.";
export const THREAD_GONE = "This comment or conversation is no longer there.";
export const NOT_THERE = "It wasn't in the app, so it counts as not sent. You can write again.";
export const ALREADY_CLOSED = "This is already answered or closed, so nothing was sent.";
export const TEXT_CHANGED = "Not sent: the text no longer matches what you approved.";
export const ANSWER_STOPPED =
  "Everything is stopped. Your answer waits, and goes out once you start it again if there is still time.";
export const SENDING_OFF =
  "Sending isn't switched on in ScaleX yet. Your answer waits while there is still time to answer.";
export const ANSWER_BUSY =
  "Answers aren't going through just now. Nothing was sent. ScaleX tries again within the hour while there is still time.";
export const ANSWER_TEAM =
  "ScaleX has to fix something on its side first. We've been told. Your answer waits while there is still time.";
export const ANSWER_HELD =
  "ScaleX doesn't send answers for you right now. Copy it and answer in the app.";
export const HIDE_NOT_DONE = "The comment couldn't be hidden or shown just now. Nothing changed.";
export const TIKTOK_KEEPS_HIDDEN = "TikTok keeps this comment hidden. Change it in the TikTok app.";
export const REMOVE_IN_APP = "Remove it in the app.";
export const ALREADY_CHANGED = "Someone changed it since, so ScaleX left it as it is.";

export const windowOver = (p: SocialPlatform): string =>
  `${PLATFORM_NAME[p]} lets you answer for ${WINDOW_HOURS[p]} hours. That time is over. Answer in the app if you can.`;
export const tooManyMessages = (): string =>
  `TikTok lets you send ${TIKTOK_MESSAGES} messages until they write again. Wait for their answer.`;
export const commentTooOld = (): string =>
  `You approved this more than ${COMMENT_ANSWER_DAYS} days ago, so it wasn't sent. Look at it once more.`;
export const notConnected = (p: SocialPlatform): string =>
  `${PLATFORM_NAME[p]} isn't connected, so this can't be sent. Connect it on Connected platforms.`;
export const signInEnded = (p: SocialPlatform): string =>
  `${PLATFORM_NAME[p]} asks for a new sign-in, so this wasn't sent. Sign in again on Connected platforms.`;
export const moreAccess = (p: SocialPlatform): string =>
  `ScaleX may not answer there. Press "Give more access" beside ${PLATFORM_NAME[p]} on Connected platforms.`;
export const notTaken = (p: SocialPlatform): string =>
  `${PLATFORM_NAME[p]} didn't take this answer. Write it another way, or answer in the app.`;
export const tooLong = (max: number): string =>
  `Keep this answer under ${max} characters, the line about AI included.`;
export const NO_CONTACTS =
  "A public answer can't carry an email address or a phone number. Take them out.";
export const NO_NAMES = "A public answer can't name the person. Take the name out.";

/**
 * Who still sees a comment once it is hidden, as the screen says it before the
 * press (support.social.hideWho) and the proposal after it. Facebook says so
 * itself (F26a); for the other two only the writer is known (F26).
 */
export const hiddenSeenBy = (p: SocialPlatform): string =>
  p === "facebook"
    ? "After this, only the person who wrote it and their friends still see it."
    : "This hides it under your post. The person who wrote it still sees it.";

/** Every sentence above as it is stored or thrown, for the scan that holds them to a translation. */
export const ANSWER_SENTENCES: readonly string[] = [
  ANSWERED_IN_APP,
  NOT_DELIVERED,
  WROTE_AGAIN,
  CUT_OFF,
  MAYBE_ANSWERED,
  OTHER_APP_HAS_IT,
  THREAD_GONE,
  NOT_THERE,
  ALREADY_CLOSED,
  TEXT_CHANGED,
  ANSWER_STOPPED,
  SENDING_OFF,
  ANSWER_BUSY,
  ANSWER_TEAM,
  ANSWER_HELD,
  HIDE_NOT_DONE,
  TIKTOK_KEEPS_HIDDEN,
  REMOVE_IN_APP,
  ALREADY_CHANGED,
  windowOver("instagram"),
  tooManyMessages(),
  commentTooOld(),
  notConnected("facebook"),
  signInEnded("instagram"),
  moreAccess("instagram"),
  notTaken("tiktok"),
  tooLong(COMMENT_ANSWER_MAX),
  NO_CONTACTS,
  NO_NAMES,
];

/* ── until when ────────────────────────────────────────────────────── */

/** Until when an answer may go out, or null where the platform sets no end. */
export function answerUntil(
  kind: SocialKind,
  platform: SocialPlatform,
  lastInAt: string | null,
): Date | null {
  if (kind === "comment" || lastInAt === null) return null;
  const at = Date.parse(lastInAt);
  return Number.isFinite(at) ? new Date(at + WINDOW_HOURS[platform] * HOUR) : null;
}

export interface ThreadState {
  kind: SocialKind;
  platform: SocialPlatform;
  last_in_at: string | null;
  set_aside: string | null;
  gone_at: string | null;
  /** Messages of ours since the person last wrote. */
  sent_since: number;
  /** The names and handles seen in the thread. */
  names: readonly (string | null)[];
}

/** Why nothing can go to this thread now, whatever the words; null when it can. */
export function threadProblem(
  t: ThreadState,
  /** What the business gave for this part. */
  area: string | null,
  now: Date,
): string | null {
  if (t.gone_at !== null) return THREAD_GONE;
  if (area === null) return notConnected(t.platform);
  if (area !== "granted") return moreAccess(t.platform);
  if (t.set_aside === OTHER_APP) return OTHER_APP_HAS_IT;
  if (t.kind === "message") {
    const until = answerUntil(t.kind, t.platform, t.last_in_at);
    if (until === null || until.getTime() <= now.getTime()) return windowOver(t.platform);
    if (t.platform === "tiktok" && t.sent_since >= TIKTOK_MESSAGES) return tooManyMessages();
  }
  return null;
}

export const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** `body` where no letter or figure stands right before or after it. */
export const whole = (body: string, flags: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`, flags);

/**
 * Whether an answer names somebody by the name they show: all of it, or one
 * word of it written as a name. People show names like "coffee.lover", so a
 * word of it in the middle of an ordinary sentence is no name.
 */
export function namesSomeone(words: string, shown: string | null): boolean {
  const name = shown?.trim() ?? "";
  if ([...name].length < 2) return false;
  // One ordinary word of letters is held to the capital below, like any part.
  const ordinary = /^[\p{Lu}\p{Ll}]+$/u.test(name);
  if (!ordinary && whole(escaped(name), "iu").test(words)) return true;
  return name
    .split(/[\s.,_-]+/u)
    .filter((part) => [...part].length >= 3 && /^\p{L}+$/u.test(part))
    .some((part) =>
      [...words.matchAll(whole(escaped(part), "giu"))].some((m) => /^\p{Lu}/u.test(m[0])),
    );
}

/** Why these words can't go out there. `full` is the text with its AI line. */
export function wordsProblem(
  t: Pick<ThreadState, "kind" | "platform" | "names">,
  words: string,
  full: string,
): string | null {
  const max = t.kind === "comment" ? COMMENT_ANSWER_MAX : ANSWER_MAX[t.platform];
  if ([...full].length > max) return tooLong(max);
  if (t.kind === "message") return null;
  // Everybody under the post reads it.
  if (maskContacts(words) !== words) return NO_CONTACTS;
  if (t.names.some((n) => namesSomeone(words, n))) return NO_NAMES;
  return null;
}

/**
 * The whole check before the yes. A hold comes first: nothing is approved
 * while answers are held, so nothing goes out a month late.
 */
export function socialReplyProblem(args: {
  thread: ThreadState;
  area: string | null;
  hold: Hold | null;
  words: string;
  full: string;
  now: Date;
}): string | null {
  if (args.hold !== null && !waitsOnly(args.hold)) return ANSWER_HELD;
  return (
    threadProblem(args.thread, args.area, args.now) ??
    wordsProblem(args.thread, args.words, args.full)
  );
}

/**
 * The stop and the switch for real sending only make an approved answer wait:
 * it goes out when they are lifted, if there is still time. The others would
 * practise it or refuse it, so no yes is asked for.
 */
export function waitsOnly(hold: Hold): boolean {
  return hold.reason === "stopped" || hold.reason === "switched_off";
}
