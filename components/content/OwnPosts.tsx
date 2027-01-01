"use client";

// The posts the owner made by hand, newest first (TASKS-TEDI 189): the day,
// the first words as a link to the post, and its figures to date. ScaleX's own
// posts stay in the queue above. A figure the platform didn't give isn't shown.

import type { OwnPostCard } from "../../lib/content/own-posts";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { SheetCard } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import { grouped, platformWord } from "./content-view";

const WORDS_SHOWN = 110;

/** Pure: one post as the card says it. `tr` is over "content". */
export function ownPostLine(
  p: OwnPostCard,
  tr: Tr,
  locale: AppLocale = "en",
): { words: string; meta: string } {
  const said = (p.words ?? "").replace(/\s+/g, " ").trim();
  const figures = (["reach", "views", "interactions"] as const).flatMap((key) => {
    const n = p[key];
    return n === null ? [] : [tr(`perf.${key}`, { n: grouped(n, locale) })];
  });
  const day = new Intl.DateTimeFormat(intlTag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(p.published_at));
  return {
    words:
      said === ""
        ? tr("ownPosts.noWords")
        : said.length > WORDS_SHOWN
          ? `${said.slice(0, WORDS_SHOWN).trimEnd()}…`
          : said,
    meta: [
      platformWord(p.platform, tr),
      day,
      ...(figures.length > 0 ? figures : [tr("ownPosts.noFigures")]),
    ].join(" · "),
  };
}

export function OwnPosts({ posts }: { posts: readonly OwnPostCard[] }) {
  const { tr, locale } = useTr("content");
  if (posts.length === 0) return null;
  return (
    <SheetCard title={tr("ownPosts.title")}>
      <ul className="ct-goal-list">
        {posts.map((p) => {
          const line = ownPostLine(p, tr, locale);
          return (
            <li key={p.id}>
              {p.url === null ? (
                <span>{line.words}</span>
              ) : (
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  {line.words}
                </a>
              )}
              <span className="ct-goal-meta">{line.meta}</span>
            </li>
          );
        })}
      </ul>
    </SheetCard>
  );
}
