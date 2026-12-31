"use client";

// Google Business Profile on /connections — I-45a, rule 13.
//
// Its own section in its platform's row, because Google's only Business
// Profile permission can write (reply to reviews, edit the listing), even
// though SYB uses it only to read reviews. The section says that plainly,
// renders the registry's consent lines verbatim, asks for a typed word
// before sending the owner to Google, lets them pick a location when they
// manage several, and revokes in one confirmed click.
//
// L-3d: the section's words are the "connections.google" catalogue, with
// the lines /reviews shares from "reviews.google". The word to
// type is consent-word.ts's; the consent lines are said in the reader's language, with
// the registry's English the consent's hash covers beside them (ConsentRecord).

import { useEffect, useState } from "react";
import { GOOGLE_READ_OUTCOMES, isGoogleReason } from "../../lib/google-business/reasons";
import { consentWord, consentWordMatches } from "../../lib/execution/consent-word";
import { ConsentFold } from "./ConsentFold";
import { ConsentRecord } from "./ConsentRecord";
import { FixNote, NotAvailable, SignInSteps, WithSteps, useSteps } from "./ConnectSteps";
import type { FixPoint, FixStep } from "./fix";
import { canSignIn, heldAt, reasonAt } from "./fix";
import { ChangeHead } from "./ChangeHead";
import { nowKey } from "./openings";
import { Refusal } from "./Refusal";
import { PickFailed, SignInRead } from "./SignInRead";
import { bold, useCn, useSaid } from "./useCn";
import { joinSentences, storedDay } from "./words";

export interface GoogleView {
  label: string;
  configured: boolean;
  not_set_up: string | null;
  what_it_can_do: string;
  consent: string[];
  scope: string;
  needs: string[];
  confirm_phrase: string;
  nothing_written: string;
  revoke_note: string;
  connection: {
    id: string;
    status: "connected" | "paused" | "failed" | "disconnected";
    granted_scopes: string[];
    last_error: string | null;
    created_at: string;
  } | null;
  location_title: string | null;
  /** The last try and how it went, and when a read last worked. */
  last_read: { at: string; words: string | null; worked_at: string | null } | null;
  pick: { id: string; title: string }[] | null;
  /** Why the list to pick from didn't come: a code of lib/google-business/reasons. */
  pick_error: string | null;
}

/** What Google's redirect back to /connections says, read once from the URL. */
function readReturn(): { kind: string; reason: string | null } | null {
  const q = new URLSearchParams(window.location.search);
  const kind = q.get("google");
  if (kind !== "connected" && kind !== "pick" && kind !== "cancelled" && kind !== "error") {
    return null;
  }
  return { kind, reason: q.get("reason") };
}

function clearReturn(): void {
  const url = new URL(window.location.href);
  for (const key of ["google", "reason"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

async function call(path: string, method: "POST" | "DELETE", body: unknown) {
  const res = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return { ok: res.ok, error: typeof payload?.error === "string" ? payload.error : null };
}

/** The title of this section: links lead to it. */
const TITLE = "cn-google-title";

export function GoogleBusinessSection({
  view,
  earlier,
  onChanged,
}: {
  view: GoogleView;
  /** The consent was given when ScaleX only read reviews (lib/execution/earlier-consent). */
  earlier: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useCn("connections.google");
  const { t: tg } = useCn("reviews.google");
  const { t: tr } = useCn("reviewsWords");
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
  const [picked, setPicked] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const connectedNow = () =>
    joinSentences([t("connected"), tc(nowKey("google_business_reviews"))], locale);
  const showStep = (step: FixStep) => {
    setOpen(true);
    steps.show(step);
  };

  useEffect(() => {
    const back = readReturn();
    if (back === null) return;
    clearReturn();
    if (back.kind === "connected") {
      setNotice(connectedNow());
    } else if (back.kind === "pick") {
      if (view.pick !== null) setNotice(t("signedInPick"));
    } else if (back.kind === "cancelled") {
      setNotice(t("youCancelled"));
    } else {
      // A code from the closed set, never text from the URL.
      setError(t(isGoogleReason(back.reason) ? `reason.${back.reason}` : "reason.generic"));
      setFix(reasonAt(back.reason));
    }
  }, []);

  const c = view.connection;
  // One that stopped is signed in to again in place; the button at the top is the way.
  const grantable = canSignIn(c);
  const signInAgain = c !== null && heldAt(c.status, c.last_error) === "sign_in" && grantable;
  /** How the last read went, in the reader's language: the server says it in English. */
  const readWords = (words: string | null) => {
    const outcome = Object.entries(GOOGLE_READ_OUTCOMES).find(([, said]) => said === words)?.[0];
    return outcome === undefined ? words : tr(`googleRead.${outcome}`);
  };
  /** Why the last try didn't work, where that isn't said below already. */
  const lastTry =
    view.last_read === null || c?.last_error || view.last_read.words === GOOGLE_READ_OUTCOMES.ok
      ? null
      : readWords(view.last_read.words);
  const confirmed = consentWordMatches(typed);

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const out = await call("/api/connections/google-business/finish", "POST", {
        location: picked,
      });
      if (!out.ok) {
        setError(out.error !== null ? said(out.error) : t("connectFailed"));
      } else {
        setNotice(connectedNow());
      }
      await onChanged();
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(false);
    }
  };

  const forgetPick = async () => {
    setBusy(true);
    try {
      await call("/api/connections/google-business", "DELETE", { pending: true });
      setNotice(t("nothingConnected"));
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!c) return;
    setBusy(true);
    setError(null);
    try {
      const out = await call("/api/connections/google-business", "DELETE", { id: c.id });
      if (!out.ok) {
        setError(out.error !== null ? said(out.error) : t("revokeFailed"));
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

  const granting = grantable && view.pick === null && view.configured && open;
  if (c === null && !view.configured)
    return (
      <NotAvailable
        titleId={TITLE}
        label={t("label")}
        meanwhile={tc("panel.meanwhile.google_business_reviews")}
      />
    );

  const consent = (
    <ConsentFold of="google" open={grantable && open}>
      <p className="cn-note">{t("nothingWritten")}</p>
      {c !== null && <p className="cn-note">{t("revokeNote")}</p>}
      <p className="cn-note">{tg("whatItCanDo")}</p>
      <ul className="cn-consent">
        {view.consent.map((line) => (
          <li key={line}>
            <span className="cn-consent-why">{said(line)}</span>
            <span className="cn-scope">{view.scope}</span>
          </li>
        ))}
      </ul>
      <ConsentRecord lines={view.consent} />
      {grantable && <p className="cn-note">{t("googleScreen")}</p>}
    </ConsentFold>
  );
  return (
    <div className="cn-write cn-email-wrap" aria-label={tg("label")}>
      <section className="cn-change" aria-labelledby={TITLE}>
        <ChangeHead
          card="google_business_reviews"
          titleId={TITLE}
          held={c}
          none={t("notGranted")}
          earlier={earlier ? t("earlier") : null}
          locale={locale}
        >
          {grantable && view.pick === null && view.configured && (
            <button
              type="button"
              className={signInAgain && !open ? "prop-btn cn-lead" : "prop-btn"}
              aria-expanded={open}
              aria-controls="cn-grant-google"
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
                  {view.location_title && (
                    <>
                      <dt>{t("fact.location")}</dt>
                      <dd>{view.location_title}</dd>
                    </>
                  )}
                  <dt>{t("fact.lastRead")}</dt>
                  <dd>
                    {[
                      view.last_read?.worked_at
                        ? storedDay(view.last_read.worked_at, locale)
                        : t("fact.notYet"),
                      lastTry,
                    ]
                      .filter((p) => p !== null)
                      .join(" · ")}
                  </dd>
                </dl>
                {c.last_error && (
                  <div className="cn-wrong">
                    <Refusal
                      id="google_business_reviews"
                      platform="Google"
                      text={c.last_error}
                      status={c.status}
                      // Signing in again is the button at the top.
                      point={signInAgain ? null : heldAt(c.status, c.last_error)}
                      onStep={showStep}
                    />
                  </div>
                )}
                <SignInRead
                  provider="google_business_reviews"
                  quiet={c.status !== "connected" || confirmRevoke}
                  onRead={onChanged}
                >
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
                </SignInRead>
              </div>
            )}
            {grantable && view.pick_error !== null && (
              <PickFailed
                why={t(
                  isGoogleReason(view.pick_error) ? `reason.${view.pick_error}` : "reason.generic",
                )}
                again={view.pick_error === "start_again" ? null : onChanged}
              />
            )}
            {grantable && view.pick !== null && (
              <div className="cn-wp-detail">
                <p className="cn-sub">{t("pickTitle")}</p>
                <ul className="cn-list">
                  {view.pick.map((l) => (
                    <li key={l.id}>
                      <label>
                        <input
                          type="radio"
                          name="google-location"
                          value={l.id}
                          checked={picked === l.id}
                          onChange={() => setPicked(l.id)}
                          disabled={busy}
                        />{" "}
                        {l.title}
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="cn-acts">
                  <button
                    className="next"
                    type="button"
                    disabled={busy || picked === ""}
                    onClick={() => void finish()}
                  >
                    {busy ? t("recording") : t("readLocation")}
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy}
                    onClick={() => void forgetPick()}
                  >
                    {t("cancel")}
                  </button>
                </div>
              </div>
            )}
            {granting && (
              <div className="cn-wp-detail" id="cn-grant-google">
                <WithSteps
                  id="google_business_reviews"
                  steps={steps}
                  written={<SignInSteps id="google_business_reviews" platform="Google" />}
                >
                  {consent}
                  <form
                    className="cn-form"
                    method="post"
                    action="/api/connections/google-business/start"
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
                {grantable && (
                  <FixNote id="google_business_reviews" point={fix} onStep={showStep} />
                )}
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
