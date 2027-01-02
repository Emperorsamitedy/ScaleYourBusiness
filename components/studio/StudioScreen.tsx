"use client";

// Grow · Creative studio — Phase 3 Session K (P3-50, P3-51), in the owner's
// order (D110). Top to bottom: what the next video is about (a trend's form is
// folded under it); then what is moving in short video now (TASKS-TEDI 160,
// ./MovingNow), which the ideas can be built on; then the creative brief, each hook led by the moment the
// video shows, with its script, shots and citations folded, and "Make this",
// which puts a shot-list PROPOSAL in the approval queue; then AI video; and
// last the trade's longest-running ads from Meta's Ad Library, headed "by
// running time, not results", with what the Library can't show (no results
// figures; running time and versions are a proxy; EU/UK only) in the card's fold. Nothing here publishes, films or spends
// on ads.
//
// P6-03: under the brief, once it has a shot list or clips, AI video — for
// a shot list with no footage, three candidates proposed (a proposal with its cost, decided
// in the queue), generated once approved, and picked here. Every clip shows
// its AI label; the pick is offered for publishing, another yes.

import "../../app/studio.css";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { BriefCitation, BriefRead, BriefSource } from "../../lib/content/brief";
import type { StudioVideoView } from "../../lib/content/candidates";
import type { MarketMovingView, MarketSeen } from "../../lib/research/market";
import type { NicheView } from "../../lib/research/niche";
import { TREND_RULES, TREND_SOUNDS } from "../../lib/content/trend-rules";
import { channelWord, disclosureWords, itemTitle } from "../../lib/content/shown-words";
import { formatMinor } from "../content/content-view";
import { Fold } from "../sheet/Fold";
import { PageHead, SheetCard } from "../sheet/PageHead";
import { Figures } from "../graphs/Figures";
import { AdsTabs } from "../grow/AdsTabs";
import { ToolIntro } from "../grow/ToolIntro";
import { useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import { askedOpen, openAt } from "../../lib/nav/new-tab";
import { followedWords } from "../style/followed";
import type { Tr } from "../../lib/i18n/tr";
import { MovingNow, type MovingNotice } from "./MovingNow";
import { OwnClips } from "./OwnClips";
import {
  canPick,
  candidateStateWord,
  caveatWord,
  citedWords,
  countText,
  countryText,
  dayText,
  forBrief,
  formatWord,
  nicheWhy,
  parseTerms,
  researchNotice,
  runningWords,
  sourceWord,
  studioLink,
  timeText,
  videoSetupLine,
  videoWhy,
  VIDEO_POLL,
  anyMaking,
  setProgress,
  slotDay,
  videoTargets,
  stillMoving,
} from "./studio-view";

/** TB-4: the studio's view of Instagram's trending music (lib/content/trending-audio). */
interface TrendingSoundView {
  audio_id: string;
  title: string;
  artist: string | null;
  ads_eligible: boolean | null;
  preview_url: string | null;
}
type TrendingAudioView =
  | { status: "read"; sounds: TrendingSoundView[] }
  | { status: "not_connected" }
  | { status: "refused"; why: string }
  /** The request itself failed: a whole sentence, not Instagram's answer. */
  | { status: "failed"; sentence: string };

type Brief = BriefRead & { sources: BriefSource[]; attempts: number; cost_eur: number };

interface StudioData {
  niche: NicheView;
  briefs: Brief[];
  goals: { goal_id: string; statement: string }[];
  brief_allowance: { calls_left: number; calls_per_month: number; attempts_per_brief: number };
  watching_until: string | null;
  /** D110: the calendar's video slot this was opened for, while it is still open. */
  slot: { id: string; date: string; channel_label: string } | null;
  /** P6-03: AI video for the briefs' shot lists. */
  video: StudioVideoView;
  /** TASKS-TEDI 160: what is moving in short video, from the last read; null when it couldn't be read. */
  moving: MarketMovingView | null;
}

/** The server's error sentence (English, L-4), or the screen's own when there is none. */
async function errorOf(res: Response, tr: Tr): Promise<string> {
  // A 500 carries no reason of its own.
  if (res.status === 500) return tr("error.generic");
  try {
    const body = (await res.json()) as { error?: string };
    return body.error ?? tr("error.generic");
  } catch {
    return tr("error.generic");
  }
}

/* ── the niche's ads ── */

function NicheAds({
  niche,
  busy,
  onRead,
}: {
  niche: NicheView;
  busy: boolean;
  onRead: (terms: string[], fresh: boolean) => void;
}) {
  const { tr, locale } = useTr("studio");
  const [terms, setTerms] = useState(niche.plan_terms.join(", "));
  const read = niche.last_read;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onRead(parseTerms(terms), true);
  };

  // A stored read still shows when a new one can't be made (no token yet,
  // or the business moved outside the coverage); only reading again stops.
  if (niche.blocked && niche.groups.length === 0) {
    return (
      <SheetCard title={tr("niche.label")}>
        <p className="st-copy">
          {niche.set_up ? nicheWhy(niche.blocked, tr) : tr("niche.notSetUpNote")}
        </p>
      </SheetCard>
    );
  }

  const searched = niche.blocked ? (
    <p className="st-note">
      {tr("niche.blockedNote", {
        why: niche.set_up ? nicheWhy(niche.blocked, tr) : tr("niche.notSetUpNote"),
      })}
    </p>
  ) : (
    <form className="st-terms" onSubmit={submit}>
      <label>
        <span>{tr("niche.termsLabel")}</span>
        <input
          value={terms}
          onChange={(e) => setTerms(e.target.value)}
          maxLength={130}
          autoComplete="off"
          placeholder={tr("niche.termsPlaceholder")}
        />
      </label>
      <button
        type="submit"
        className="act"
        disabled={busy || (read !== null && !read.refresh_allowed)}
      >
        {busy ? tr("niche.reading") : read ? tr("niche.readAgain") : tr("niche.readLibrary")}
      </button>
      {read && !read.refresh_allowed && (
        <p className="st-note st-wide">
          {tr("niche.freshFrom", { when: timeText(read.refresh_from, locale) })}
        </p>
      )}
    </form>
  );

  if (!read || niche.groups.length === 0) {
    return (
      <SheetCard title={tr("niche.label")} foot={searched}>
        <p className="st-copy">
          {read
            ? tr("niche.noAds", {
                day: dayText(read.read_at, locale),
                terms: read.terms.join(", ") || tr("niche.yourCompetitors"),
                country: read.country ? countryText(read.country, locale) : tr("niche.yourCountry"),
              })
            : tr("niche.notReadCopy")}
        </p>
        {niche.last_failure && (
          <p className="st-error" role="status">
            {tr("niche.lastTry", {
              day: dayText(niche.last_failure.at, locale),
              reason: nicheWhy(niche.last_failure.reason, tr),
            })}
          </p>
        )}
      </SheetCard>
    );
  }

  return (
    <SheetCard
      title={tr("niche.label")}
      meta={tr("niche.ranked", { day: dayText(read.read_at, locale), days: read.age_days })}
      foot={searched}
    >
      {niche.last_failure && (
        <p className="st-error" role="status">
          {tr("niche.lastTry", {
            day: dayText(niche.last_failure.at, locale),
            reason: nicheWhy(niche.last_failure.reason, tr),
          })}
        </p>
      )}
      <div className="st-table-wrap" tabIndex={0} aria-label={tr("niche.label")}>
        <table className="rt rt-stack st-table">
          <thead>
            <tr>
              <th scope="col">{tr("table.business")}</th>
              <th scope="col">{tr("table.format")}</th>
              <th scope="col" className="num">
                {tr("table.running")}
              </th>
              <th scope="col" className="num">
                {tr("table.versions")}
              </th>
              <th scope="col">{tr("table.opens")}</th>
              <th scope="col">{tr("table.offer")}</th>
            </tr>
          </thead>
          <tbody>
            {niche.groups.map((g) => {
              const run = runningWords(g, tr);
              return (
                <tr key={g.key}>
                  <th scope="row">
                    {g.page_name}
                    {g.competitor_id && <span className="st-src">{tr("table.youListed")}</span>}
                    <span className="st-src">
                      <a href={g.library_url} target="_blank" rel="noopener noreferrer">
                        {tr("table.inLibrary")}
                      </a>
                    </span>
                  </th>
                  <td data-label={tr("table.format")}>
                    <span className="word low">{formatWord(g.format, tr)}</span>
                  </td>
                  <td data-label={tr("table.running")} className="num" title={g.arithmetic}>
                    {run.days}{" "}
                    <span className={`word ${g.active ? "ok" : "low"}`}>
                      {run.word === "LIVE" ? tr("running.live") : tr("running.stopped")}
                    </span>
                  </td>
                  <td data-label={tr("table.versions")} className="num">
                    {countText(g.versions, locale)}
                  </td>
                  <td data-label={tr("table.opens")}>{g.hook && <q>{g.hook}</q>}</td>
                  <td data-label={tr("table.offer")}>
                    {g.offer && <q>{g.offer}</q>}
                    {g.cta && <span className="st-src">{g.cta}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Fold>
        <ul className="st-caveats">
          {niche.caveats.map((c) => (
            <li key={c}>{caveatWord(c, tr)}</li>
          ))}
          <li>
            {niche.competitors.length > 0
              ? tr("niche.searchesNamed", {
                  names: niche.competitors.map((c) => c.name).join(", "),
                })
              : tr("niche.searches")}
          </li>
          <li>
            {tr("niche.searched", {
              terms:
                read.terms.length > 0
                  ? read.terms.map((term) => tr("niche.quotedTerm", { term })).join(", ")
                  : tr("niche.competitorsOnly"),
              country: read.country ? countryText(read.country, locale) : tr("niche.yourCountry"),
              ads: read.ads_read,
              requests: read.requests,
            })}
          </li>
        </ul>
      </Fold>
    </SheetCard>
  );
}

/* ── the brief ── */

function Cites({
  cites,
  sources,
}: {
  cites: readonly BriefCitation[];
  sources: readonly BriefSource[];
}) {
  const { tr, locale } = useTr("studio");
  if (cites.length === 0) return null;
  return (
    <span className="st-cites">
      {tr("brief.cites", { list: citedWords(cites, sources, tr, locale) })}
    </span>
  );
}

function BriefForm({
  data,
  busy,
  built,
  onUnbuild,
  onWrite,
}: {
  data: StudioData;
  busy: boolean;
  /** What is moving now that the ideas are built on; `n` counts the presses of "Use this". */
  built: { n: number; item: MarketSeen } | null;
  onUnbuild: () => void;
  onWrite: (campaign: string, goalId: string) => void;
}) {
  const { tr } = useTr("studio");
  // D110: "Write the next one from this" on /content opens here with its subject.
  const [campaign, setCampaign] = useState(() => studioLink(window.location.search).about);
  const [goal, setGoal] = useState("");
  const used = data.brief_allowance.calls_left === 0;
  // Pressed further down the page: the eye and the keyboard go to what it changed.
  const about = useRef<HTMLInputElement>(null);
  const pressed = built?.n;
  useEffect(() => {
    if (pressed !== undefined) about.current?.focus();
  }, [pressed]);
  return (
    <form
      className="st-brief-form"
      onSubmit={(e) => {
        e.preventDefault();
        onWrite(campaign, goal);
      }}
    >
      <label>
        <span>{tr("brief.campaignLabel")}</span>
        <input
          ref={about}
          aria-describedby={built ? BUILT_ON : undefined}
          value={campaign}
          onChange={(e) => setCampaign(e.target.value)}
          maxLength={160}
          placeholder={tr("brief.campaignPlaceholder")}
          autoComplete="off"
        />
      </label>
      {data.goals.length > 0 && (
        <label>
          <span>{tr("brief.goalLabel")}</span>
          <select value={goal} onChange={(e) => setGoal(e.target.value)}>
            <option value="">{tr("brief.noGoal")}</option>
            {data.goals.map((g) => (
              <option key={g.goal_id} value={g.goal_id}>
                {g.statement}
              </option>
            ))}
          </select>
        </label>
      )}
      <button type="submit" className="act solid" disabled={busy || used}>
        {busy ? tr("brief.writing") : tr("brief.write")}
      </button>
      {built && (
        <p className="st-note st-wide" id={BUILT_ON}>
          {tr("brief.builtOn", { name: built.item.name })}{" "}
          <button
            type="button"
            className="st-link"
            aria-label={`${tr("brief.builtOff")}: ${built.item.name}`}
            disabled={busy}
            onClick={() => {
              onUnbuild();
              about.current?.focus();
            }}
          >
            {tr("brief.builtOff")}
          </button>
        </p>
      )}
      {used && <p className="st-note st-wide">{tr("brief.used")}</p>}
    </form>
  );
}

const BUILT_ON = "st-built-on";

/** The brief's name: where a link to an earlier brief lands. */
const OPEN_BRIEF = "st-open-brief";

function BriefCard({
  brief,
  watchingUntil,
  making,
  onMake,
}: {
  brief: Brief;
  watchingUntil: string | null;
  making: string | null;
  onMake: (briefId: string, hookIndex: number) => void;
}) {
  const { tr, locale } = useTr("studio");
  const stored = useTr("content.stored").tr;
  const styleLine = followedWords(brief.style, useTr("style").tr);
  return (
    <SheetCard
      label={dayText(brief.created_at, locale)}
      title={<span id={OPEN_BRIEF}>{brief.campaign}</span>}
      meta={
        <>
          {brief.trend &&
            `${tr("trend.cardTrend", {
              name: brief.trend.name,
              day: dayText(`${brief.trend.first_seen}T00:00:00Z`, locale),
            })} · `}
          {disclosureWords(brief.disclosure, stored)}
        </>
      }
      foot={
        <details className="fold st-sources">
          <summary>{tr("brief.sources", { count: brief.sources.length })}</summary>
          <p>
            {tr("brief.who")}: <Cites cites={brief.audience.cites} sources={brief.sources} />
          </p>
          <p>
            {tr("brief.offer")}: <Cites cites={brief.offer.cites} sources={brief.sources} />
          </p>
          <ol>
            {brief.sources.map((s) => (
              <li key={s.id}>
                {s.text} <span className="st-kind">{sourceWord(s.kind, tr)}</span>
              </li>
            ))}
          </ol>
          {brief.rules > 0 && <p>{tr("brief.rules", { count: brief.rules })}</p>}
        </details>
      }
    >
      <dl className="st-claims">
        <div>
          <dt>{tr("brief.who")}</dt>
          <dd>{brief.audience.text}</dd>
        </div>
        <div>
          <dt>{tr("brief.offer")}</dt>
          <dd>{brief.offer.text}</dd>
        </div>
      </dl>
      {styleLine && <p className="st-note">{styleLine}</p>}
      {watchingUntil && (
        <p className="st-note">
          {tr("brief.watching", { day: dayText(`${watchingUntil}T00:00:00Z`, locale) })}
        </p>
      )}
      <ol className="st-hooks">
        {brief.hooks.map((h) => (
          <li key={h.index} className="st-hook">
            {/* D110: the moment the video shows comes first; a brief from before leads with its hook. */}
            <p className="st-hook-line">{h.idea ?? h.hook}</p>
            <Fold label={tr("brief.details")} className="st-details">
              {h.idea && <p className="st-spoken">{h.hook}</p>}
              {h.opening && (
                <ul className="st-shots">
                  <li>{tr("brief.first_second", { frame: h.opening.first_frame })}</li>
                  <li>{tr("brief.on_screen", { text: h.opening.on_screen_text })}</li>
                  <li>{tr("brief.cta", { cta: h.opening.cta })}</li>
                </ul>
              )}
              {h.bridge && <p className="st-script">{tr("trend.bridge", { bridge: h.bridge })}</p>}
              <p>
                <span className="st-src">{tr("brief.script", { seconds: h.seconds })}</span>
                {h.script}
              </p>
              <ol className="st-shots">
                {h.shots.map((s) => (
                  <li key={s.order}>
                    {s.shot}
                    <span className="st-src">{tr("brief.why", { why: s.why })}</span>
                  </li>
                ))}
              </ol>
              {h.pattern && h.pattern !== "trend_bridge" && (
                <p>{tr("brief.opening", { name: tr(`patterns.${h.pattern}`) })}</p>
              )}
              {h.transition && (
                <p>{tr("trend.transition", { name: tr(`trend.transitions.${h.transition}`) })}</p>
              )}
              {h.opening && (
                <p>
                  {tr("brief.question", { question: h.opening.question })} ·{" "}
                  {tr("brief.payoff", { seconds: h.opening.payoff_at })}
                </p>
              )}
              <Cites cites={h.cites} sources={brief.sources} />
            </Fold>
            {/* The line above says when; no button that can't be pressed until then. */}
            {watchingUntil === null && (
              <div className="st-make">
                <button
                  type="button"
                  className="act"
                  disabled={making !== null}
                  onClick={() => onMake(brief.id, h.index)}
                >
                  {making === `${brief.id}:${h.index}` ? tr("brief.proposing") : tr("brief.make")}
                </button>
              </div>
            )}
          </li>
        ))}
      </ol>
    </SheetCard>
  );
}

/** D102: the trend-bridge form. The trend is described in words; no link or account is taken. */
function TrendForm({
  data,
  busy,
  onWrite,
}: {
  data: StudioData;
  busy: boolean;
  onWrite: (trend: { name: string; format: string; first_seen: string; sound: string }) => void;
}) {
  const { tr } = useTr("studio");
  const [name, setName] = useState("");
  const [format, setFormat] = useState("");
  const [firstSeen, setFirstSeen] = useState(() => new Date().toISOString().slice(0, 10));
  const [sound, setSound] = useState<string>(TREND_SOUNDS[0]);
  // TB-4: Instagram's trending music, read only when asked, never stored.
  const [audio, setAudio] = useState<TrendingAudioView | "loading" | null>(null);
  const readAudio = async () => {
    setAudio("loading");
    try {
      const res = await fetch("/api/studio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "trending_audio" }),
      });
      setAudio(
        res.ok
          ? ((await res.json()) as TrendingAudioView)
          : { status: "failed", sentence: await errorOf(res, tr) },
      );
    } catch {
      setAudio({ status: "failed", sentence: tr("error.generic") });
    }
  };
  const pickSound = (t: TrendingSoundView) => {
    setSound("business_library");
    const line = ` ${t.title}${t.artist ? `, ${t.artist}` : ""}.`;
    setFormat((f) =>
      f.includes(t.title) ? f : `${f.trim()}${line}`.slice(0, TREND_RULES.max_format_chars),
    );
  };
  return (
    <form
      className="st-brief-form"
      onSubmit={(e) => {
        e.preventDefault();
        onWrite({ name, format, first_seen: firstSeen, sound });
      }}
    >
      <p className="st-note st-wide">{tr("trend.lede")}</p>
      <label>
        <span>{tr("trend.name")}</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={TREND_RULES.max_name_chars}
          placeholder={tr("trend.namePlaceholder")}
          autoComplete="off"
          required
        />
      </label>
      <label className="st-wide">
        <span>{tr("trend.format")}</span>
        <textarea
          value={format}
          onChange={(e) => setFormat(e.target.value)}
          maxLength={TREND_RULES.max_format_chars}
          placeholder={tr("trend.formatPlaceholder")}
          rows={2}
          required
        />
      </label>
      <label>
        <span>{tr("trend.firstSeen")}</span>
        <input
          type="date"
          value={firstSeen}
          onChange={(e) => setFirstSeen(e.target.value)}
          required
        />
      </label>
      <label>
        <span>{tr("trend.sound")}</span>
        <select value={sound} onChange={(e) => setSound(e.target.value)}>
          {TREND_SOUNDS.map((s) => (
            <option key={s} value={s}>
              {tr(`trend.sounds.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        className="act"
        disabled={busy || data.brief_allowance.calls_left === 0}
      >
        {busy ? tr("trend.writing") : tr("trend.write")}
      </button>
      <p className="st-note st-wide">
        {tr("trend.firstSeenNote", { days: TREND_RULES.max_age_days })} {tr("trend.soundNote")}
      </p>
      <div className="st-wide">
        <button
          type="button"
          className="act"
          disabled={audio === "loading"}
          onClick={() => void readAudio()}
        >
          {audio === "loading" ? tr("trend.audio.loading") : tr("trend.audio.show")}
        </button>
        {audio !== null && audio !== "loading" && (
          <div className="st-note">
            {audio.status === "not_connected" && <p>{tr("trend.audio.notConnected")}</p>}
            {audio.status === "failed" && <p>{audio.sentence}</p>}
            {audio.status === "refused" && <p>{tr("trend.audio.refused", { why: audio.why })}</p>}
            {audio.status === "read" && audio.sounds.length === 0 && (
              <p>{tr("trend.audio.none")}</p>
            )}
            {audio.status === "read" && audio.sounds.length > 0 && (
              <>
                <p>{tr("trend.audio.lede")}</p>
                <ol className="st-shots">
                  {audio.sounds.map((t) => (
                    <li key={t.audio_id}>
                      {t.title}
                      {t.artist && ` · ${t.artist}`}{" "}
                      <span className="st-src">
                        {t.ads_eligible === true
                          ? tr("trend.audio.cleared")
                          : t.ads_eligible === false
                            ? tr("trend.audio.notCleared")
                            : tr("trend.audio.unknown")}
                      </span>{" "}
                      {t.preview_url && (
                        <a href={t.preview_url} target="_blank" rel="noopener noreferrer">
                          {tr("trend.audio.listen")}
                        </a>
                      )}{" "}
                      {t.ads_eligible === true && (
                        <button type="button" className="st-link" onClick={() => pickSound(t)}>
                          {tr("trend.audio.use")}
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        )}
      </div>
    </form>
  );
}

/* ── P6-03: AI video, three candidates per brief ── */

function VideoCard({
  video,
  briefId,
  busy,
  onPropose,
  onGenerate,
  onPick,
}: {
  video: StudioVideoView;
  briefId: string;
  /** The id being worked on (an item, a proposal or a candidate), or null. */
  busy: string | null;
  onPropose: (itemId: string) => void;
  onGenerate: (proposalId: string) => void;
  onPick: (candidateId: string) => void;
}) {
  const { tr, locale } = useTr("studio");
  const stored = useTr("content.stored").tr;
  const rich = useTranslations("studio");
  const line = videoSetupLine(video.setup, tr);
  const targets = forBrief(video.targets, briefId);
  const sets = forBrief(video.sets, briefId);
  const cash = (m: { amount_minor: number; currency: string }) => formatMinor(m, locale);
  const queue = (chunks: ReactNode) => <Link href="/proposals">{chunks}</Link>;
  // Nothing from this brief to make a clip for yet: the card would only explain itself.
  if (targets.length === 0 && sets.length === 0) return null;
  const listed = videoTargets(targets, video.setup);
  const progressWords = (p: { ready: number; total: number }) => ({
    ready: countText(p.ready, locale),
    total: countText(p.total, locale),
  });
  return (
    <SheetCard
      title={video.setup.available ? tr("video.title") : tr("video.titleOff")}
      meta={
        video.setup.available && video.month
          ? tr("video.month", { spent: cash(video.month.spent), cap: cash(video.month.cap) })
          : undefined
      }
    >
      <p className="st-copy">{line ?? tr("video.realFirst")}</p>
      {listed.length > 0 && (
        <ul className="st-targets">
          {listed.map((t) => {
            const making = t.making_generation_id
              ? sets.find((s) => s.generation_id === t.making_generation_id)
              : undefined;
            return (
              <li key={t.item_id}>
                <p className="st-script">{itemTitle({ title: t.title, channel_label: "" })}</p>
                {making ? (
                  <>
                    <p className="st-note" role="status">
                      {tr("video.making", progressWords(setProgress(making)))}
                    </p>
                    <p className="st-note">{tr("video.makingNote")}</p>
                  </>
                ) : t.pending_proposal_id ? (
                  <p className="st-note">{rich.rich("video.pending", { queue })}</p>
                ) : t.approved_proposal_id ? (
                  <div className="st-make">
                    <button
                      type="button"
                      className="act"
                      disabled={busy !== null}
                      onClick={() => onGenerate(t.approved_proposal_id as string)}
                    >
                      {busy === t.approved_proposal_id
                        ? tr("video.generating")
                        : tr("video.generate")}
                    </button>
                    <span className="st-note">{tr("video.approvedNote")}</span>
                  </div>
                ) : t.refusal ? (
                  <p className="st-note">
                    {tr("video.notOffered", { reason: videoWhy(t.refusal, tr, locale) })}
                  </p>
                ) : (
                  <div className="st-make">
                    <button
                      type="button"
                      className="act"
                      disabled={busy !== null}
                      onClick={() => onPropose(t.item_id)}
                    >
                      {busy === t.item_id
                        ? tr("video.proposing")
                        : tr("video.propose", { cost: t.estimate ? cash(t.estimate) : "-" })}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {sets.map((set) => (
        <section key={set.generation_id} className="st-set">
          <p className="st-src">
            {tr("video.setLabel", { day: dayText(set.created_at, locale) })}
            {set.status === "generating" &&
              ` · ${tr("video.progress", progressWords(setProgress(set)))}`}
            {set.cost && ` · ${tr("video.setCost", { cost: cash(set.cost) })}`}
          </p>
          <ol className="st-candidates">
            {set.candidates.map((c) => (
              <li key={c.id} className={`st-candidate is-${c.status}`}>
                <p className="st-src">
                  {tr("video.candidate", { n: countText(c.ordinal, locale) })} ·{" "}
                  {candidateStateWord(c.status, tr)}
                </p>
                {c.url && (
                  <video src={c.url} controls muted playsInline preload="metadata">
                    {tr("video.noPlayer")}
                  </video>
                )}
                {/* Rule 33: the label is printed with every clip, whatever its state. */}
                <p className="st-ai-label">{disclosureWords(c.label, stored)}</p>
                {c.cost && <p className="st-src">{cash(c.cost)}</p>}
                {c.error && <p className="st-error">{c.error}</p>}
                {c.waiting && <p className="st-note">{videoWhy(c.waiting, tr, locale)}</p>}
                {canPick(set, c) && (
                  <button
                    type="button"
                    className="act"
                    disabled={busy !== null}
                    onClick={() => onPick(c.id)}
                  >
                    {busy === c.id ? tr("video.picking") : tr("video.pick")}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </SheetCard>
  );
}

/* ── the screen ── */

function Frame({ title, children }: { title: ReactNode; children?: ReactNode }) {
  const { tr } = useTr("studio");
  const style = useTr("style").tr;
  return (
    <main className="screen st-screen">
      <PageHead
        title={title}
        aside={
          <Link className="ghost" href="/content#style">
            {style("title")}
          </Link>
        }
      />
      <AdsTabs at="ideas" />
      {children}
      <ToolIntro tool="ads">
        <p>{tr("brief.makeNote")}</p>
        <p>{tr("video.source")}</p>
      </ToolIntro>
    </main>
  );
}

export function StudioScreen() {
  const { tr, locale } = useTr("studio");
  const content = useTr("content").tr;
  const rich = useTranslations("studio");
  const [data, setData] = useState<StudioData | null>(null);
  const [failed, setFailed] = useState<"signed_out" | "error" | null>(null);
  const [reading, setReading] = useState(false);
  const [writing, setWriting] = useState(false);
  const [making, setMaking] = useState<string | null>(null);
  const [videoBusy, setVideoBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<ReactNode>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [movingNotice, setMovingNotice] = useState<MovingNotice>(null);
  const [pressed, setPressed] = useState<{ n: number; item: MarketSeen } | null>(null);

  const load = useCallback(async () => {
    try {
      const { slot } = studioLink(window.location.search);
      const res = await fetch(`/api/studio${slot ? `?slot=${encodeURIComponent(slot)}` : ""}`);
      if (res.status === 401) return setFailed("signed_out");
      if (!res.ok) return setFailed("error");
      setData((await res.json()) as StudioData);
    } catch {
      setFailed("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // P6-03: while a set is being made, ask the server to collect it, then read again.
  const videoMaking = data ? anyMaking(data.video.sets) : false;
  const polls = useRef(0);
  const [pollStopped, setPollStopped] = useState(false);
  useEffect(() => {
    if (!videoMaking) {
      polls.current = 0;
      return;
    }
    const timer = setInterval(() => {
      if (polls.current >= VIDEO_POLL.max_polls) {
        clearInterval(timer);
        setPollStopped(true);
        return;
      }
      polls.current += 1;
      void fetch("/api/studio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "collect_video" }),
      })
        .catch(() => null)
        .then(() => load());
    }, VIDEO_POLL.every_ms);
    return () => clearInterval(timer);
  }, [videoMaking, load]);

  // A dropped connection reads as a failed answer, so a button never stays on "Writing…".
  const post = (body: Record<string, unknown>) =>
    fetch("/api/studio", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => Response.error());

  const research = async (terms: string[], fresh: boolean) => {
    setReading(true);
    setNotice(null);
    const res = await post({ action: "research", terms, fresh });
    if (res.ok) {
      setNotice(
        researchNotice(
          (await res.json()) as { status: string; why: string | null; fresh: boolean },
          tr,
        ),
      );
    } else setNotice(await errorOf(res, tr));
    setReading(false);
    await load();
  };

  /** TASKS-TEDI 160: look at what is moving. The answer is that part of the screen alone. */
  const lookAtMarket = async (again: boolean) => {
    setLooking(true);
    setMovingNotice(null);
    const res = await post({ action: "market", again });
    if (res.ok) {
      const out = (await res.json()) as {
        moving: MarketMovingView;
        wait: MovingNotice;
        failed: boolean;
        read: boolean;
      };
      setData((d) => d && { ...d, moving: out.moving });
      setMovingNotice(out.failed ? "error" : out.read ? null : out.wait);
    } else setMovingNotice("error");
    setLooking(false);
  };
  const buildOn = (item: MarketSeen) => setPressed((b) => ({ n: (b?.n ?? 0) + 1, item }));
  const moving = stillMoving(data?.moving?.items ?? [], pressed?.item ?? null);
  const built = pressed && moving ? { n: pressed.n, item: moving } : null;
  // Gone from a newer read: forgotten, so a later read can't bring it back unasked.
  if (pressed && data?.moving && !moving) setPressed(null);

  const write = async (campaign: string, goalId: string) => {
    setWriting(true);
    setNotice(null);
    const res = await post({
      action: "brief",
      campaign,
      goal_id: goalId,
      ...(built ? { market_id: built.item.id } : {}),
    });
    if (res.ok) {
      const { brief_id } = (await res.json()) as { brief_id: string };
      setShown(brief_id);
      // Not one they pressed while this was being written.
      setPressed((b) => (b?.n === built?.n ? null : b));
      setNotice(tr("notice.written"));
    } else setNotice(await errorOf(res, tr));
    setWriting(false);
    await load();
  };

  const writeTrend = async (trend: {
    name: string;
    format: string;
    first_seen: string;
    sound: string;
  }) => {
    setWriting(true);
    setNotice(null);
    const res = await post({ action: "trend_brief", trend });
    if (res.ok) {
      const { brief_id } = (await res.json()) as { brief_id: string };
      setShown(brief_id);
      setNotice(tr("notice.written"));
    } else setNotice(await errorOf(res, tr));
    setWriting(false);
    await load();
  };

  const make = async (briefId: string, hookIndex: number) => {
    setMaking(`${briefId}:${hookIndex}`);
    setNotice(null);
    const res = await post({
      action: "make",
      brief_id: briefId,
      hook_index: hookIndex,
      ...(data?.slot ? { slot_item_id: data.slot.id } : {}),
    });
    if (res.ok) {
      const { status } = (await res.json()) as { status: string };
      setNotice(
        status === "blocked"
          ? tr("notice.blocked")
          : rich.rich("notice.proposed", {
              queue: (chunks) => <Link href="/proposals">{chunks}</Link>,
            }),
      );
    } else setNotice(await errorOf(res, tr));
    setMaking(null);
  };

  /** P6-03: one AI video action at a time; the server's refusal shown as it said it. */
  const videoAction = async (
    id: string,
    body: Record<string, unknown>,
    ok: (out: Record<string, unknown>) => ReactNode,
  ) => {
    setVideoBusy(id);
    setNotice(null);
    const res = await post(body);
    if (res.ok) setNotice(ok((await res.json()) as Record<string, unknown>));
    else setNotice(await errorOf(res, tr));
    setVideoBusy(null);
    await load();
  };
  const queueLink = (chunks: ReactNode) => <Link href="/proposals">{chunks}</Link>;
  const proposeVideo = (itemId: string) =>
    videoAction(itemId, { action: "propose_video", item_id: itemId }, (out) =>
      out.status === "blocked"
        ? tr("notice.blocked")
        : rich.rich("notice.videoProposed", { queue: queueLink }),
    );
  const generateVideo = (proposalId: string) => {
    // A new set: the studio asks after it for another hour.
    polls.current = 0;
    setPollStopped(false);
    return videoAction(proposalId, { action: "generate_video", proposal_id: proposalId }, (out) =>
      out.status === "generating"
        ? tr("notice.videoSubmitted")
        : out.status === "generated"
          ? tr("notice.videoGenerated")
          : typeof out.note === "string"
            ? out.note
            : tr("error.generic"),
    );
  };
  const pickVideo = (candidateId: string) =>
    videoAction(candidateId, { action: "pick", candidate_id: candidateId }, (out) =>
      out.publish_proposed === true
        ? rich.rich("notice.picked", { queue: queueLink })
        : tr("notice.pickedNoProposal"),
    );

  if (failed === "signed_out") {
    return (
      <Frame title={tr("signedOut.title")}>
        <p className="st-wait">
          {rich.rich("signedOut.copy", {
            intake: (chunks) => <Link href="/start">{chunks}</Link>,
          })}
        </p>
      </Frame>
    );
  }
  if (failed) {
    return (
      <Frame title={tr("error.title")}>
        <p className="st-wait">
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setFailed(null);
              void load();
            }}
          >
            {tr("error.again")}
          </button>
        </p>
      </Frame>
    );
  }
  if (!data) return <Frame title={tr("loading")} />;

  // A brief opened in a tab of its own is named in the address.
  const wanted = shown ?? askedOpen(window.location.search, "brief");
  const brief = data.briefs.find((b) => b.id === wanted) ?? data.briefs[0] ?? null;

  return (
    <Frame title={tr("headline.next")}>
      {notice && (
        <p className="st-notice" role="status">
          {notice}
        </p>
      )}
      {videoMaking && pollStopped && (
        <p className="st-notice" role="status">
          {tr("notice.videoStillMaking")}
        </p>
      )}
      <SheetCard>
        {data.slot && (
          <p className="st-copy st-slot">
            {tr("slot", {
              day: slotDay(data.slot.date, locale),
              channel: channelWord(data.slot.channel_label, content),
            })}
          </p>
        )}
        <BriefForm
          data={data}
          busy={writing}
          built={built}
          onUnbuild={() => setPressed(null)}
          onWrite={write}
        />
        <Fold
          label={tr("trend.title")}
          className="st-trend"
          open={studioLink(window.location.search).trend}
        >
          <TrendForm data={data} busy={writing} onWrite={(t) => void writeTrend(t)} />
        </Fold>
        {data.briefs.length > 1 && (
          <p className="st-note">
            {tr("brief.earlier")}{" "}
            {data.briefs.map((b, i) => (
              <span key={b.id}>
                {i > 0 && " · "}
                <InPlaceLink
                  className="st-link"
                  href={openAt("/studio", { brief: b.id, focus: OPEN_BRIEF })}
                  aria-current={brief?.id === b.id ? "true" : undefined}
                  onOpen={() => setShown(b.id)}
                >
                  {b.campaign} ({dayText(b.created_at, locale)})
                </InPlaceLink>
              </span>
            ))}
          </p>
        )}
      </SheetCard>
      {data.moving && (
        <MovingNow
          moving={data.moving}
          busy={looking}
          notice={movingNotice}
          onLook={(again) => void lookAtMarket(again)}
          onUse={buildOn}
        />
      )}
      {brief && (
        <BriefCard
          brief={brief}
          watchingUntil={data.watching_until}
          making={making}
          onMake={make}
        />
      )}
      {brief && (
        <VideoCard
          video={data.video}
          briefId={brief.id}
          busy={videoBusy}
          onPropose={(id) => void proposeVideo(id)}
          onGenerate={(id) => void generateVideo(id)}
          onPick={(id) => void pickVideo(id)}
        />
      )}
      <OwnClips />
      {/* How their own ads did, above what others in the trade keep running. */}
      <Figures keys={["ads", "duel"]} className="two" />
      <NicheAds niche={data.niche} busy={reading} onRead={research} />
    </Frame>
  );
}
