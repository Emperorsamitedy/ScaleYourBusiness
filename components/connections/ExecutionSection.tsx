"use client";

// The write-access section of /connections — P3-20h/i (Session D, layer
// D1), in the owner's Connections design (2026-10-17).
//
// Write access, kept apart from reading: it stands in its platform's own row
// (TASKS-TEDI 142), with its own key, its own consent, its own typed confirmation. What it renders is
// data: the consent lines come verbatim from the execution scope registry,
// the setup steps from lib/execution/setup,
// and the access-level wording from META_ACCESS_LEVEL (P3-20i), so the
// screen cannot promise more than the code declares or Meta has approved.
// Granting records consent; it never runs anything by itself (rule 12).
//
// Two ways in (the pilot routes): invited testers sign in with Facebook
// (P3-20j) — the word is typed here first, Meta's dialog asks for the
// listed permissions, and the owner picks the Page or ad account from what
// the server lists — or the owner pastes a token from their own Meta app.
// Both land in the same exact-scope check and the same consent row.
//
// P3-24b: a write connection whose sign-in Meta refused pauses itself. It
// shows here as `paused`, with the reason in Meta's terms said in ours, and
// one Reconnect action that opens the same two ways in; reconnecting
// replaces the paused credential and the held work picks up where it left
// off. No icons: the state is a mono status word and a sentence.
//
// L-3d: the section's words are the "connections.write" catalogue, and so
// are the setup's notes, steps, operations and access-level copy
// (write-words.ts). The word to
// type is consent-word.ts's; the consent lines are said in the reader's language, with
// the registry's English the consent's hash covers beside them (ConsentRecord).

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Fold } from "../sheet/Fold";
import { isConnectionsReason } from "../../lib/execution/meta-login-reasons";
import { consentWord, consentWordMatches } from "../../lib/execution/consent-word";
import type { ConsentId } from "./ConsentFold";
import { ConsentFold } from "./ConsentFold";
import { DisconnectAct } from "./DisconnectAct";
import { ConsentRecord } from "./ConsentRecord";
import { KeyNote, ShowMeHow, WithSteps, useKeyCheck, useSteps } from "./ConnectSteps";
import type { FixStep } from "./fix";
import { refusedAt, stepAt } from "./fix";
import { Guide } from "./guide";
import { ChangeHead } from "./ChangeHead";
import type { OwnAppId } from "./openings";
import { nowKey, openingKey } from "./openings";
import { platformGroup } from "./patch";
import { WRITE_CARDS, metaReturnCard } from "./raise";
import { Refusal, WriteRefusal } from "./Refusal";
import { bold, useCn, useSaid } from "./useCn";
import type { AppLocale } from "../../lib/i18n/locales";
import type { CnTr } from "./words";
import { connectedLine, percent, storedDay } from "./words";
import { ADS_TIER_FIGURES, accessWords, tierNote, tierWords } from "./write-words";

interface ConsentEntry {
  scope: string;
  grant: string;
  why: string;
}

interface Operation {
  op: string;
  description: string;
  reversible: boolean;
}

interface Field {
  name: string;
  label: string;
  placeholder: string;
  secret: boolean;
  optional?: boolean;
}

export interface ExecProvider {
  id: string;
  label: string;
  consent: ConsentEntry[];
  readback_scopes: string[];
  operations: Operation[];
  confirm_phrase: string | null;
  credential_fields: Field[];
  own_app_steps: string[];
  /** Whether what the owner approves here is carried out today; false when something holds it. */
  goes_ahead: boolean;
  /** Why approved posts aren't sent, in the reader's words; only on the card that posts. */
  held: string | null;
}

export interface ExecConnection {
  id: string;
  provider: string;
  label: string;
  status: "connected" | "paused" | "failed" | "disconnected";
  granted_scopes: string[];
  /** Why it paused itself, in the owner's words (P3-24b) — the classified Meta refusal. */
  last_error?: string | null;
  /** Given before the consent covered all it does now (lib/execution/earlier-consent). */
  earlier_consent?: boolean | null;
  /** meta_publish: when its posts' figures were last read, and whether the newest read failed. */
  last_read?: string | null;
  last_read_failed?: boolean;
  /** P3-22d, meta_ads: the access tier Meta last reported, verbatim, and in words. */
  access_tier?: string | null;
  access_tier_seen_at?: string | null;
  access_tier_words?: string | null;
  created_at: string;
  disconnected_at: string | null;
}

export interface ExecView {
  access: {
    level: "standard" | "advanced";
    headline: string;
    body: string;
    routes: { title: string; available: boolean; detail: string }[];
  };
  /** P3-20j: Facebook Login for invited testers, armed only when SYB's Meta app keys are set. */
  facebook_login: {
    available: boolean;
    tester_note: string;
    one_consent_note: string;
    off_note: string;
  };
  nothing_sent: string;
  disconnect_note: string;
  /** P3-22d: what the ads access tier means, shown under the ad connection. */
  ads_access_note?: string;
  connections: ExecConnection[];
  providers: ExecProvider[];
}

/** The permissions this section draws a card for. */
type ExecCard = "meta_ads" | "meta_publish" | "shopify_write";

interface PageCandidate {
  id: string;
  name: string;
  instagram: { id: string; username: string | null } | null;
}

interface AdAccountCandidate {
  id: string;
  name: string;
  account_status: number | null;
}

type Candidates =
  | { provider: string; kind: "pages"; candidates: PageCandidate[] }
  | { provider: string; kind: "ad_accounts"; candidates: AdAccountCandidate[] };

/** What the Facebook sign-in's redirect back to /connections says, read once from the URL. */
interface LoginReturn {
  kind: "pick" | "cancelled" | "error";
  provider: string | null;
  /** A reason CODE (review 2026-10-23, Session D #9), never a sentence: mapped to fixed words. */
  reason: string | null;
}

function readLoginReturn(): LoginReturn | null {
  const q = new URLSearchParams(window.location.search);
  const meta = q.get("meta");
  if (meta !== "pick" && meta !== "cancelled" && meta !== "error") return null;
  return { kind: meta, provider: q.get("provider"), reason: q.get("reason") };
}

/** The flow's query off the address bar, so a reload doesn't replay it. */
function clearLoginReturn(): void {
  const url = new URL(window.location.href);
  // "message" too: a link still carrying the old free-text parameter is cleared, never shown.
  for (const key of ["meta", "provider", "reason", "message"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

type Payload = Record<string, unknown> | null;

async function send(
  method: "POST" | "DELETE",
  body: unknown,
): Promise<{ ok: boolean; payload: Payload }> {
  const res = await fetch("/api/connections/execute", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, payload: (await res.json().catch(() => null)) as Payload };
}

/** The server's refusal (said in the reader's language when it is SYB's own — L-4c), or the fallback. */
const errorText = (payload: Payload, fallback: string, said: (text: string) => string): string =>
  typeof payload?.error === "string" ? said(payload.error) : fallback;

/**
 * A write connection's or provider's name in the reader's words. English
 * keeps the name the server sent (the registry's, or the connection's own).
 */
export function writeLabel(t: CnTr, provider: string, label: string, locale: AppLocale): string {
  return locale !== "en" && t.has(`label.${provider}`) ? t(`label.${provider}`) : label;
}

/** The connection of the owner's own app behind a permission: its opening, its steps, its key. */
const ownAppId = (card: ExecCard): OwnAppId => `own_app.${card}`;

/** An operation's description in the reader's words; the registry's otherwise. */
function opWords(t: CnTr, o: Operation): string {
  return t.has(`op.${o.op}`) ? t(`op.${o.op}`) : o.description;
}

function ConsentLines({ provider }: { provider: ExecProvider }) {
  const said = useSaid();
  return (
    <>
      <ul className="cn-consent">
        {provider.consent.map((c, i) => (
          // One scope can stand behind two lines, so the scope alone is no key.
          <li key={`${c.scope}:${i}`}>
            <span className="cn-consent-why">{said(c.why)}</span>
            <span className="cn-scope">{c.grant}</span>
          </li>
        ))}
      </ul>
      <ConsentRecord lines={provider.consent.map((c) => c.why)} />
    </>
  );
}

/** Before granting: what each action does, what is read back, and how Facebook sign-in is limited. */
function ActionLines({
  provider,
  login,
}: {
  provider: ExecProvider;
  login: ExecView["facebook_login"];
}) {
  const { t } = useCn("connections.write");
  return (
    <>
      <p className="cn-sub">{t("eachAction")}</p>
      <ul className="cn-list">
        {provider.operations.map((o) => (
          <li key={o.op}>
            {opWords(t, o)} {o.reversible ? t("undoable") : t("notUndoable")}
          </li>
        ))}
      </ul>
      {provider.readback_scopes.length > 0 && (
        <p className="cn-note">
          {t("readback")} <span className="cn-scope">{provider.readback_scopes.join(" · ")}</span>
        </p>
      )}
      {provider.id.startsWith("meta_") && login.available && (
        <>
          <p className="cn-note">{t("facebook.testerNote")}</p>
          {/* D108: in development mode Meta shows what the app posts only to the app's role users. */}
          <p className="cn-note">{t("facebook.devMode")}</p>
          <p className="cn-note">{t("facebook.oneConsent")}</p>
        </>
      )}
    </>
  );
}

function ConnectedWrite({
  c,
  tierNote: tierNoteText,
  onDisconnected,
  onReconnect,
  reconnecting,
  card,
  ownApp,
  onStep,
}: {
  c: ExecConnection;
  card: ExecCard;
  /** Its own app's key is the way in: a refusal has a step there. */
  ownApp: boolean;
  onStep: (step: FixStep) => void;
  /** P3-22d: shown under an ad connection, beside its access tier. */
  tierNote: string | null;
  onDisconnected: (message: string) => Promise<void>;
  /** P3-24b: open the two ways in again, for a paused connection. */
  onReconnect: () => void;
  reconnecting: boolean;
}) {
  const { t, locale } = useCn("connections.write");
  const said = useSaid();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = writeLabel(t, c.provider, c.label, locale);

  const disconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const { ok, payload } = await send("DELETE", { id: c.id });
      if (!ok) {
        setError(errorText(payload, t("disconnectFailed"), said));
        return;
      }
      await onDisconnected(t("disconnected", { label }));
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cn-wp-detail">
      {c.access_tier_words != null && (
        <dl className="cn-facts">
          <dt>{t("fact.accessTier")}</dt>
          <dd>
            {tierWords(c.access_tier ?? null, t)}
            {c.access_tier_seen_at != null &&
              ` · ${t("fact.seen", { day: storedDay(c.access_tier_seen_at, locale) })}`}
          </dd>
        </dl>
      )}
      {c.status === "paused" && (
        <Refusal
          id={ownApp ? ownAppId(card) : null}
          platform={label}
          text={
            c.last_error ??
            t(c.provider === "shopify_write" ? "pausedDefaultShop" : "pausedDefault")
          }
          status={c.status}
          point={(c.last_error != null ? refusedAt(c.last_error) : null) ?? "copy_key"}
          onStep={onStep}
        />
      )}
      <div className="cn-acts">
        {c.status === "paused" && (
          <button
            type="button"
            className="prop-btn"
            aria-expanded={reconnecting}
            aria-controls={`cn-grant-${c.provider}`}
            onClick={onReconnect}
          >
            {reconnecting ? t("close") : t("reconnect")}
          </button>
        )}
        <DisconnectAct
          stops={t(`stops.${card}`)}
          busy={busy}
          onDisconnect={() => void disconnect()}
        />
      </div>
      {error !== null && (
        <p className="cn-error" role="alert">
          {error}
        </p>
      )}
      {tierNoteText !== null && c.access_tier_words != null && (
        <p className="cn-note">{tierNoteText}</p>
      )}
    </div>
  );
}

/**
 * Pilot route 1 (P3-20j): the phrase is typed HERE, before Meta is ever
 * involved; the form then posts to the start route, which checks it again
 * and sends the owner to Meta's dialog. A plain form post, so the browser
 * follows the redirect itself.
 */
function FacebookSignIn({ provider }: { provider: ExecProvider }) {
  const { t, locale } = useCn("connections.write");
  const [typed, setTyped] = useState("");
  const [leaving, setLeaving] = useState(false);
  const confirmed = consentWordMatches(typed);
  const asset = provider.id === "meta_ads" ? "ad" : "page";

  return (
    <>
      <p className="cn-sub">{t("facebook.sub")}</p>
      <ShowMeHow id={provider.id === "meta_ads" ? "facebook.meta_ads" : "facebook.meta_publish"} />
      <form
        className="cn-form"
        method="post"
        action="/api/connections/meta/start"
        onSubmit={() => setLeaving(true)}
      >
        <input type="hidden" name="provider" value={provider.id} />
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
          {leaving ? t("facebook.opening") : t(`facebook.signInPick.${asset}`)}
        </button>
      </form>
    </>
  );
}

/**
 * After Meta sends the owner back: the Pages (with their linked Instagram
 * account) or ad accounts the sign-in reaches, listed by the server from
 * Meta. The token never comes to the browser; only the picked id goes back.
 */
function MetaPicker({
  provider,
  card,
  onDone,
  onCancel,
  onSignIn,
}: {
  provider: ExecProvider;
  card: ExecCard;
  onDone: (message: string) => Promise<void>;
  onCancel: (message: string) => void;
  /** Facebook's sign-in again, or the owner's own app at its first step. */
  onSignIn: (by: "facebook" | "own") => void;
}) {
  const { t, locale } = useCn("connections.write");
  const { t: tc } = useCn();
  const said = useSaid();
  const [list, setList] = useState<Candidates | null>(null);
  const [picked, setPicked] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  /** The server's own words when the pick was refused. */
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label = writeLabel(t, provider.id, provider.label, locale);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch(
          `/api/connections/meta/candidates?provider=${encodeURIComponent(provider.id)}`,
        );
        const payload = (await res.json().catch(() => null)) as Payload;
        if (!live) return;
        if (!res.ok) {
          setError(errorText(payload, t("pick.couldntList"), said));
          return;
        }
        const got = payload as unknown as Candidates;
        setList(got);
        if (got.candidates.length === 1) setPicked(got.candidates[0]?.id ?? "");
      } catch {
        if (live) setError(t("unreachable"));
      }
    })();
    return () => {
      live = false;
    };
  }, [provider.id, t, said]);

  const connect = async () => {
    setBusy(true);
    setError(null);
    setRefused(null);
    try {
      const res = await fetch("/api/connections/meta/finish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider: provider.id, asset_id: picked }),
      });
      const payload = (await res.json().catch(() => null)) as Payload;
      if (!res.ok) {
        if (typeof payload?.error === "string") setRefused(payload.error);
        else setError(t("connectFailed"));
        return;
      }
      await onDone(
        connectedLine(
          t("pick.connected", { label }),
          tc(nowKey(ownAppId(card))),
          provider.goes_ahead,
          locale,
        ),
      );
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(false);
    }
  };

  const drop = async () => {
    setBusy(true);
    await fetch("/api/connections/meta/candidates", { method: "DELETE" }).catch(() => null);
    setBusy(false);
  };
  const cancel = async () => {
    await drop();
    onCancel(t("pick.cancelled"));
  };
  const signIn = (by: "facebook" | "own") => void drop().then(() => onSignIn(by));

  const what = provider.id === "meta_ads" ? "ad" : "page";
  return (
    <div className="cn-wp-detail" id={`cn-pick-${provider.id}`}>
      <p className="cn-sub">{t(`pick.title.${what}`)}</p>
      {list === null && error === null && <p className="cn-note">{t("pick.asking")}</p>}
      {list !== null && (
        <ul className="cn-pick" role="radiogroup" aria-label={t(`pick.aria.${what}`)}>
          {list.kind === "pages"
            ? list.candidates.map((p) => (
                <li key={p.id}>
                  <label className="cn-pick-row">
                    <input
                      type="radio"
                      name={`cn-pick-${provider.id}`}
                      value={p.id}
                      checked={picked === p.id}
                      onChange={() => setPicked(p.id)}
                      disabled={busy}
                    />
                    <span className="cn-pick-name">{p.name}</span>
                    <span className="cn-pick-meta">
                      {p.instagram
                        ? t("pick.instagram", {
                            handle: p.instagram.username
                              ? `@${p.instagram.username}`
                              : p.instagram.id,
                          })
                        : t("pick.noInstagram")}
                    </span>
                  </label>
                </li>
              ))
            : list.candidates.map((a) => (
                <li key={a.id}>
                  <label className="cn-pick-row">
                    <input
                      type="radio"
                      name={`cn-pick-${provider.id}`}
                      value={a.id}
                      checked={picked === a.id}
                      onChange={() => setPicked(a.id)}
                      disabled={busy}
                    />
                    <span className="cn-pick-name">{a.name}</span>
                    <span className="cn-pick-meta">
                      act_{a.id} · {a.account_status === 1 ? t("pick.active") : t("pick.notActive")}
                    </span>
                  </label>
                </li>
              ))}
        </ul>
      )}
      {error !== null && (
        <p className="cn-error" role="alert">
          {error}
        </p>
      )}
      {refused !== null && (
        <WriteRefusal
          id={ownAppId(card)}
          platform={label}
          text={refused}
          writes={provider.consent.map((c) => c.scope)}
          onStep={() => signIn("own")}
          facebook={{ again: () => signIn("facebook"), own: () => signIn("own") }}
        />
      )}
      <div className="cn-acts">
        <button
          type="button"
          className="next"
          disabled={busy || list === null || picked === ""}
          onClick={() => void connect()}
        >
          {busy ? t("checking") : t(`pick.allow.${what}`)}
        </button>
        <button type="button" className="ghost" disabled={busy} onClick={() => void cancel()}>
          {t("cancel")}
        </button>
      </div>
      <p className="cn-note">{t("pick.note")}</p>
    </div>
  );
}

function ConsentForm({
  provider,
  card,
  start,
  consent,
  login,
  onDone,
}: {
  provider: ExecProvider;
  card: ExecCard;
  /** The step to open at, for a key that was refused. */
  start: FixStep | null;
  /** What is being allowed, said beside the way in. */
  consent: ReactNode;
  login: ExecView["facebook_login"];
  onDone: (message: string) => Promise<void>;
}) {
  const { t, locale } = useCn("connections.write");
  const { t: tc } = useCn();
  const id = ownAppId(card);
  const label = writeLabel(t, provider.id, provider.label, locale);
  // TASKS-TEDI 116: the shop's second app is all there is to do here, so its steps stand open.
  const steps = useSteps(start, platformGroup(provider.id) === "other");
  const [values, setValues] = useState<Record<string, string>>({});
  const { verdict, look, forget, wrong } = useKeyCheck(id, values);
  /** The server's own words when it said no. */
  const [refused, setRefused] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fieldWords = (f: Field) => {
    const key = `field.${provider.id}.${f.name}`;
    return {
      label: t.has(`${key}.label`) ? t(`${key}.label`) : f.label,
      placeholder: t.has(`${key}.placeholder`) ? t(`${key}.placeholder`) : f.placeholder,
    };
  };
  const complete = provider.credential_fields.every(
    (f) => f.optional === true || (values[f.name] ?? "").trim() !== "",
  );
  const confirmed = consentWordMatches(typed);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setRefused(null);
    const secret = JSON.stringify(
      Object.fromEntries(
        provider.credential_fields.map((f) => [f.name, (values[f.name] ?? "").trim()]),
      ),
    );
    try {
      const { ok, payload } = await send("POST", {
        provider: provider.id,
        secret,
        confirmation: typed,
      });
      if (!ok) {
        if (typeof payload?.error === "string") setRefused(payload.error);
        else setError(t("connectFailed"));
        return;
      }
      setValues({});
      setTyped("");
      await onDone(
        connectedLine(t("connected", { label }), tc(nowKey(id)), provider.goes_ahead, locale),
      );
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(false);
    }
  };

  const bySignIn = provider.id.startsWith("meta_") && login.available;
  const written = (
    <Guide
      steps={provider.own_app_steps.map((step, i) => {
        const key = `ownAppSteps.${provider.id}.s${i}`;
        return {
          words: t.has(key) ? t(key) : step,
        };
      })}
    />
  );
  const form = (
    <form className="cn-form" onSubmit={(e) => void submit(e)}>
      {provider.credential_fields.map((f) => (
        <div key={f.name} className="cn-field-said">
          <label className="cn-field">
            <span className="cn-field-label">
              {f.optional
                ? t("optionalField", { label: fieldWords(f).label })
                : fieldWords(f).label}
            </span>
            <input
              className="cn-input"
              type={f.secret ? "password" : "text"}
              autoComplete="off"
              spellCheck={false}
              placeholder={fieldWords(f).placeholder}
              value={values[f.name] ?? ""}
              onChange={(e) => {
                const text = e.target.value;
                setValues((prev) => ({ ...prev, [f.name]: text }));
                if (text === "") forget(f.name);
              }}
              onPaste={() => look(f.name)}
              onBlur={() => look(f.name)}
              disabled={busy}
            />
          </label>
          <KeyNote id={id} verdict={verdict(f.name)} onStep={steps.show} />
        </div>
      ))}
      <label className="cn-field">
        <span className="cn-field-label">
          {t.rich("typeToConfirm", { ...bold, phrase: consentWord(locale) })}
        </span>
        <input
          className="cn-input"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          disabled={busy}
        />
      </label>
      {error !== null && (
        <p className="cn-error" role="alert">
          {error}
        </p>
      )}
      {refused !== null && (
        <WriteRefusal
          id={id}
          platform={label}
          text={refused}
          writes={provider.consent.map((c) => c.scope)}
          onStep={steps.show}
        />
      )}
      <button className="next" type="submit" disabled={busy || !complete || !confirmed || wrong}>
        {busy ? t("checking") : t("allowConnect")}
      </button>
    </form>
  );

  const byKey = (
    <WithSteps
      id={id}
      steps={steps}
      written={written}
      writtenCount={provider.own_app_steps.length}
      gain={!bySignIn}
    >
      {!bySignIn && consent}
      {form}
    </WithSteps>
  );

  return (
    <div className="cn-wp-detail" id={`cn-grant-${provider.id}`}>
      {/* The token from the owner's own app: folded when Facebook sign-in does the same job above. */}
      {bySignIn ? (
        <>
          <p className="cn-gain">{tc(`${openingKey(id)}.gives`)}</p>
          {consent}
          <FacebookSignIn provider={provider} />
          <Fold summary={t("ownApp")} open={start !== null}>
            {byKey}
          </Fold>
        </>
      ) : (
        byKey
      )}
    </div>
  );
}

/** The title of the card that posts to Facebook and Instagram: links lead to it. */
export const SOCIAL_WRITE_TITLE = "cn-write-title-social";

export function ExecutionSection({
  view,
  provider,
  onChanged,
}: {
  view: ExecView;
  /** The one permission this card asks for: each has its own. */
  provider: ExecCard;
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useCn("connections.write");
  const p = view.providers.find((x) => x.id === provider);
  const titleId = provider === "meta_publish" ? SOCIAL_WRITE_TITLE : WRITE_CARDS[provider].title;
  // Each card speaks of its own platform: a shop is changed, nothing is published there.
  const shop = platformGroup(provider) === "other";
  const [notice, setNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const c =
    view.connections.find((x) => x.provider === provider && x.status !== "disconnected") ?? null;
  // P3-24b: a paused connection is granted again through the same two ways in.
  const grantable = c === null || c.status === "paused";
  // TASKS-TEDI 116: the shop's form stands open until its permission is given; closed, it stays so this visit.
  const [isOpen, setOpen] = useState(shop && grantable);
  const [picking, setPicking] = useState(false);
  /** The step the form opens at, for a connection whose key was refused; asked twice, it opens twice. */
  const [startAt, setStartAt] = useState<{ step: FixStep; round: number } | null>(null);

  // The Facebook sign-in comes back to /connections with its outcome in the query.
  useEffect(() => {
    const back = readLoginReturn();
    // The other Meta card's answer is left for it to read.
    if (back === null || metaReturnCard(back.provider) !== provider) return;
    clearLoginReturn();
    const known = back.provider === provider;
    if (back.kind === "pick" && known) {
      setPicking(true);
    } else if (back.kind === "cancelled") {
      setNotice(t("youCancelled"));
    } else {
      // A code from the closed set, never text from the URL (lib/execution/meta-login-reasons).
      setFailure(t(isConnectionsReason(back.reason) ? `reason.${back.reason}` : "reason.generic"));
      if (known) setOpen(true);
    }
    // Read once, on arrival: the query is cleared above, so a re-render finds nothing.
  }, []);

  const access = accessWords(view.access.level, view.facebook_login.available, t);
  const done = async (message: string) => {
    setNotice(message);
    setFailure(null);
    setOpen(false);
    setPicking(false);
    setStartAt(null);
    await onChanged();
  };

  const disconnected = async (message: string) => {
    await done(message);
    setOpen(shop);
  };

  if (p === undefined) return null;
  const consent = (
    <ConsentFold
      of={p.id as ConsentId}
      open={grantable && (isOpen || picking)}
      limit={view.facebook_login.available && view.access.level !== "advanced"}
    >
      <p className="cn-note">{t(shop ? "nothingSentShop" : "nothingSent")}</p>
      {c !== null && <p className="cn-note">{t(shop ? "disconnectNoteShop" : "disconnectNote")}</p>}
      <ConsentLines provider={p} />
      {c !== null && c.granted_scopes.length > 0 && (
        <p className="cn-note">
          {t("fact.permissions")} <span className="cn-scope">{c.granted_scopes.join(" · ")}</span>
        </p>
      )}
      {grantable && <ActionLines provider={p} login={view.facebook_login} />}
    </ConsentFold>
  );
  return (
    <>
      {failure !== null && (
        <p className="cn-banner" role="alert">
          {failure}
        </p>
      )}
      {notice !== null && (
        <p className="cn-banner" aria-live="polite">
          {notice}
        </p>
      )}
      <section className="cn-change" aria-labelledby={titleId}>
        <ChangeHead
          card={provider}
          titleId={titleId}
          held={c}
          earlier={c?.earlier_consent === true ? t("earlier") : null}
          locale={locale}
        >
          {c === null && !picking && (
            <button
              type="button"
              className="prop-btn"
              aria-expanded={isOpen}
              aria-controls={`cn-grant-${p.id}`}
              onClick={() => setOpen(!isOpen)}
            >
              {isOpen ? t("close") : t("grant")}
            </button>
          )}
        </ChangeHead>
        <div className="cn-write-body">
          <div className="cn-wp">
            {!(grantable && isOpen && !picking) && consent}
            {/* Meta's own access level: nothing to do with a shop. On both of its cards, since
                either may be the only one in sight. */}
            {!shop && (
              <Fold
                className="cn-allows"
                summary={t("access.label", { level: t(`access.${access.level}.word`) })}
              >
                <p>
                  <strong>{access.headline}</strong> {access.body}
                </p>
                <ul className="cn-routes">
                  {access.routes.map((r) => (
                    <li key={r.title}>
                      <span className="cn-route-title">
                        {r.title}
                        <span className={`word ${r.available ? "ok" : "low"}`}>
                          {r.available ? t("available") : t("unavailable")}
                        </span>
                      </span>
                      <span className="cn-route-detail">{r.detail}</span>
                    </li>
                  ))}
                </ul>
              </Fold>
            )}
            {c !== null && (
              <ConnectedWrite
                c={c}
                tierNote={
                  view.ads_access_note
                    ? tierNote(t, percent(ADS_TIER_FIGURES.pauseAt, locale))
                    : null
                }
                onDisconnected={disconnected}
                onReconnect={() => {
                  setStartAt(null);
                  setOpen(!isOpen);
                }}
                reconnecting={isOpen}
                card={provider}
                ownApp={shop || !view.facebook_login.available}
                onStep={(step) => {
                  setStartAt((was) => ({ step, round: (was?.round ?? 0) + 1 }));
                  setOpen(true);
                }}
              />
            )}
            {c?.status === "connected" && p.held && <p className="cn-note">{p.held}</p>}
            {grantable && picking && (
              <MetaPicker
                provider={p}
                card={provider}
                onDone={done}
                onCancel={(message) => {
                  setPicking(false);
                  setNotice(message);
                }}
                onSignIn={(by) => {
                  const step = by === "own" ? stepAt(ownAppId(provider), "start") : null;
                  setPicking(false);
                  setStartAt((was) =>
                    step === null ? null : { step, round: (was?.round ?? 0) + 1 },
                  );
                  setOpen(true);
                }}
              />
            )}
            {grantable && isOpen && !picking && (
              <ConsentForm
                key={startAt?.round ?? 0}
                provider={p}
                card={provider}
                start={startAt?.step ?? null}
                consent={consent}
                login={view.facebook_login}
                onDone={done}
              />
            )}
          </div>
        </div>
      </section>
    </>
  );
}
