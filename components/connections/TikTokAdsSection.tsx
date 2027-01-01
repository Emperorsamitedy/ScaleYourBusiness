"use client";

// TikTok Ads on /connections — TikTok Ads (2026-11-08), rule 13.
//
// Its own section in its platform's row, because TikTok can't separate
// reading campaigns from changing them: an advertiser grants an app its
// whole permission list, so SYB holds both as one consent. The card says
// that plainly, renders the registry's consent lines verbatim, asks for a
// typed word before sending the owner to TikTok, asks which ad accounts are this
// business's when TikTok gives several, and disconnects in one confirmed click.
// When the server has no TikTok app it says only that it isn't available yet:
// what is missing there is /ops' to say (lib/ops/readiness).
//
// The section's words are the "connections.tiktokAds" catalogue. The word to
// type is consent-word.ts's; the consent lines are said in the reader's language, with
// the registry's English the consent's hash covers beside them (ConsentRecord).

import { useEffect, useState } from "react";
import { isTikTokReason } from "../../lib/tiktok/reasons";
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

export interface TikTokView {
  label: string;
  configured: boolean;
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
  /** The ad accounts ScaleX reads; no names on a connection made before they were kept. */
  advertisers: { count: number; names: string[] } | null;
  last_read: string | null;
  pick: { id: string; name: string; currency: string }[] | null;
  /** The most that can be picked. */
  pick_max: number;
  /** Why the list to pick from didn't come: a code of lib/tiktok/reasons. */
  pick_error: string | null;
}

/** What TikTok's redirect back to /connections says, read once from the URL. */
function readReturn(): { kind: string; reason: string | null } | null {
  const q = new URLSearchParams(window.location.search);
  const kind = q.get("tiktokads");
  if (kind !== "connected" && kind !== "pick" && kind !== "cancelled" && kind !== "error") {
    return null;
  }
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
  const { t: tg } = useCn("connections.google");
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
  const [picked, setPicked] = useState<readonly string[]>([]);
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
    else if (back.kind === "pick") {
      if (view.pick !== null) setNotice(t("signedInPick"));
    } else if (back.kind === "cancelled") {
      setNotice(t("youCancelled"));
    } else {
      // A code from the closed set, never text from the URL.
      setError(t(isTikTokReason(back.reason) ? `reason.${back.reason}` : "reason.generic"));
      setFix(reasonAt(back.reason));
    }
  }, []);

  const c = view.connection;
  // One that stopped is signed in to again in place; the button at the top is the way.
  const grantable = canSignIn(c);
  const signInAgain = c !== null && heldAt(c.status, c.last_error) === "sign_in" && grantable;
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

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/connections/tiktok/finish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ advertiser_ids: picked }),
      });
      if (res.ok) setNotice(connectedNow());
      else {
        const out = (await res.json().catch(() => null)) as { reason?: unknown } | null;
        setNotice(null);
        setError(t(isTikTokReason(out?.reason) ? `reason.${out.reason}` : "reason.generic"));
      }
      setPicked([]);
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
      await fetch("/api/connections/tiktok", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pending: true }),
      });
      setNotice(tg("nothingConnected"));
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
        meanwhile={tc("panel.meanwhile.tiktok_ads")}
      />
    );

  const consent = (
    <ConsentFold of="tiktok_ads" open={grantable && open}>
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
      {grantable && <p className="cn-note">{t("tiktokScreen")}</p>}
    </ConsentFold>
  );
  return (
    <div className="cn-write cn-email-wrap" aria-label={view.label}>
      <section className="cn-change" aria-labelledby={TITLE}>
        <ChangeHead
          card="tiktok_ads"
          titleId={TITLE}
          held={c}
          none={t("notGranted")}
          locale={locale}
        >
          {grantable && view.pick === null && view.configured && (
            <button
              type="button"
              className={signInAgain && !open ? "prop-btn cn-lead" : "prop-btn"}
              aria-expanded={open}
              aria-controls="cn-grant-tiktok-ads"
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
                  {view.advertisers !== null && (
                    <>
                      <dt>{t("fact.adAccounts")}</dt>
                      <dd>
                        {view.advertisers.names.length > 0
                          ? view.advertisers.names.join(", ")
                          : view.advertisers.count.toLocaleString(locale)}
                      </dd>
                    </>
                  )}
                  <dt>{t("fact.lastRead")}</dt>
                  <dd>{view.last_read ? storedDay(view.last_read, locale) : t("fact.notYet")}</dd>
                </dl>
                {view.advertisers !== null && view.advertisers.names.length > 0 && (
                  <p className="cn-note">{t("onlyThese")}</p>
                )}
                {c.last_error && (
                  <div className="cn-wrong">
                    <Refusal
                      id="tiktok_ads"
                      platform="TikTok Ads"
                      text={c.last_error}
                      status={c.status}
                      // Signing in again is the button at the top.
                      point={signInAgain ? null : heldAt(c.status, c.last_error)}
                      onStep={showStep}
                    />
                  </div>
                )}
                <SignInRead
                  provider="tiktok_ads"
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
                  isTikTokReason(view.pick_error) ? `reason.${view.pick_error}` : "reason.generic",
                )}
                again={view.pick_error === "start_again" ? null : onChanged}
              />
            )}
            {grantable && view.pick !== null && (
              <div className="cn-wp-detail" role="group" aria-labelledby="cn-ttads-pick">
                <p className="cn-sub" id="cn-ttads-pick">
                  {t("pickTitle")}
                </p>
                {view.pick.length > view.pick_max && (
                  <p className="cn-note">{t("pickMost", { max: view.pick_max })}</p>
                )}
                <ul className="cn-list">
                  {view.pick.map((a) => (
                    <li key={a.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={picked.includes(a.id)}
                          disabled={
                            busy || (!picked.includes(a.id) && picked.length >= view.pick_max)
                          }
                          onChange={(e) =>
                            setPicked(
                              e.target.checked
                                ? [...picked, a.id]
                                : picked.filter((id) => id !== a.id),
                            )
                          }
                        />{" "}
                        {a.name} · {a.currency}
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="cn-acts">
                  <button
                    className="next"
                    type="button"
                    disabled={busy || picked.length === 0}
                    onClick={() => void finish()}
                  >
                    {busy ? tg("recording") : t("connectPicked")}
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy}
                    onClick={() => void forgetPick()}
                  >
                    {tg("cancel")}
                  </button>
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
                {grantable && <FixNote id="tiktok_ads" point={fix} onStep={showStep} />}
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
