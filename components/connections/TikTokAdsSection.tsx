"use client";

// TikTok Ads on /connections — TikTok Ads (2026-11-08), rule 13.
//
// Its own section under write access, because TikTok can't separate
// reading campaigns from changing them: an advertiser grants an app its
// whole permission list, so SYB holds both as one consent. The card says
// that plainly, renders the registry's consent lines verbatim, asks for a
// typed word before sending the owner to TikTok, and revokes in one confirmed
// click. When the server has no TikTok app it says only that it isn't available
// yet: what is missing there is /ops' to say (lib/ops/readiness).
//
// The section's words are the "connections.tiktokAds" catalogue. The word to
// type is consent-word.ts's; the consent lines are said in the reader's language, with
// the registry's English the consent's hash covers beside them (ConsentRecord).

import { useEffect, useState } from "react";
import { isTikTokReason } from "../../lib/tiktok/reasons";
import { consentWord, consentWordMatches } from "../../lib/execution/consent-word";
import { ConsentFold } from "./ConsentFold";
import { ConsentRecord } from "./ConsentRecord";
import { FixNote, FixSteps, NotAvailable, SignInSteps, WithSteps, useSteps } from "./ConnectSteps";
import type { FixPoint, FixStep } from "./fix";
import { heldAt, reasonAt } from "./fix";
import { nowKey } from "./openings";
import { bold, useCn, useSaid } from "./useCn";
import { joinSentences, storedDay } from "./words";

export interface TikTokView {
  label: string;
  configured: boolean;
  missing: string[];
  consent: string[];
  scopes: string[];
  confirm_phrase: string;
  connection: {
    id: string;
    status: "connected" | "paused" | "failed" | "disconnected";
    granted_scopes: string[];
    last_error: string | null;
    created_at: string;
  } | null;
  advertisers: number | null;
  last_read: string | null;
}

/** What TikTok's redirect back to /connections says, read once from the URL. */
function readReturn(): { kind: string; reason: string | null } | null {
  const q = new URLSearchParams(window.location.search);
  const kind = q.get("tiktokads");
  if (kind !== "connected" && kind !== "cancelled" && kind !== "error") return null;
  return { kind, reason: q.get("reason") };
}

function clearReturn(): void {
  const url = new URL(window.location.href);
  for (const key of ["tiktokads", "reason"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

/** The title of this section: links lead to it. */
const TITLE = "cn-ttads-title";

export function TikTokAdsSection({
  view,
  onChanged,
}: {
  view: TikTokView;
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useCn("connections.tiktokAds");
  const { t: tc } = useCn();
  const said = useSaid();
  const steps = useSteps();
  /** Where a sign-in that came back without connecting is put right. */
  const [fix, setFix] = useState<FixPoint | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const connectedNow = () => joinSentences([t("connected"), tc(nowKey("tiktok_ads"))], locale);
  const showStep = (step: FixStep) => {
    setOpen(true);
    steps.show(step);
  };

  useEffect(() => {
    const back = readReturn();
    if (back === null) return;
    clearReturn();
    if (back.kind === "connected") setNotice(connectedNow());
    else if (back.kind === "cancelled") {
      setNotice(t("youCancelled"));
    } else {
      // A code from the closed set, never text from the URL.
      setError(t(isTikTokReason(back.reason) ? `reason.${back.reason}` : "reason.generic"));
      setFix(reasonAt(back.reason));
    }
  }, []);

  const c = view.connection;
  const status = (s: string) => (t.has(`status.${s}`) ? t(`status.${s}`) : s);
  const confirmed = consentWordMatches(typed);
  const revoke = async () => {
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/connections/tiktok", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: c.id }),
      });
      const payload = (await res.json().catch(() => null)) as { error?: unknown } | null;
      if (!res.ok) {
        setError(typeof payload?.error === "string" ? said(payload.error) : t("revokeFailed"));
        return;
      }
      setConfirmRevoke(false);
      setNotice(t("revoked"));
      await onChanged();
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(false);
    }
  };

  const granting = c === null && view.configured && open;
  if (c === null && !view.configured) return <NotAvailable titleId={TITLE} label={t("label")} />;

  const consent = (
    <ConsentFold of="tiktok_ads" open={c === null && open}>
      <p className="cn-note">{t("nothingWritten")}</p>
      {c !== null && <p className="cn-note">{t("revokeNote")}</p>}
      <p className="cn-note">{t("whyOne")}</p>
      <ul className="cn-consent">
        {view.consent.map((line) => (
          <li key={line}>
            <span className="cn-consent-why">{said(line)}</span>
          </li>
        ))}
      </ul>
      <ConsentRecord lines={view.consent} />
      {c === null && <p className="cn-note">{t("tiktokScreen")}</p>}
    </ConsentFold>
  );
  return (
    <div className="cn-write cn-email-wrap" aria-label={view.label}>
      <section className="cs cn-write-card cn-email" aria-labelledby={TITLE}>
        <header className="cs-head cn-write-head">
          <div>
            <h2 className="cs-title" id={TITLE}>
              {t("label")}
            </h2>
            <p className="cn-wp-state">
              {c
                ? t("consentedOn", {
                    day: storedDay(c.created_at, locale),
                    status: status(c.status),
                  })
                : t("notGranted")}
            </p>
          </div>
          {c === null && (
            <button
              type="button"
              className="prop-btn"
              aria-expanded={open}
              aria-controls="cn-grant-tiktok-ads"
              onClick={() => setOpen(!open)}
            >
              {open ? t("close") : t("connect")}
            </button>
          )}
        </header>
        <div className="cs-body cn-write-body">
          <div className="cn-wp">
            {!granting && consent}
            {c !== null && (
              <div className="cn-wp-detail">
                <dl className="cn-facts">
                  {view.advertisers !== null && (
                    <>
                      <dt>{t("fact.adAccounts")}</dt>
                      <dd>{view.advertisers.toLocaleString(locale)}</dd>
                    </>
                  )}
                  <dt>{t("fact.lastRead")}</dt>
                  <dd>{view.last_read ? storedDay(view.last_read, locale) : t("fact.notYet")}</dd>
                </dl>
                {c.last_error && (
                  <div className="cn-wrong">
                    <p className="cn-error">{said(c.last_error)}</p>
                    <FixSteps
                      id="tiktok_ads"
                      point={heldAt(c.status, c.last_error)}
                      written={<SignInSteps id="tiktok_ads" platform="TikTok" />}
                    />
                  </div>
                )}
                <div className="cn-acts">
                  {confirmRevoke ? (
                    <>
                      <span className="cn-note">{t("revokeAsk")}</span>
                      <button
                        type="button"
                        className="ghost"
                        disabled={busy}
                        onClick={() => void revoke()}
                      >
                        {busy ? t("revoking") : t("yesRevoke")}
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => setConfirmRevoke(false)}
                      >
                        {t("keepIt")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="ghost"
                      disabled={busy}
                      onClick={() => setConfirmRevoke(true)}
                    >
                      {t("revoke")}
                    </button>
                  )}
                </div>
              </div>
            )}
            {granting && (
              <div className="cn-wp-detail" id="cn-grant-tiktok-ads">
                <WithSteps
                  id="tiktok_ads"
                  steps={steps}
                  written={<SignInSteps id="tiktok_ads" platform="TikTok" />}
                >
                  {consent}
                  <form
                    className="cn-form"
                    method="post"
                    action="/api/connections/tiktok/start"
                    onSubmit={() => setLeaving(true)}
                  >
                    <label className="cn-field">
                      <span className="cn-field-label">
                        {t.rich("typeToConfirm", { ...bold, phrase: consentWord(locale) })}
                      </span>
                      <input
                        className="cn-input"
                        type="text"
                        name="confirmation"
                        autoComplete="off"
                        spellCheck={false}
                        value={typed}
                        onChange={(e) => setTyped(e.target.value)}
                        // Locked, not disabled: a disabled field is left out of the form it submits.
                        readOnly={leaving}
                      />
                    </label>
                    <button className="next" type="submit" disabled={leaving || !confirmed}>
                      {leaving ? t("opening") : t("signIn")}
                    </button>
                  </form>
                </WithSteps>
              </div>
            )}
            {error !== null && (
              <div role="alert">
                <p className="cn-error">{error}</p>
                {c === null && <FixNote id="tiktok_ads" point={fix} onStep={showStep} />}
              </div>
            )}
            {notice !== null && (
              <p className="cn-notice" aria-live="polite">
                {notice}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
