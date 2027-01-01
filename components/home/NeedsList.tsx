"use client";

// Home's "Needs you" (docs/DASHBOARD-OVERHAUL.md C4, C8): the waiting
// decisions, each answered in place or opened for a full read; then, as
// quiet rows, what else wants the owner (a connection that needs fixing,
// support tickets left open), each a link: what the bell counts too
// (nav/attention.ts). A tight week is the money picture's headline, not said again here. When nothing waits it
// says so, and offers the next steps worked out from what Home already
// read (next-steps.ts). It is drawn only once the queue has been read: an
// unread queue is never "nothing needs you".

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { NavCounts } from "../../app/api/nav/route";
import type { PostOutlook } from "../proposals/queue-model";
import type { TikTokSeen } from "../../lib/content/tiktok-card";
import type { AppLocale } from "../../lib/i18n/locales";
import { solvingHref } from "../trust/ledger";
import { DecisionCard } from "./DecisionCard";
import type { Answer, DecisionLike } from "./DecisionCard";
import { moneyRange, shortDay } from "./format";
import type { Ranked } from "./home-model";
import type { PendingLike } from "./home-model";
import type { NextStep } from "./next-steps";
import { NEXT_HREF } from "./next-steps";

type Waiting = PendingLike & DecisionLike & { expires_at?: string | null };

export function NeedsList<P extends Waiting>({
  ranked,
  total,
  signedIn,
  tiktok,
  outlook,
  fixing,
  support,
  plan,
  solving,
  steps,
  open,
  locale,
  onDecided,
  onReview,
}: {
  /** The decisions shown, the largest money range first. */
  ranked: readonly Ranked<P>[];
  /** How many wait in all; null when unknown. */
  total: number | null;
  signedIn: boolean | null;
  /** What a yes to each waiting TikTok post covers (GET /api/proposals). */
  tiktok?: Readonly<Record<string, TikTokSeen>> | undefined;
  /** Why a waiting post won't go out when approved (GET /api/proposals). */
  outlook?: Readonly<Record<string, PostOutlook>> | undefined;
  /** Connected platforms that need fixing. */
  fixing: number;
  /** Support tickets waiting for a person. */
  support: number;
  /** The marketing plan waits for a yes, or for its test to be read. */
  plan: number;
  /** Findings being solved: a question to answer, or a plan to start. */
  solving: NonNullable<NavCounts["solving"]>;
  steps: readonly NextStep[];
  /** Questions still open, for the step that says how many. */
  open: number;
  locale: AppLocale;
  onDecided: (id: string, answer: Answer) => void;
  onReview: (id: string) => void;
}) {
  const t = useTranslations("home");
  const nav = useTranslations("nav");
  const rows = fixing > 0 || support > 0 || plan > 0 || solving.length > 0;
  const quiet = ranked.length === 0 && !rows;
  return (
    <>
      {ranked.length > 0 && (
        <div className="home-cards">
          {ranked.map(({ proposal: p, range: r }) => (
            <DecisionCard
              key={p.id}
              proposal={p}
              range={r ? moneyRange(r, locale) : null}
              by={p.expires_at ? t("decisions.by", { date: shortDay(p.expires_at, locale) }) : null}
              signedIn={signedIn}
              tiktok={tiktok?.[p.id]}
              outlook={outlook?.[p.id]}
              onDecided={onDecided}
              onReview={onReview}
            />
          ))}
        </div>
      )}
      {rows && (
        <ul className="home-attn">
          {solving.map((s) => (
            <li key={s.id}>
              <p>
                {nav(s.status === "asking" ? "bell.solvingAsking" : "bell.solvingReady", {
                  title: s.title,
                })}
              </p>
              <Link className="home-btn" href={solvingHref(s.id)}>
                {nav("item.report")}
              </Link>
            </li>
          ))}
          {fixing > 0 && (
            <li>
              <p>{t("needs.fixing", { count: fixing })}</p>
              <Link className="home-btn" href="/connections">
                {nav("item.connections")}
              </Link>
            </li>
          )}
          {support > 0 && (
            <li>
              <p>{nav("bell.support", { count: support })}</p>
              <Link className="home-btn" href="/support">
                {nav("item.support")}
              </Link>
            </li>
          )}
          {plan > 0 && (
            <li>
              <p>{nav("bell.plan", { count: plan })}</p>
              <Link className="home-btn" href="/plan">
                {nav("item.plan")}
              </Link>
            </li>
          )}
        </ul>
      )}
      {quiet && <p className="home-empty">{t("needs.empty")}</p>}
      {steps.length > 0 && (
        <section className="home-next" aria-labelledby="home-next-label">
          <p className="cs-label" id="home-next-label">
            {t("next.label")}
          </p>
          <ul>
            {steps.map((s) => (
              <li key={s}>
                <p>{t(`next.${s}.text`, { count: open })}</p>
                <Link className="home-btn" href={NEXT_HREF[s]}>
                  {t(`next.${s}.go`)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {total !== null && total > ranked.length && (
        <Link className="home-more" href="/proposals">
          {t("needs.all", { count: total })}
        </Link>
      )}
    </>
  );
}
