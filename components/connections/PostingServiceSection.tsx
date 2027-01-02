"use client";

// Instagram, a Facebook Page or TikTok signed in through the posting service (Zernio),
// in the platform's own row on /connections — TASKS-TEDI 144, rule 13.
//
// The same shape as Instagram's own sign-in beside it: what ScaleX may post
// (the registry's consent lines), a typed word, then the platform's own page.
// What is its own is one line before the button: who does the posting, since
// that page names the service and not ScaleX. It comes back to this row with
// whose account it is, or with what stopped it and the step that puts it right.
// Connected, it says line by line what was really given and, where something
// is left, asks for it with the same form (TASKS-TEDI 191).

import type { ReactNode } from "react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { consentWord, consentWordMatches } from "../../lib/execution/consent-word";
import type { PostingCard } from "../../lib/execution/posting-service-login";
import { ChangeHead } from "./ChangeHead";
import type { ConsentId } from "./ConsentFold";
import { ConsentFold } from "./ConsentFold";
import { ConsentRecord } from "./ConsentRecord";
import { FixNote, WithSteps, useSteps } from "./ConnectSteps";
import type { FixPoint, FixStep } from "./fix";
import { askedBeside, givenLines, leftOut } from "./given";
import { nowKey } from "./openings";
import type { PostingPlatform, PostingReturn } from "./posting";
import {
  POSTING_NAME,
  POSTING_SERVICE_NAME,
  SERVICE_ID,
  postingLink,
  postingReasonKey,
  postingReasonPoint,
  postingWho,
  serviceStatus,
} from "./posting";
import { Refusal } from "./Refusal";
import { SignInRead } from "./SignInRead";
import { bold, useCn, useSaid } from "./useCn";
import { joinSentences } from "./words";

/** The titles of the three: links lead to them (raise.ts). */
const TITLE = {
  instagram: "cn-posting-instagram-title",
  facebook: "cn-posting-facebook-title",
  tiktok: "cn-posting-tiktok-title",
} as const satisfies Record<PostingPlatform, string>;

const CONSENT = {
  instagram: "instagram",
  facebook: "facebook_service",
  tiktok: "tiktok_service",
} as const satisfies Record<PostingPlatform, ConsentId>;

/** The button that leaves for the platform's page, and what it says while it does. */
const SIGN_IN = {
  instagram: { rest: "instagram.signIn", leaving: "instagram.opening" },
  facebook: { rest: "write.facebook.signInPick.page", leaving: "write.facebook.opening" },
  tiktok: { rest: "tiktok.signIn", leaving: "tiktok.opening" },
} as const satisfies Record<PostingPlatform, { rest: string; leaving: string }>;

/** Where Facebook makes a new Page. */
const NEW_PAGE = "https://www.facebook.com/pages/create";

interface Said {
  ok: boolean;
  text: string;
}

/** Ending the service's sign-in: asked once, then done, and said in words. */
function useDisconnect(card: PostingCard, onChanged: () => Promise<void>) {
  const { t, locale } = useCn("connections.posting");
  const { t: ti } = useCn("connections.instagram");
  const said = useSaid();
  const [asking, setAsking] = useState(false);
  // The button that was pressed goes: the keyboard goes on from the one in its place.
  const acted = useRef(false);
  const keep = useCallback((el: HTMLButtonElement | null) => {
    if (acted.current) el?.focus({ preventScroll: true });
  }, []);
  const ask = (on: boolean) => {
    acted.current = true;
    setAsking(on);
  };
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Said | null>(null);
  const platform = POSTING_NAME[card.platform];
  // Beside the business's own sign-in posting goes on: only this one ends.
  const beside = card.route === "own";

  const disconnect = async () => {
    setBusy(true);
    setOutcome(null);
    try {
      const res = await fetch("/api/connections/posting-service", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: card.connection_id }),
      });
      const payload = (await res.json().catch(() => null)) as {
        error?: unknown;
        removed?: unknown;
        asked_again?: unknown;
      } | null;
      if (!res.ok) {
        const text =
          typeof payload?.error === "string" ? said(payload.error) : ti("disconnectFailed");
        setOutcome({ ok: false, text });
        return;
      }
      setAsking(false);
      // Ended here either way; the second says the service still has to confirm it.
      const how = payload?.removed === false ? "disconnecting" : "disconnected";
      const ended = beside
        ? how === "disconnecting"
          ? "leftoverDisconnecting"
          : "leftoverDisconnected"
        : how;
      const text = t(`${ended}.${card.platform}`, { platform });
      const again = typeof payload?.asked_again === "number" ? payload.asked_again : 0;
      setOutcome({
        ok: true,
        text: joinSentences([text, again > 0 ? t("askedAgain", { count: again }) : ""], locale),
      });
      await onChanged();
    } catch {
      setOutcome({ ok: false, text: ti("unreachable") });
    } finally {
      setBusy(false);
    }
  };

  const acts = asking ? (
    <>
      <span className="cn-note">{t(beside ? "leftoverAsk" : "disconnectAsk", { platform })}</span>
      <button type="button" className="ghost" disabled={busy} onClick={() => void disconnect()}>
        {busy ? ti("disconnecting") : ti("yesDisconnect")}
      </button>
      <button type="button" className="ghost" ref={keep} onClick={() => ask(false)}>
        {ti("keepIt")}
      </button>
    </>
  ) : (
    <button type="button" className="ghost" disabled={busy} ref={keep} onClick={() => ask(true)}>
      {ti("disconnect")}
    </button>
  );
  return { acts, asking, outcome };
}

function Outcome({
  said,
  take = false,
  children,
}: {
  said: Said;
  /** It stands where the pressed button was: the keyboard goes on from here. */
  take?: boolean;
  children?: ReactNode;
}) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (take) place.current?.focus({ preventScroll: true });
  }, [take]);
  return said.ok ? (
    <div ref={place} tabIndex={-1} aria-live="polite">
      <p className="cn-notice">{said.text}</p>
    </div>
  ) : (
    <div ref={place} tabIndex={-1} role="alert">
      <p className="cn-error">{said.text}</p>
      {children}
    </div>
  );
}

/**
 * The service still holds a sign-in, but the business has its own there now and
 * posts take that one: what is left is a permission that can be taken back.
 */
export function PostingLeftover({
  card,
  onChanged,
}: {
  card: PostingCard;
  onChanged: () => Promise<void>;
}) {
  const { t } = useCn("connections.posting");
  const { acts, outcome } = useDisconnect(card, onChanged);
  if (card.connection_id === null && outcome === null) return null;
  // What ends with it, said before the button.
  const { waiting = 0, can_come_down = 0, reads = null } = card.leftover ?? {};
  const platform = POSTING_NAME[card.platform];
  return (
    <div className="cn-part">
      {card.connection_id !== null && (
        <>
          <p className="cn-change-line">{t("leftover", { platform })}</p>
          {reads !== null && (
            <p className="cn-note">{t("leftoverReads", { platform, what: reads })}</p>
          )}
          {waiting > 0 && <p className="cn-note">{t("leftoverWaiting", { count: waiting })}</p>}
          {can_come_down > 0 && (
            <p className="cn-note">{t("leftoverDown", { count: can_come_down })}</p>
          )}
          <div className="cn-acts">{acts}</div>
        </>
      )}
      {outcome !== null && <Outcome said={outcome} take />}
    </div>
  );
}

/** What a sign-in asks for: its short lines while it is being given, the full wording one press away. */
function Agreed({
  platform,
  open,
  limit = true,
  consent,
}: {
  platform: PostingPlatform;
  open: boolean;
  /** False where what the platform needs is there already: an account it posts to. */
  limit?: boolean;
  consent: PostingCard["consent"];
}) {
  const said = useSaid();
  return (
    <ConsentFold of={CONSENT[platform]} open={open} limit={limit} beside={askedBeside(consent)}>
      <ul className="cn-consent">
        {consent.map((c) => (
          <li key={c.why}>
            <span className="cn-consent-why">{said(c.why)}</span>
            <span className="cn-scope">{c.scope}</span>
          </li>
        ))}
      </ul>
      <ConsentRecord lines={consent.map((c) => c.why)} />
    </ConsentFold>
  );
}

/** The typed word, and the button that leaves for the platform's own page. */
function SignInForm({
  platform,
  how,
  portfolio = false,
}: {
  platform: PostingPlatform;
  /** What the sign-in is beside a new one: more on what works, or in place of the business's own. */
  how: "more" | "instead" | null;
  portfolio?: boolean;
}) {
  const { t, locale } = useCn("connections.posting");
  const { t: ti } = useCn("connections.instagram");
  const { t: tc } = useCn();
  const [typed, setTyped] = useState("");
  const [leaving, setLeaving] = useState(false);

  // Back from the platform's page by the browser's own button, the page can come up as it was left.
  useEffect(() => {
    const shown = () => setLeaving(false);
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);

  const typedRight = consentWordMatches(typed);
  const missing = `cn-posting-${platform}-missing`;
  return (
    <form
      className="cn-form"
      method="post"
      action="/api/connections/posting-service/start"
      onSubmit={() => setLeaving(true)}
    >
      <input type="hidden" name="platform" value={platform} />
      {how !== null && <input type="hidden" name={how} value="yes" />}
      {portfolio && (
        <label className="cn-check">
          <input type="checkbox" name="portfolio" value="yes" />
          <span>{t("portfolio")}</span>
        </label>
      )}
      <label className="cn-field">
        <span className="cn-field-label">
          {ti.rich("typeToConfirm", { ...bold, phrase: consentWord(locale) })}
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
      <button
        className="next"
        type="submit"
        disabled={leaving || !typedRight}
        aria-describedby={typedRight ? undefined : missing}
      >
        {tc(SIGN_IN[platform][leaving ? "leaving" : "rest"])}
      </button>
      {!typedRight && (
        <p className="cn-key-note" id={missing}>
          {t.rich("missing", { ...bold, word: consentWord(locale) })}
        </p>
      )}
    </form>
  );
}

/** Where "Give more access" leads in a row whose posts go through the business's own sign-in. */
export const insteadPlace = (platform: PostingPlatform): string => `cn-instead-${platform}`;

/**
 * The business's own sign-in only posts. Where the posting service's would
 * also read, it is offered under it, in one sign-in: until that has succeeded
 * the own one works on, and then it ends (TASKS-TEDI 191). One that didn't
 * succeed comes back to here, and says what is still there.
 */
export function PostingInstead({
  card,
  came,
  onFirst,
}: {
  card: PostingCard;
  /** How that sign-in just came back, when it did. */
  came: PostingReturn | null;
  /** To the platform that has to go first. */
  onFirst: (platform: PostingPlatform) => void;
}) {
  const { t, locale } = useCn("connections.posting");
  const { t: tc } = useCn();
  const { platform } = card;
  const name = POSTING_NAME[platform];
  const who = postingWho(card);
  const [back] = useState<Said | null>(() => {
    if (came === null || came.kind === "connected") return null;
    if (came.kind === "cancelled")
      return { ok: true, text: t("cancelledKept", { platform: name }) };
    const why = t(postingReasonKey(came.reason, platform, who), { platform: name, who: who ?? "" });
    return {
      ok: false,
      text: joinSentences([why, came.kept === true ? t("stillWorks") : ""], locale),
    };
  });
  const offer = card.instead ?? null;
  if (card.route !== "own" || offer === null) return null;
  const { first } = offer;
  return (
    <div className="cn-part cn-instead" id={insteadPlace(platform)}>
      <p className="cn-more-of">{tc("status.more")}</p>
      {back !== null && <Outcome said={back} />}
      <p className="cn-change-line">
        {t(`instead.does.${offer.now}`, {
          what: offer.areas.includes("messaging") ? "both" : "comments",
        })}
      </p>
      {first !== null ? (
        <>
          <p className="cn-change-line">{t("instead.first", { platform: POSTING_NAME[first] })}</p>
          <div className="cn-acts">
            <button type="button" className="prop-btn" onClick={() => onFirst(first)}>
              {t("instead.open", { platform: POSTING_NAME[first] })}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="cn-change-line">{t("instead.ends")}</p>
          {platform === "facebook" && <p className="cn-change-line">{t("instead.older")}</p>}
          <p className="cn-change-line">{t(`who.${platform}`)}</p>
          <Agreed platform={platform} open limit={false} consent={offer.consent} />
          <SignInForm platform={platform} how="instead" />
        </>
      )}
    </div>
  );
}

export function PostingServiceSection({
  card,
  came,
  onChanged,
}: {
  card: PostingCard;
  /** How this platform's sign-in just came back, when it did. */
  came: PostingReturn | null;
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useCn("connections.posting");
  const { t: ti } = useCn("connections.instagram");
  const { t: tw } = useCn("connections.write");
  const { t: tc } = useCn();
  const steps = useSteps();
  const [now] = useState(() => Date.now());
  const { acts, asking, outcome } = useDisconnect(card, onChanged);

  const { platform } = card;
  const id = SERVICE_ID[platform];
  const name = POSTING_NAME[platform];
  const who = postingWho(card);
  const link = postingLink(card);
  const status = serviceStatus(card);
  const held =
    status === null ? null : { status, created_at: card.connected_at ?? new Date().toISOString() };
  // Nothing to press while the service itself is out: a new sign-in wouldn't help.
  const notWorking = card.state === "not_working";
  /** "Give more access": a sign-in for what is left, while what there is works on. */
  const gain = status === "connected" ? (card.more ?? null) : null;
  const grantable = !notWorking && (status !== "connected" || gain !== null);

  /** Said once, about the sign-in that just came back. */
  const [back] = useState<(Said & { fix: FixPoint | null }) | null>(() => {
    if (came === null) return null;
    if (came.kind === "connected") {
      const text = joinSentences(
        [
          who === null
            ? t("connected", { platform: name })
            : t("connectedAs", { platform: name, who }),
          // Only when it is true for this business; what holds it is said in the row below.
          card.held ? "" : tc(nowKey(id)),
          leftOut(card) ? t("leftOut", { button: tc("status.more") }) : "",
        ],
        locale,
      );
      return { ok: true, text, fix: null };
    }
    if (came.kind === "cancelled") {
      const text = t(status === "connected" ? "cancelledKept" : "cancelled", { platform: name });
      return { ok: true, text, fix: null };
    }
    const why = t(postingReasonKey(came.reason, platform, who), {
      platform: name,
      who: who ?? "",
    });
    // Asked for more and it didn't work: what there was is untouched, unless the
    // same account was signed in again with less. Only the server knows which.
    const afterMore =
      status !== "connected" || came.kept == null
        ? ""
        : t(came.kept ? "stillWorks" : "mayHaveStopped");
    return {
      ok: false,
      text: joinSentences([why, afterMore], locale),
      fix: postingReasonPoint(came.reason, platform),
    };
  });
  const noPage = came?.kind === "error" && came.reason === "no_pages" && platform === "facebook";
  // Stopped on the way: the form is there again, so trying once more is one press.
  const [open, setOpen] = useState(came !== null && came.kind !== "connected");
  const showStep = (step: FixStep) => {
    setOpen(true);
    steps.show(step);
  };
  const granting = grantable && open;
  const agreed = granting && gain !== null ? gain.consent : card.consent;
  const consent = <Agreed platform={platform} open={granting} consent={agreed} />;
  return (
    <div className="cn-write cn-email-wrap">
      <section className="cn-change" aria-labelledby={TITLE[platform]}>
        <ChangeHead
          card={id}
          titleId={TITLE[platform]}
          held={held}
          none={ti("notGranted")}
          locale={locale}
        >
          {grantable && (
            <button
              type="button"
              className={held !== null && gain === null && !open ? "prop-btn cn-lead" : "prop-btn"}
              aria-expanded={open}
              aria-controls={`cn-grant-posting-${platform}`}
              onClick={() => setOpen(!open)}
            >
              {open
                ? ti("close")
                : held === null
                  ? t(`connect.${platform}`)
                  : gain === null
                    ? tw("reconnect")
                    : tc("status.more")}
            </button>
          )}
        </ChangeHead>
        <div className="cn-write-body">
          <div className="cn-wp">
            {back !== null && outcome === null && (
              <Outcome said={back}>
                {grantable && <FixNote id={id} point={back.fix} onStep={showStep} />}
                {grantable && noPage && (
                  <p className="cn-fix">
                    <a
                      className="prop-btn"
                      href={NEW_PAGE}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t("makePage")}
                    </a>
                  </p>
                )}
              </Outcome>
            )}
            {outcome !== null && <Outcome said={outcome} take />}
            {!granting && consent}
            {held !== null && (
              <div className="cn-wp-detail">
                <dl className="cn-facts">
                  {who !== null && (
                    <>
                      <dt>{t("fact.as")}</dt>
                      <dd>
                        {link === null ? (
                          who
                        ) : (
                          <a href={link} target="_blank" rel="noopener noreferrer">
                            {who}
                          </a>
                        )}
                      </dd>
                    </>
                  )}
                  <dt>{t("fact.through")}</dt>
                  <dd>{POSTING_SERVICE_NAME}</dd>
                  <dt>{t("fact.down")}</dt>
                  <dd>
                    {t(card.can_take_down ? "fact.canDown" : "fact.noDown", { platform: name })}
                  </dd>
                  {status === "connected" &&
                    givenLines(card, t, locale, now).map((line) => (
                      <Fragment key={line.part}>
                        <dt>{t(`part.${line.part}`)}</dt>
                        <dd>{line.text}</dd>
                      </Fragment>
                    ))}
                </dl>
                {status === "connected" && card.held && <p className="cn-note">{card.held}</p>}
                {notWorking && <p className="cn-note">{t("notWorking", { platform: name })}</p>}
                {card.trouble !== null && (
                  <div className="cn-wrong">
                    <Refusal
                      id={id}
                      platform={name}
                      text={card.trouble}
                      status={status ?? "paused"}
                      // Signing in again is the button at the top.
                      point={null}
                      onStep={showStep}
                    />
                  </div>
                )}
                <SignInRead
                  provider={id}
                  quiet={status !== "connected" || asking}
                  onRead={onChanged}
                >
                  {acts}
                </SignInRead>
              </div>
            )}
            {granting && (
              <div className="cn-wp-detail" id={`cn-grant-posting-${platform}`}>
                <WithSteps id={id} steps={steps} gain={false} column ask={came === null}>
                  <p className="cn-change-line">{t(`who.${platform}`)}</p>
                  {consent}
                  <SignInForm
                    platform={platform}
                    how={gain === null ? null : "more"}
                    // More access is for the Page there is, found the way it was before.
                    portfolio={platform === "facebook" && gain === null}
                  />
                </WithSteps>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * The business's own sign-in for the same platform. While the service's stands
 * in the row it is one press away; once it is the one in use it is simply
 * there. Always the same element, so what it says stays when that changes.
 */
export function OwnWay({
  platform,
  aside,
  open,
  onToggle,
  children,
}: {
  platform: PostingPlatform;
  /** The service's sign-in stands above it. */
  aside: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { t } = useCn("connections.posting");
  const id = `cn-own-way-${platform}`;
  return (
    <div className={aside ? "cn-own-way" : undefined}>
      {aside && (
        <button
          type="button"
          className="ghost quiet"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
        >
          {t("otherWay")}
        </button>
      )}
      <div id={id} hidden={aside && !open}>
        {children}
      </div>
    </div>
  );
}
