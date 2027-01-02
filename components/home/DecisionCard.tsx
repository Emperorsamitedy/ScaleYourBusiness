"use client";

// One waiting decision, decided where it is shown: on Home's "Needs you",
// and under the reply that drafted it (the owner, 2026-11-17: the yes may
// be an exchange with the assistant, as long as it stays an approval). The
// two answers are equal (ux-spec §8), a decline takes a reason, and both go
// through PUT /api/proposals, the queue's own path: the same checks, the
// same decision log, the yes recorded with the signed-in person's name
// (rule 12). A role that may not decide (idea 52: a viewer) sees the two
// answers off and one sentence saying why, as in the queue. Nothing here
// runs anything.
//
// With `onReview` (Home, 2026-11-17) the title and "Open" open the
// decision in place for a full read (components/proposals/ReviewSheet.tsx);
// without it the card links to the proposal's own page, as before. Either way
// it is a link: a middle click opens that page in a new tab (TASKS-TEDI 128).

import { summaryHead } from "./format";
import { useId, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRole } from "../auth/RoleContext";
import type { ReasonChip } from "../proposals/queue-model";
import {
  NOTHING_BEFORE,
  REASON_CHIPS,
  activeChip,
  applyReasonChip,
  changeLines,
  chipLabel,
  consequence,
  heldAt,
  linesShown,
} from "../proposals/queue-model";
import type { ChangeLine, PostOutlook } from "../proposals/queue-model";
import type { TikTokSeen } from "../../lib/content/tiktok-card";
import { TikTokSeenLines, seenBody } from "../proposals/TikTokSeen";
import { rulesQuoted } from "../../lib/proposals/rules-to-weigh";
import { useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import { Fold } from "../sheet/Fold";

/**
 * Only a finding to look into is shortened, with its figures one press away.
 * What a yes orders, spends or publishes is always shown whole beside the button.
 */
export const cardTitle = ({ summary, detail }: { summary: string; detail?: unknown }): string =>
  typeof detail === "object" && detail !== null && "metric_key" in detail && "run_days" in detail
    ? summaryHead(summary)
    : summary;

/** A page's words now and after, whole, when a yes changes them: read before it is given. */
const wordsOf = (detail: unknown): { find: string; replace: string } | null => {
  const d = (typeof detail === "object" && detail !== null ? detail : {}) as Record<
    string,
    unknown
  >;
  return typeof d.find === "string" && typeof d.replace === "string"
    ? { find: d.find, replace: d.replace }
    : null;
};

/** A post's own time, which a yes given here keeps. */
const postTimeOf = (detail: unknown): string | null => {
  const at = (detail as { publish_at?: unknown } | null | undefined)?.publish_at;
  return typeof at === "string" ? at : null;
};

/** What a yes adds, one under the other. */
const NewLines = ({ lines }: { lines: readonly ChangeLine[] }) => (
  <dl className="hd-words hd-new">
    {lines.map((l, i) => (
      <div key={`${i}:${l.line}`}>
        <dt>{l.line}</dt>
        <dd>
          {l.after}
          {l.sub && <span className="hd-new-sub">{l.sub}</span>}
        </dd>
      </div>
    ))}
  </dl>
);

export interface DecisionLike {
  id: string;
  action: { kind?: string; summary: string; detail?: unknown };
}

export type Answer = "approve" | "reject";

export function DecisionCard({
  proposal,
  range,
  by,
  signedIn,
  tiktok,
  outlook,
  onDecided,
  onReview,
}: {
  proposal: DecisionLike;
  /** The money range, already in words, or null when the proposal states none. */
  range: string | null;
  /** "decide by 12 Nov", or null. */
  by: string | null;
  /** Deciding is recorded with a name, so it needs a signed-in person. Null while that is not known yet: the answers stay, and the route refuses whoever may not. */
  signedIn: boolean | null;
  /** What a yes to this TikTok post covers, from the queue; nothing for any other proposal. */
  tiktok?: TikTokSeen | undefined;
  /** Why this post won't go out when approved, from the queue (TASKS-TEDI 182). */
  outlook?: PostOutlook | undefined;
  /** After a recorded answer; the caller re-reads the queue. */
  onDecided: (id: string, answer: Answer) => void;
  /** Opens the decision in place for a full read. */
  onReview?: (id: string) => void;
}) {
  // One proposal can stand on a page twice (under Lex's reply and in the list): the ids stay apart.
  const uid = useId();
  const t = useTranslations("proposals");
  const { tr, locale } = useTr("proposals");
  const { tr: h } = useTr("home");
  const qw = useTr("queueWords");
  /** Why this role can't decide, or null when it may. */
  const why = useRole().why("proposals.decide");
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<Answer | null>(null);
  const chip = activeChip(reason, tr);
  const p = proposal;
  const words = wordsOf(p.action.detail);
  const held = heldAt(outlook, postTimeOf(p.action.detail));
  // What a yes posts, orders or prepares, whole, beside the button that gives it.
  const lines = changeLines(p.action, undefined, qw);
  const rules = rulesQuoted(p.action);
  const added = lines?.every((l) => l.before === NOTHING_BEFORE) ? lines : null;
  const shown = linesShown(p.action);
  const rest = added?.slice(shown) ?? [];

  const decide = async (answer: Answer) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/proposals", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ids: [p.id],
          decision: answer,
          ...(answer === "reject" ? { reason: reason.trim() } : {}),
          ...(answer === "approve" && tiktok ? seenBody([p.id], { [p.id]: tiktok }) : {}),
        }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        decided?: string[];
        failed?: { error: string }[];
        error?: string;
      };
      if (!j.decided?.includes(p.id)) {
        setNotice(
          t("card.notRecorded", { error: j.failed?.[0]?.error ?? j.error ?? t("card.wrong") }),
        );
        return;
      }
      setRecorded(answer);
      setDeclining(false);
      onDecided(p.id, answer);
    } catch {
      setNotice(t("card.notRecorded", { error: t("card.wrong") }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="hd" aria-label={t("decide.label")}>
      {by && <p className="hd-lab">{by}</p>}
      {onReview ? (
        <InPlaceLink
          className="hd-title hd-title-btn"
          href={`/proposals/${p.id}`}
          onOpen={() => onReview(p.id)}
        >
          {cardTitle(p.action)}
        </InPlaceLink>
      ) : (
        <p className="hd-title">{cardTitle(p.action)}</p>
      )}
      {words && (
        <dl className="hd-words">
          <dt>{t("change.before")}</dt>
          <dd>{words.find}</dd>
          <dt>{t("change.after")}</dt>
          <dd>{words.replace}</dd>
        </dl>
      )}
      {added && <NewLines lines={added.slice(0, shown)} />}
      {rest.length > 0 && (
        <Fold summary={t("change.showRest", { count: rest.length })}>
          <NewLines lines={rest} />
        </Fold>
      )}
      <TikTokSeenLines seen={tiktok} />
      {range && <p className="hd-amt fig">{range}</p>}
      {recorded ? (
        <p className="hd-done" role="status">
          <span className={`flag ${recorded === "approve" ? "ok" : "low"}`}>
            {recorded === "approve" ? h("feed.tag.approved") : h("feed.tag.declined")}
          </span>{" "}
          {h("decide.recorded")}
        </p>
      ) : signedIn === false ? (
        <p className="hd-note">
          {t("card.needSignIn")}{" "}
          <Link href={`/login?next=${encodeURIComponent("/home")}`}>
            {t("card.signInToDecide")}
          </Link>
        </p>
      ) : (
        <>
          {/* Their own rule that code can't check is read before the yes, here as in the queue. */}
          {rules && <p className="hd-rule">{t("evidence.manual", { limits: rules })}</p>}
          <div className="hd-pair">
            <button
              type="button"
              className="hd-btn"
              disabled={busy || why !== null}
              onClick={() => void decide("approve")}
            >
              {consequence(p.action, tr, locale)}
            </button>
            <button
              type="button"
              className="hd-btn"
              disabled={busy || why !== null}
              aria-expanded={declining}
              onClick={() => setDeclining((d) => !d)}
            >
              {t("decide.decline")}
            </button>
          </div>
          {held && <p className="hd-note">{held}</p>}
          {why && (
            <p className="hd-note" role="note">
              {why}
            </p>
          )}
          {declining && (
            <div className="hd-panel">
              <p className="hd-panel-lab" id={`${uid}-why`}>
                {t("reason.why")}
              </p>
              <div className="hd-chips" role="group" aria-labelledby={`${uid}-why`}>
                {REASON_CHIPS.map((c: ReasonChip) => (
                  <button
                    key={c}
                    type="button"
                    className="hd-chip"
                    aria-pressed={chip === c}
                    onClick={() => setReason(applyReasonChip(reason, c, tr))}
                  >
                    {chipLabel(c, tr)}
                  </button>
                ))}
              </div>
              <label className="sr-only" htmlFor={`${uid}-reason`}>
                {t("reason.label")}
              </label>
              <textarea
                id={`${uid}-reason`}
                className="hd-text"
                placeholder={t("reason.placeholder")}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <p className="hd-panel-foot">{t("card.declineFoot")}</p>
              <div className="hd-record">
                <button
                  type="button"
                  className="hd-btn"
                  disabled={busy || reason.trim() === ""}
                  aria-describedby={reason.trim() === "" ? `${uid}-first` : undefined}
                  onClick={() => void decide("reject")}
                >
                  {t("reason.record")}
                </button>
                {reason.trim() === "" && (
                  <span className="hd-note" id={`${uid}-first`}>
                    {t("reason.first")}
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {notice && (
        <p className="hd-notice" role="alert">
          {notice}
        </p>
      )}
      {onReview ? (
        !recorded && (
          <InPlaceLink
            className="hd-more"
            href={`/proposals/${p.id}`}
            onOpen={() => onReview(p.id)}
          >
            {h("decide.open")}
          </InPlaceLink>
        )
      ) : (
        <Link className="hd-more" href={`/proposals/${p.id}`}>
          {h("decide.open")}
        </Link>
      )}
    </article>
  );
}
