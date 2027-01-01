"use client";

// TikTok posting on /connections — 2026-11-08, rule 13.
//
// Its own part of its platform's row: what SYB may post (the registry's
// consent lines, verbatim), that TikTok's API can't delete a post, what
// TikTok allows until it has audited SYB's app (everything private, "only
// me"), a typed word before sending the owner to TikTok, and revoke in one
// confirmed click. The word to
// type is consent-word.ts's; the consent lines are said in the reader's language, with
// the registry's English the consent's hash covers beside them (ConsentRecord).

import { useEffect, useState } from "react";
import { consentWord, consentWordMatches } from "../../lib/execution/consent-word";
import { ConsentFold } from "./ConsentFold";
import { ConsentRecord } from "./ConsentRecord";
import { FixNote, NotAvailable, SignInSteps, WithSteps, useSteps } from "./ConnectSteps";
import type { FixPoint, FixStep } from "./fix";
import { canSignIn, heldAt, reasonAt } from "./fix";
import { ChangeHead } from "./ChangeHead";
import { nowKey } from "./openings";
import { Refusal } from "./Refusal";
import { bold, useCn, useSaid } from "./useCn";
import { connectedLine } from "./words";

export interface TikTokPostingView {
  label: string;
  configured: boolean;
  /** Why approved posts aren't sent there today, in the reader's words; null when they go out. */
  held: string | null;
  audited: boolean;
  consent: string[];
  scope: string;
  readback_scopes: string[];
  confirm_phrase: string;
  connection: {
    id: string;
    status: "connected" | "paused" | "failed" | "disconnected";
    last_error: string | null;
    created_at: string;
  } | null;
  account: { nickname: string | null; username: string | null } | null;
}

const REASONS = new Set([
  "start_here",
  "signed_out",
  "owner_only",
  "unavailable",
  "phrase",
  "already_connected",
  "start_again",
  "foreign",
  "tiktok_error",
  "scope",
  "tiktok_refused",
  "internal",
]);

/** What TikTok's redirect back to /connections says, read once from the URL. */
function readReturn(): { kind: string; reason: string | null } | null {
  const q = new URLSearchParams(window.location.search);
  const kind = q.get("tiktok");
  if (kind !== "connected" && kind !== "cancelled" && kind !== "error") return null;
  return { kind, reason: q.get("reason") };
}

function clearReturn(): void {
  const url = new URL(window.location.href);
  for (const key of ["tiktok", "reason"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

/** The title of this section: links lead to it. */
export const TIKTOK_TITLE = "cn-tiktok-title";

export function TikTokPostingSection({
  view,
  onChanged,
}: {
  view: TikTokPostingView;
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useCn("connections.tiktok");
  const { t: tw } = useCn("connections.write");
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

  // Until TikTok has checked ScaleX, a video doesn't go out to the public.
  const connectedNow = () =>
    connectedLine(
      t("connected"),
      view.audited ? tc(nowKey("tiktok_publish")) : t("postsForNow"),
      view.held === null,
      locale,
    );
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
      setError(
        t(back.reason && REASONS.has(back.reason) ? `reason.${back.reason}` : "reason.generic"),
      );
      setFix(reasonAt(back.reason));
    }
  }, []);

  const c = view.connection;
  // Stopped: the platform refused its sign-in, and the same consent is asked for again (P3-24b).
  const grantable = canSignIn(c);
  const signInAgain = c !== null && heldAt(c.status, c.last_error) === "sign_in";
  const confirmed = consentWordMatches(typed);
  const who =
    view.account?.nickname ?? (view.account?.username ? `@${view.account.username}` : null);

  const revoke = async () => {
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/connections/tiktok-posting", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: c.id }),
      });
      const payload = (await res.json().catch(() => null)) as {
        error?: unknown;
        revoked_on_tiktok?: unknown;
      } | null;
      if (!res.ok) {
        setError(typeof payload?.error === "string" ? said(payload.error) : t("revokeFailed"));
        return;
      }
      setConfirmRevoke(false);
      setNotice(payload?.revoked_on_tiktok === true ? t("revoked") : t("revokedHereOnly"));
      await onChanged();
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(false);
    }
  };

  const granting = grantable && view.configured && open;
  if (c === null && !view.configured)
    return (
      <NotAvailable titleId={TIKTOK_TITLE} label={t("label")} meanwhile={tc("panel.tiktok.soon")} />
    );

  const consent = (
    <ConsentFold of="tiktok_posting" open={grantable && open} limit={!view.audited}>
      <p className="cn-note">{t("nothingWritten")}</p>
      {c !== null && <p className="cn-note">{t("revokeNote")}</p>}
      {/* Access honesty: what TikTok allows until its audit of SYB's app passes. */}
      <p className="cn-note">{view.audited ? t("access.audited") : t("access.unaudited")}</p>
      {/* D108 (the store team's note, 2026-12-13): TikTok blocks an unaudited app's
                  post unless the TikTok account itself is private. */}
      {!view.audited && <p className="cn-note">{t("access.privateAccount")}</p>}
      <ul className="cn-consent">
        {view.consent.map((line) => (
          <li key={line}>
            <span className="cn-consent-why">{said(line)}</span>
            <span className="cn-scope">{view.scope}</span>
          </li>
        ))}
      </ul>
      <ConsentRecord lines={view.consent} />
      <p className="cn-note">
        {t("readback")} <span className="cn-scope">{view.readback_scopes.join(" · ")}</span>
      </p>
      {grantable && <p className="cn-note">{t("tiktokScreen")}</p>}
    </ConsentFold>
  );
  return (
    <div className="cn-write cn-email-wrap" aria-label={t("label")}>
      <section className="cn-change" aria-labelledby={TIKTOK_TITLE}>
        <ChangeHead
          card="tiktok_publish"
          titleId={TIKTOK_TITLE}
          held={c}
          none={t("notGranted")}
          locale={locale}
        >
          {grantable && view.configured && (
            <button
              type="button"
              className={signInAgain && !open ? "prop-btn cn-lead" : "prop-btn"}
              aria-expanded={open}
              aria-controls="cn-grant-tiktok"
              onClick={() => setOpen(!open)}
            >
              {open ? t("close") : c === null ? t("connect") : tw("reconnect")}
            </button>
          )}
        </ChangeHead>
        <div className="cn-write-body">
          <div className="cn-wp">
            {!granting && consent}
            {c !== null && (
              <div className="cn-wp-detail">
                <dl className="cn-facts">
                  {who && (
                    <>
                      <dt>{t("fact.account")}</dt>
                      <dd>{who}</dd>
                    </>
                  )}
                  <dt>{t("fact.whoSees")}</dt>
                  <dd>{view.audited ? t("fact.chosen") : t("fact.private")}</dd>
                </dl>
                {c.status === "connected" && view.held && <p className="cn-note">{view.held}</p>}
                {c.last_error && (
                  <div className="cn-wrong">
                    <Refusal
                      id="tiktok_publish"
                      platform="TikTok"
                      text={c.last_error}
                      status={c.status}
                      // Signing in again is the button at the top.
                      point={signInAgain ? null : heldAt(c.status, c.last_error)}
                      onStep={showStep}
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
              <div className="cn-wp-detail" id="cn-grant-tiktok">
                <WithSteps
                  id="tiktok_publish"
                  steps={steps}
                  written={<SignInSteps id="tiktok_publish" platform="TikTok" />}
                >
                  {consent}
                  <form
                    className="cn-form"
                    method="post"
                    action="/api/connections/tiktok-posting/start"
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
                {grantable && <FixNote id="tiktok_publish" point={fix} onStep={showStep} />}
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
