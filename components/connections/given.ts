// What a connection through the posting service may really do today, line by
// line, and whether anything is left to give (TASKS-TEDI 191). Pure, so it is
// tested. What was given is read from the service every day; until that answer
// is there nothing is called all of it, since right after a sign-in only what
// was asked and not refused is known. A part that isn't known has no line.

import type { PostingCard } from "../../lib/execution/posting-service-login";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import { joinSentences, lastRead, parseTs } from "./patch";
import type { CnTr } from "./words";

type Card = Pick<
  PostingCard,
  "platform" | "areas" | "areas_read_at" | "can_ask" | "more" | "reading"
>;

/** How long after somebody's last message each platform lets an app answer. */
export const ANSWER_WITHIN_HOURS: Readonly<Record<PostingCard["platform"], number>> = {
  instagram: 24,
  facebook: 24,
  tiktok: 48,
};

/**
 * Pure: everything that can be given there was given, some of it is left and
 * can be given now, or null where neither is certain: a part that isn't known,
 * nobody can sign in here just now, or the platform hasn't been asked yet.
 */
export function accessGiven(card: Card): "all" | "part" | null {
  const { areas = null, can_ask = [], more = null } = card;
  if (areas === null || can_ask.length === 0) return null;
  const states = can_ask.map((a) => areas[a]);
  if (states.some((s) => s === "missing" || s === "not_requested")) {
    return more === null ? null : "part";
  }
  if (card.areas_read_at == null) return null;
  return states.every((s) => s === "granted") ? "all" : null;
}

/** Pure: posts go through the business's own sign-in, and the service's could take its place and give more. */
export const offersMore = (card: Pick<PostingCard, "route" | "instead"> | null): boolean =>
  card !== null && card.route === "own" && card.instead != null;

/** Pure: when anything of the account was last read: the posts ScaleX made, or the account itself. */
export function newestRead(
  card: Pick<PostingCard, "last_read" | "last_read_at"> | null,
): string | null {
  const times = [card?.last_read, card?.last_read_at].filter((at) => at != null);
  return times.sort((a, b) => parseTs(b) - parseTs(a))[0] ?? null;
}

/** Pure: comments or messages were left out at the sign-in, and can still be given. */
export const leftOut = (card: Card): boolean =>
  card.more != null && (card.areas?.comments === "missing" || card.areas?.messaging === "missing");

/** What the lines of a consent are about beside posting, for its short form. */
export function askedBeside(consent: readonly { scope: string }[]): string[] {
  const has = (end: string) => consent.some((c) => c.scope.endsWith(end));
  return [
    ...(has("_figures") ? ["figures"] : []),
    ...(has("_messages") ? ["both"] : has("_comments") ? ["comments"] : []),
  ];
}

export type GivenPart = "posts" | "figures" | "comments" | "messages" | "both";
export interface GivenLine {
  part: GivenPart;
  text: string;
}

const dayOf = (day: string, locale: AppLocale): string =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : intlTag(locale), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));

/** Pure: the list in the opened row. `t` is over "connections.posting". */
export function givenLines(
  card: Card & Pick<PostingCard, "last_read" | "last_read_at">,
  t: CnTr,
  locale: AppLocale,
  now: number,
): GivenLine[] {
  const { areas = null, can_ask = [], reading = null, platform } = card;
  if (areas === null) return [];
  const inApp = reading?.answers === "in_app";
  const lines: GivenLine[] = [];
  if (areas.posting === "granted") lines.push({ part: "posts", text: t("given.posts") });
  else if (areas.posting !== "unknown") lines.push({ part: "posts", text: t("given.noPosts") });
  if (areas.analytics === "granted") {
    const at = newestRead(card);
    lines.push({
      part: "figures",
      text: joinSentences(
        [
          t("given.figures"),
          at === null ? t("given.notRead") : t("given.readAt", { at: lastRead(at, now, locale) }),
          reading?.history === "reading" ? t("given.older") : "",
          reading?.posts_from != null
            ? t("given.postsFrom", { day: dayOf(reading.posts_from, locale) })
            : "",
          reading?.followers_from != null
            ? t("given.followersFrom", { day: dayOf(reading.followers_from, locale) })
            : "",
        ],
        locale,
      ),
    });
  } else if (areas.analytics !== "unknown") {
    lines.push({ part: "figures", text: t("given.noFigures") });
  }
  // Nobody is asked for TikTok's comments yet (TIKTOK_COMMENTS, lib/social/areas).
  const open = (area: "comments" | "messaging") =>
    platform !== "tiktok" || areas[area] === "granted" || can_ask.includes(area);
  if (!open("comments") && !open("messaging")) {
    return [...lines, { part: "both", text: t("given.tiktokLater") }];
  }
  if (areas.comments === "granted") {
    lines.push({ part: "comments", text: t(inApp ? "given.commentsApp" : "given.comments") });
  } else if (areas.comments !== "unknown") {
    lines.push({ part: "comments", text: t("given.noComments") });
  }
  if (areas.messaging === "granted") {
    lines.push({
      part: "messages",
      text: joinSentences(
        [
          inApp
            ? t("given.messagesApp")
            : t("given.messages", { hours: ANSWER_WITHIN_HOURS[platform] }),
          reading?.no_messages === true ? t("given.quiet") : "",
        ],
        locale,
      ),
    });
  } else if (!open("messaging")) {
    lines.push({ part: "messages", text: t("given.tiktokMessages") });
  } else if (areas.messaging !== "unknown") {
    lines.push({ part: "messages", text: t("given.noMessages") });
  }
  return lines;
}
