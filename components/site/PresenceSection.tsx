"use client";

// Where customers can find the business (TASKS-PRESENCE.md P-1 to P-3), on
// the Website page. Four places, each found, not there yet or not known, with
// the fact it was read from; for each thing that is missing, what ScaleX
// would build and a button that proposes it (the yes itself is given in the
// queue, like every proposal); and the one-page site ScaleX drafted from the
// fact sheet, in a frame with every permission off.
//
// Shown only when something is missing or not known. Nothing here creates an
// account, takes a password or puts the page on the web: the owner makes
// each account on the platform's own site with the guided set-up, and the
// page goes public only once where it lives is chosen and the real-write
// gate is open.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { BasisHow, PresenceState, PresenceTarget } from "../../lib/presence/detect";
import { PRESENCE_TARGETS, TARGET_KINDS } from "../../lib/presence/detect";
import type { SiteDraft } from "../../lib/presence/site";
import { renderSiteHtml } from "../../lib/presence/site";
import { Fold } from "../sheet/Fold";
import { useTr } from "../sheet/useTr";

interface View {
  states: PresenceState[];
  site: SiteDraft;
  proposals: Partial<Record<PresenceTarget, { id: string; status: string; taken_down: boolean }>>;
  /** The page ScaleX hosts for the business (P-4a), or null. */
  live: { slug: string; published_at: string } | null;
}

/** Which sentence says how a state was read. */
const BASIS_KEY: Readonly<Record<BasisHow, string>> = {
  connected: "basis.connected",
  hosted: "basis.hosted",
  sales_channel: "basis.salesChannel",
  platforms_answer: "basis.platforms",
  own_words: "basis.ownWords",
  website_answer: "basis.websiteAnswer",
  website_answer_no_address: "basis.noAddress",
  website_answer_is_social: "basis.isSocial",
  physical_only: "basis.physicalOnly",
  social_answer_names: "basis.socialNames",
  social_answer_names_other: "basis.socialOther",
  said_unknown: "basis.saidUnknown",
  skipped: "basis.skipped",
  not_asked: "basis.notAsked",
};

/** The proposal statuses the card words; anything else reads as waiting. */
const STATUS_KEY: Readonly<Record<string, string>> = {
  pending: "status.pending",
  approved: "status.approved",
  executed: "status.approved",
  rejected: "status.rejected",
  blocked: "status.blocked",
  changes_requested: "status.pending",
};

export function PresenceSection() {
  const { tr, locale } = useTr("presence");
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/presence");
    if (!res.ok) return;
    setView((await res.json()) as View);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!view) return null;
  const open = view.states.filter((s) => s.state !== "present");
  const website = view.proposals.website;
  const canPublish =
    !view.live &&
    website?.taken_down !== true &&
    (website?.status === "approved" || website?.status === "executed");
  if (open.length === 0 && !view.live && !canPublish) return null;

  /** Publish now or take down: both run through the engine on the server. */
  const act = async (action: "publish" | "take_down") => {
    setBusy(action);
    setNotice(null);
    const res = await fetch("/api/presence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const j = (await res.json().catch(() => ({}))) as { error?: string; status?: string };
    setBusy(null);
    if (!res.ok) {
      setNotice(j.error ?? tr("failed"));
      return;
    }
    setNotice(
      action === "take_down"
        ? tr("live.takenDown")
        : j.status === "succeeded"
          ? tr("live.published")
          : tr("live.notYet"),
    );
    await load();
  };
  const address = view.live ? `${window.location.origin}/s/${view.live.slug}` : null;

  const missing = (target: PresenceTarget) =>
    view.states.filter((s) => TARGET_KINDS[target].includes(s.kind) && s.state === "missing");

  const propose = async (target: PresenceTarget) => {
    setBusy(target);
    setNotice(null);
    const res = await fetch("/api/presence", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target }),
    });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      setNotice(j.error ?? tr("failed"));
      return;
    }
    setNotice(tr("proposed"));
    await load();
  };

  const siteHtml =
    view.site.ready && missing("website").length > 0
      ? renderSiteHtml(
          view.site,
          {
            offers: tr("site.offers"),
            hours: tr("site.hours"),
            findUs: tr("site.findUs"),
            label: tr("site.label"),
            directions: tr("site.directions"),
            instagram: tr("site.instagram"),
            closed: tr("site.closed"),
            openNow: tr("site.openNow"),
            closesAt: tr("site.closesAt", { time: "{time}" }),
            closedNow: tr("site.closedNow"),
            opensAt: tr("site.opensAt", { time: "{time}" }),
            opensDay: tr("site.opensDay", { day: "{day}", time: "{time}" }),
          },
          locale,
        )
      : null;

  return (
    <section className="pr-card" aria-labelledby="pr-title">
      <h2 id="pr-title" className="pr-title">
        {tr("title")}
      </h2>

      {view.live && address && (
        <div className="pr-live">
          <p className="pr-build-title">{tr("live.title")}</p>
          <p>
            <a href={address} target="_blank" rel="noopener noreferrer">
              {address}
            </a>
          </p>
          <p className="pr-who">{tr("live.note")}</p>
          <button
            type="button"
            className="pr-takedown"
            disabled={busy !== null}
            onClick={() => void act("take_down")}
          >
            {busy === "take_down" ? tr("live.working") : tr("live.takeDown")}
          </button>
        </div>
      )}
      {canPublish && (
        <div className="pr-live">
          <p className="pr-build-title">{tr("live.readyTitle")}</p>
          <p className="pr-who">{tr("live.readyNote")}</p>
          <button
            type="button"
            className="prop-btn pr-propose"
            disabled={busy !== null}
            onClick={() => void act("publish")}
          >
            {busy === "publish" ? tr("live.working") : tr("live.publish")}
          </button>
        </div>
      )}

      <ul className="pr-places">
        {view.states.map((s) => (
          <li key={s.kind} className={`pr-place ${s.state}`}>
            <span className="pr-name">{tr(`place.${s.kind}`)}</span>
            <span className="pr-state">{tr(`state.${s.state}`)}</span>
            <span className="pr-basis">
              {tr(BASIS_KEY[s.basis.how], { quote: s.basis.quote ?? "" })}
              {s.state === "unknown" && (
                <>
                  {" "}
                  <Link href={`/intake?ask=${encodeURIComponent(s.question)}`}>{tr("answer")}</Link>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>

      {PRESENCE_TARGETS.filter((t) => missing(t).length > 0).map((target) => {
        const p = view.proposals[target];
        // A page taken down may be proposed again (P-4a); so may one that expired.
        const settled = p && p.status !== "expired" && !p.taken_down;
        return (
          <div key={target} className="pr-build">
            <h3 className="pr-build-title">{tr(`build.${target}.title`)}</h3>
            {p?.taken_down && <p className="pr-status">{tr("live.downNote")}</p>}
            {/* What the yes does is said beside the button; what is made, one press away. */}
            <p className="pr-who">{tr(`build.${target}.yes`)}</p>
            {settled ? (
              <p className="pr-status">
                {tr(STATUS_KEY[p.status] ?? "status.pending")}{" "}
                <Link href="/proposals">{tr("openQueue")}</Link>
              </p>
            ) : (
              <button
                type="button"
                className="prop-btn pr-propose"
                disabled={busy !== null}
                onClick={() => void propose(target)}
              >
                {busy === target ? tr("proposing") : tr("propose")}
              </button>
            )}
            <Fold>
              <p>{tr(`build.${target}.what`)}</p>
              <p>{tr(`build.${target}.who`)}</p>
              {target === "meta" && (
                <p>
                  <Link href="/connections?guide=page">{tr("guide")}</Link>
                </p>
              )}
            </Fold>
            {target === "website" && (
              <Fold summary={tr("site.see")}>
                {siteHtml ? (
                  <>
                    <p className="pr-private">{tr("site.private")}</p>
                    <iframe
                      className="pr-frame"
                      title={tr("site.frame")}
                      sandbox=""
                      srcDoc={siteHtml}
                    />
                  </>
                ) : (
                  <p>{tr("site.notReady")}</p>
                )}
                {view.site.gaps.length > 0 && (
                  <ul className="pr-gaps">
                    {view.site.gaps.map((g) => (
                      <li key={g.key}>
                        {tr(`gap.${g.key}`)}{" "}
                        <Link href={`/intake?ask=${encodeURIComponent(g.question)}`}>
                          {tr("answer")}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Fold>
            )}
          </div>
        );
      })}

      {notice && (
        <p className="pr-notice" aria-live="polite">
          {notice}
        </p>
      )}
    </section>
  );
}
