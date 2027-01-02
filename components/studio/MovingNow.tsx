"use client";

// "What's moving now" (TASKS-TEDI 160): formats, topics, openings and moments
// that other websites report in short video, each with its page and its date
// (lib/research/market). "Use this" builds the next video ideas on it: the form
// above says so, and the person still presses the button there. What fades has
// no "Use this". Under it, what the business's own posts
// showed, and TikTok's own page to look for oneself: ScaleX never reads it.

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MarketMovingView, MarketSeen } from "../../lib/research/market";
import { SheetCard } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import { countryWord, dayText, movingGroups, movingNote, timeText } from "./studio-view";

/** What the last press came back with, beside the list itself. */
export type MovingNotice = "today" | "running" | "tries" | "budget" | "error" | null;

export const MOVING_ID = "st-moving";
const CREATIVE_CENTER = "https://ads.tiktok.com/business/creativecenter/";
const PLATFORM: Readonly<Record<string, string>> = {
  tiktok: "TikTok",
  instagram: "Instagram",
  youtube: "YouTube",
  facebook: "Facebook",
};

function Row({ item, onUse }: { item: MarketSeen; onUse: (item: MarketSeen) => void }) {
  const { tr, locale } = useTr("studio");
  const about = [
    tr(`moving.kind.${item.kind}`),
    PLATFORM[item.platform],
    item.scope === "country"
      ? countryWord(item.country, locale)
      : tr(
          `moving.scope.${item.scope === "trade" && item.near && item.near !== "own" ? item.near : item.scope}`,
        ),
    item.first_seen
      ? tr("moving.firstSeen", { day: dayText(item.first_seen, locale).replace(/ /g, "\u00a0") })
      : undefined,
  ].filter((w) => w !== undefined);
  return (
    <li>
      <p className="st-move-name">{item.name}</p>
      <p className="st-move">{item.how}</p>
      <p className="st-move-from">
        <span>{about.join(" · ")}</span>
        {item.sources.map((s) => (
          <span key={s.url} className="st-move-site">
            <a href={s.url} title={s.title} target="_blank" rel="noopener noreferrer nofollow">
              {s.site}
            </a>{" "}
            {s.dated ? dayText(s.dated, locale) : tr("moving.undated")}
          </span>
        ))}
      </p>
      {item.direction !== "fading" && (
        <button
          type="button"
          className="st-link"
          aria-label={`${tr("moving.use")}: ${item.name}`}
          onClick={() => onUse(item)}
        >
          {tr("moving.use")}
        </button>
      )}
    </li>
  );
}

export function MovingNow({
  moving,
  busy,
  notice,
  onLook,
  onUse,
}: {
  moving: MarketMovingView;
  busy: boolean;
  notice: MovingNotice;
  onLook: (again: boolean) => void;
  onUse: (item: MarketSeen) => void;
}) {
  const { tr, locale } = useTr("studio");
  const rich = useTranslations("studio.moving");
  const read = moving.read_at;
  const note = movingNote(moving);
  const said = notice ?? (moving.failed && !busy ? "error" : null);

  const look =
    moving.missing !== null ? undefined : (
      <div className="st-make">
        <button
          type="button"
          className="act"
          disabled={busy || moving.again_from !== null}
          onClick={() => onLook(read !== null)}
        >
          {busy ? tr("moving.looking") : read ? tr("moving.again") : tr("moving.look")}
        </button>
        <span className="st-note" role="status">
          {busy
            ? tr("moving.minute")
            : said
              ? tr(`moving.notice.${said}`)
              : moving.again_from !== null
                ? tr("moving.againFrom", { when: timeText(moving.again_from, locale) })
                : ""}
        </span>
      </div>
    );

  return (
    <SheetCard
      id={MOVING_ID}
      title={tr("moving.title")}
      meta={read ? tr("moving.read", { day: dayText(read, locale) }) : undefined}
      foot={look}
    >
      {moving.missing !== null ? (
        <p className="st-copy">
          {rich.rich(`missing.${moving.missing}`, {
            a: (chunks) => <Link href="/profile">{chunks}</Link>,
          })}
        </p>
      ) : (
        <p className="st-copy">{tr(`moving.note.${note}`)}</p>
      )}
      {movingGroups(moving.items).map((g) => (
        <section key={g.direction} aria-label={tr(`moving.direction.${g.direction}`)}>
          <h3 className="st-moves-head">{tr(`moving.direction.${g.direction}`)}</h3>
          <ul className="st-moves">
            {g.items.map((i) => (
              <Row key={i.id} item={i} onUse={onUse} />
            ))}
          </ul>
        </section>
      ))}
      {moving.own && (
        <p className="st-note">
          {tr("moving.own", {
            platform: PLATFORM[moving.own.platform]!,
            format: tr(`moving.format.${moving.own.format}`),
          })}
        </p>
      )}
      <p className="st-note">
        {rich.rich("tiktok", {
          a: (chunks) => (
            <a href={CREATIVE_CENTER} target="_blank" rel="noopener noreferrer">
              {chunks}
            </a>
          ),
        })}
      </p>
    </SheetCard>
  );
}
