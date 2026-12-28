"use client";

// The connections screen — P2-12, extended for stores (Session C) and for
// analytics and ads (Session D); the owner's Connections design
// (2026-10-17): a list of every source and a separate sheet for
// write access.
//
// What an owner sees about each data source: what it reads (the scope
// registry's own words), whether it is on, that it can never write, and
// when it last read. Settings opens the rest — the permissions it was
// granted (verbatim from the database), whether those were verified or
// only tested, how far its history reaches, the last error, matching,
// sync and disconnect. Connect opens the setup steps and the credential
// form, which render the scope registry (SCOPE_GUIDE), so the screen
// cannot promise a permission the code doesn't declare. Write access
// (P3-20h) keeps visibly apart: its own part and its own consents. Beside the
// list, only the accounts already connected that could be given more
// (TASKS-TEDI 103), each leading to its own consent there.
//
// L-3d: the screen's fixed words are the "connections" catalogue, and so
// are the registry's guide lines and form labels, word for word in English
// (words.ts); dates and counts are the reader's writing. What the server
// words (its errors, the role refusals) stays English until L-4.

import type { ReactNode } from "react";
import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Fold } from "../sheet/Fold";
import { TabPanel, Tabs } from "../ui/Tabs";
import { BusinessKicker } from "../nav/BusinessKicker";
import { PageHead, SheetCard } from "../sheet/PageHead";
import type { ExecView } from "./ExecutionSection";
import { ExecutionSection } from "./ExecutionSection";
import type { EmailView } from "./EmailCampaignSection";
import { EmailCampaignSection } from "./EmailCampaignSection";
import type { GoogleView } from "./GoogleBusinessSection";
import { GoogleBusinessSection } from "./GoogleBusinessSection";
import type { TikTokView } from "./TikTokAdsSection";
import { TikTokAdsSection } from "./TikTokAdsSection";
import type { InstagramLoginView } from "./InstagramLoginSection";
import { InstagramLoginSection } from "./InstagramLoginSection";
import type { TikTokPostingView } from "./TikTokPostingSection";
import { TikTokPostingSection } from "./TikTokPostingSection";
import type { GoogleAdsView } from "./GoogleAdsSection";
import { GoogleAdsSection } from "./GoogleAdsSection";
import { BankStatementSection } from "./BankStatementSection";
import { BookingsImportSection } from "./BookingsImportSection";
import { PageSetupSection } from "./PageSetupSection";
import {
  FixNote,
  FixSteps,
  KeyNote,
  WithSteps,
  stepLink,
  useKeyCheck,
  useSteps,
} from "./ConnectSteps";
import { FilePick } from "./FilePick";
import type { FixPoint, FixStep } from "./fix";
import { needsFixing, needsNewKey, refusedAt, stepAt } from "./fix";
import { Guide } from "./guide";
import { guideScene } from "./guide-scenes";
import { guideFor } from "./guide-data";
import { KEY_FILE_MAX_BYTES, isGoogleKeyFile } from "./key-file";
import type { ConnectId } from "./openings";
import { isConnectId, nowKey } from "./openings";
import { RaiseCard, raiseName } from "./RaiseCard";
import type { WriteCardId } from "./raise";
import { canAsk, cardFromSearch, isWriteCard, stillRaisable, writePlaces } from "./raise";
import { SETUP_STEPS } from "./setup-steps";
import { showCard } from "./show-card";
import type { HeldConnection } from "../../lib/execution/raises";
import { raises } from "../../lib/execution/raises";
import type { CnTab, SocialRow } from "./patch";
import {
  PLATFORM_GROUPS,
  headline,
  inGroup,
  lastRead,
  platformGroup,
  socialRows,
  tabCounts,
  tabFromSearch,
} from "./patch";
import "../../app/connections.css";
import { useRole } from "../auth/RoleContext";
import type {
  SyncDoneLine,
  SyncFailedLine,
  SyncProgressLine,
} from "../../lib/connectors/sync-stream";
import { notOnSale } from "../../lib/connectors/item-status";
import { SYNC_STREAM_TYPE, readSyncStream } from "../../lib/connectors/sync-stream";
import type { AppLocale } from "../../lib/i18n/locales";
import { bold, useCn, useSaid } from "./useCn";
import type { CnTr } from "./words";
import {
  givesText,
  guideLine,
  joinSentences,
  labelList,
  moment,
  percent,
  storedDay,
} from "./words";
import { Retry } from "../sheet/Retry";

type Verification = "reported" | "probed";
type Matching = "product" | "channel" | null;

import type { GuideEntry } from "./words";

interface CredentialField {
  name: string;
  label: string;
  placeholder: string;
  secret: boolean;
  multiline?: boolean;
}

interface ProviderOption {
  id: string;
  label: string;
  scope_verification: Verification;
  guide: GuideEntry[];
  credential_fields: CredentialField[];
  matching: Matching;
}

interface Connection {
  id: string;
  provider: string;
  label: string;
  status: "connected" | "paused" | "failed" | "disconnected";
  scope_verification: Verification;
  granted_scopes: string[];
  cursor: string | null;
  last_sync_at: string | null;
  failure_count: number;
  last_error: string | null;
  created_at: string;
  disconnected_at: string | null;
  history_days: number;
  matching: Matching;
}

interface View {
  connections: Connection[];
  providers: ProviderOption[];
}

interface ExternalItem {
  ref: string;
  title: string;
  status: string | null;
}

interface EntityMappingRow {
  entity_id: string;
  name: string;
  mapped: { ref: string; label_raw: string } | null;
  no_match: boolean;
  suggestion: { ref: string; title: string; score: number } | null;
}

interface MappingView {
  kind: "product" | "channel";
  entity_noun: string;
  item_noun: string;
  entities: EntityMappingRow[];
  items: ExternalItem[];
  unmapped_items: ExternalItem[];
}

type Payload = Record<string, unknown> | null;

const DAY_MS = 86_400_000;
const NONE = "__none__";

function historyLine(c: Connection, t: CnTr, locale: AppLocale): string {
  const days = c.history_days;
  if (c.cursor === null) {
    return c.status === "connected" ? t("history.notSynced", { days }) : t("history.never");
  }
  const through = Date.parse(`${c.cursor}T00:00:00Z`);
  const windowStart = Date.now() - days * DAY_MS;
  const pct = Math.max(
    0,
    Math.min(100, Math.round(((through - windowStart) / (days * DAY_MS)) * 100)),
  );
  const day = storedDay(c.cursor, locale);
  return pct >= 99
    ? t("history.upToDate", { day, days })
    : t("history.readThrough", { day, share: percent(pct, locale), days });
}

function when(iso: string | null, t: CnTr, locale: AppLocale): string {
  if (iso === null) return t("settings.never");
  return moment(iso, locale);
}

/** A connection's status word: connected, paused, failed or disconnected. */
export function statusWord(t: CnTr, status: string): string {
  return t.has(`status.${status}`) ? t(`status.${status}`) : status;
}

async function send(
  url: string,
  method: "POST" | "PUT" | "DELETE",
  body: unknown,
): Promise<{ ok: boolean; payload: Payload }> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await res.json().catch(() => null)) as Payload;
  return { ok: res.ok, payload };
}

/**
 * "Sync now", with the read's progress as it arrives (a line per page: see
 * lib/connectors/sync-stream). A plain answer, which is what a refusal is,
 * reads as it always did. A stream that ends without its last line is a read
 * whose outcome is not known here: the caller says the server wasn't reached.
 */
async function readNow(
  id: string,
  onProgress: (line: SyncProgressLine) => void,
): Promise<{ ok: boolean; payload: Payload }> {
  const res = await fetch("/api/connections/sync", {
    method: "POST",
    headers: { "content-type": "application/json", accept: SYNC_STREAM_TYPE },
    body: JSON.stringify({ id }),
  });
  if (!(res.headers.get("content-type") ?? "").includes(SYNC_STREAM_TYPE) || res.body === null) {
    return { ok: res.ok, payload: (await res.json().catch(() => null)) as Payload };
  }
  const end: { line: SyncDoneLine | SyncFailedLine | null } = { line: null };
  await readSyncStream(res.body, (line) => {
    if (line.type === "progress") onProgress(line);
    else end.line = line;
  });
  if (end.line === null) throw new Error("the read's stream ended without its outcome");
  if (end.line.type === "failed") return { ok: false, payload: { error: end.line.error } };
  return { ok: true, payload: { ...end.line } };
}

/** The server's refusal (said in the reader's language when it is SYB's own — L-4c), or the fallback. */
const errorText = (payload: Payload, fallback: string, said: (text: string) => string): string =>
  typeof payload?.error === "string" ? said(payload.error) : fallback;

function checkedLine(c: Connection, t: CnTr): string {
  return c.scope_verification === "reported"
    ? t("settings.checkedReported", { label: c.label })
    : t("settings.checkedProbed", { label: c.label });
}

/* ── matching (P2-15, P2-18) ── */

function MappingPanel({ connection }: { connection: Connection }) {
  const { t } = useCn();
  const said = useSaid();
  const [view, setView] = useState<MappingView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/connections/mapping?id=${encodeURIComponent(connection.id)}`);
      const payload = (await res.json().catch(() => null)) as Payload;
      if (!res.ok) {
        setError(errorText(payload, t("mapping.couldntRead", { label: connection.label }), said));
        return;
      }
      setView(payload as unknown as MappingView);
    } catch {
      setError(t("unreachable"));
    }
  }, [connection.id, connection.label, t, said]);

  useEffect(() => {
    void load();
  }, [load]);

  const confirm = async (entity: EntityMappingRow) => {
    const choice = choices[entity.entity_id] ?? entity.suggestion?.ref ?? "";
    if (choice === "") return;
    setBusy(entity.entity_id);
    setError(null);
    try {
      const { ok, payload } = await send("/api/connections/mapping", "PUT", {
        id: connection.id,
        entity_id: entity.entity_id,
        ref: choice === NONE ? null : choice,
      });
      if (!ok) {
        setError(errorText(payload, t("mapping.notSaved"), said));
        return;
      }
      setView(payload as unknown as MappingView);
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(null);
    }
  };

  if (error !== null && view === null) return <p className="cn-error">{error}</p>;
  if (view === null) {
    return <p className="cn-note">{t("mapping.reading", { label: connection.label })}</p>;
  }
  const kind = view.kind;
  if (view.entities.length === 0) {
    return <p className="cn-note">{t(`mapping.${kind}.none`)}</p>;
  }

  const unmatchedCount = view.unmapped_items.length;
  /** A product's name, saying so when it isn't on sale: an old copy can share a live one's name. */
  const named = (ref: string, title: string): string => {
    const why = notOnSale(view.items.find((i) => i.ref === ref)?.status ?? null);
    return why === null ? title : t(`mapping.notOnSale.${why}`, { title });
  };
  return (
    <div className="cn-mapping">
      <Fold>
        <p>{t(`mapping.${kind}.intro`, { label: connection.label })}</p>
      </Fold>
      <ul className="cn-map-list">
        {view.entities.map((entity) => {
          const selected = choices[entity.entity_id] ?? entity.suggestion?.ref ?? "";
          return (
            <li key={entity.entity_id} className="cn-map-row">
              <span className="cn-map-offer">{entity.name}</span>
              {entity.mapped !== null ? (
                <span className="cn-map-state">
                  {t.rich("mapping.matchedTo", {
                    ...bold,
                    label: named(entity.mapped.ref, entity.mapped.label_raw),
                  })}
                </span>
              ) : entity.no_match ? (
                <span className="cn-map-state">{t(`mapping.${kind}.noMatch`)}</span>
              ) : (
                <span className="cn-map-state">{t("mapping.notMatched")}</span>
              )}
              <span className="cn-map-pick">
                <select
                  className="cn-input"
                  value={selected}
                  aria-label={t(`mapping.${kind}.select`, {
                    label: connection.label,
                    name: entity.name,
                  })}
                  onChange={(e) =>
                    setChoices((prev) => ({ ...prev, [entity.entity_id]: e.target.value }))
                  }
                  disabled={busy !== null}
                >
                  <option value="">{t(`mapping.${kind}.choose`)}</option>
                  {entity.suggestion !== null && (
                    <option value={entity.suggestion.ref}>
                      {t("mapping.suggested", {
                        title: named(entity.suggestion.ref, entity.suggestion.title),
                      })}
                    </option>
                  )}
                  {view.items
                    .filter((i) => i.ref !== entity.suggestion?.ref)
                    .map((i) => (
                      <option key={i.ref} value={i.ref}>
                        {named(i.ref, i.title)}
                      </option>
                    ))}
                  <option value={NONE}>{t("mapping.noneOfThese")}</option>
                </select>
                <button
                  className="ghost"
                  disabled={busy !== null || selected === ""}
                  onClick={() => void confirm(entity)}
                >
                  {busy === entity.entity_id ? t("mapping.saving") : t("mapping.confirm")}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {error !== null && <p className="cn-error">{error}</p>}
      {unmatchedCount > 0 && (
        <p className="cn-note">
          {t(`mapping.${kind}.unmatched`, { count: unmatchedCount, label: connection.label })}
        </p>
      )}
    </div>
  );
}

/* ── connecting ── */

function GuideList({ provider }: { provider: ProviderOption }) {
  const { t } = useCn();
  return (
    <ul className="cn-list">
      {provider.guide.map((g, i) => {
        const line = guideLine(t, provider.id, i, g);
        return (
          <li key={`${g.scope}:${i}`}>
            {t.rich("guide.line", { ...bold, grant: line.grant, why: line.why })}
          </li>
        );
      })}
    </ul>
  );
}

function Steps({ provider }: { provider: ProviderOption }) {
  const { t } = useCn();
  const plan = SETUP_STEPS[provider.id];
  if (plan === undefined) return <GuideList provider={provider} />;
  return (
    <>
      <Guide
        steps={plan.steps.map((step) => ({
          words: (
            <>
              {t.rich(`steps.${provider.id}.${step}`, { ...bold, link: stepLink })}
              {step === plan.guideAfter && <GuideList provider={provider} />}
            </>
          ),
          scene: guideScene(provider.id, step),
        }))}
      />
      {plan.guideAfter === null && plan.reads !== undefined && (
        <>
          <p className="cn-note">{t(`stepNotes.${plan.reads}`)}</p>
          <GuideList provider={provider} />
        </>
      )}
      {plan.after?.map((note) => (
        <p key={note} className="cn-note">
          {t(`stepNotes.${note}`)}
        </p>
      ))}
    </>
  );
}

/** What must be known before a platform's steps are started. */
function BeforeNotes({ provider }: { provider: ProviderOption }) {
  const { t } = useCn();
  return SETUP_STEPS[provider.id]?.before?.map((note) => (
    <p key={note} className="cn-note">
      {t(`stepNotes.${note}`)}
    </p>
  ));
}

/** What the key lets ScaleX read, why, and how that is checked: the registry's own list (rule 9). */
function ReadsNote({ provider }: { provider: ProviderOption }) {
  const { t } = useCn();
  const walked = isConnectId(provider.id) && guideFor(provider.id) !== null;
  return (
    <Fold summary={t("opening.reads")}>
      <GuideList provider={provider} />
      <p>
        {provider.scope_verification === "reported"
          ? t("verify.reported", { label: provider.label })
          : t(provider.id === "stripe" ? "verify.probedStripe" : "verify.probed", {
              label: provider.label,
            })}
      </p>
      {/* Said under the written steps; a walk has no place for them. */}
      {walked &&
        SETUP_STEPS[provider.id]?.after?.map((note) => <p key={note}>{t(`stepNotes.${note}`)}</p>)}
      <p>{t("connect.encrypted")}</p>
    </Fold>
  );
}

/* ── a connected source's settings ── */

/** A read under way: whose, where it was asked for, how far it has got. */
interface ReadState {
  id: string;
  /** Asked for in the source's own row, or by the buttons above the tabs. */
  from: "row" | "top";
  label: string;
  step: SyncProgressLine["step"];
  /** Daily figures stored so far. */
  observations: number;
}

/**
 * A read as it goes: said once to a screen reader, then the count rising in
 * sight and a bar that moves while it does. How it ended is said after it, by
 * whoever showed this.
 */
function ReadProgress({ progress }: { progress: ReadState }) {
  const { t } = useCn();
  return (
    <div className="cn-banner cn-reading">
      <p className="sr-only" role="status">
        {t("banner.readingOne", { label: progress.label })}
      </p>
      <p className="cn-reading-line">
        {progress.step === "working"
          ? t("sync.working", { label: progress.label })
          : t("sync.reading", { label: progress.label, count: progress.observations })}
      </p>
      <span className="cn-reading-bar" aria-hidden="true" />
    </div>
  );
}

function SourceSettings({
  connection: c,
  provider,
  busy,
  confirming,
  progress,
  note,
  onSync,
  onAskDisconnect,
  onNewKey,
  onCancel,
  onDisconnect,
}: {
  connection: Connection;
  /** The source as it is offered: its steps. Null when it no longer is. */
  provider: ProviderOption | null;
  busy: boolean;
  confirming: boolean;
  /** This source's read, when it was asked for here and is under way. */
  progress: ReadState | null;
  /** How the last read asked for here ended. */
  note: string | null;
  onSync: () => void;
  onAskDisconnect: () => void;
  /** Disconnect, and open the form for another key at the step that makes one. */
  onNewKey: () => void;
  onCancel: () => void;
  onDisconnect: () => void;
}) {
  const { t, locale } = useCn();
  const said = useSaid();
  const [matching, setMatching] = useState(false);
  const point = c.last_error === null ? null : refusedAt(c.last_error);

  return (
    <div className="cn-detail">
      {c.last_error !== null && (
        <div className="cn-wrong">
          <p className="cn-error">
            {joinSentences(
              [
                said(c.last_error),
                c.failure_count > 1 ? t("settings.inARow", { count: c.failure_count }) : "",
              ],
              locale,
            )}
          </p>
          {isConnectId(c.provider) && provider !== null && (
            <FixSteps id={c.provider} point={point} written={<Steps provider={provider} />} />
          )}
        </div>
      )}
      <dl className="cn-facts">
        <dt>{t("settings.access")}</dt>
        <dd>
          <span className="word boxed">{t("settings.readOnly")}</span>{" "}
          <span className={`word ${c.status === "connected" ? "ok" : "alarm"}`}>
            {statusWord(t, c.status)}
          </span>
        </dd>
        <dt>{t("settings.granted")}</dt>
        <dd>
          <span className="cn-scope">
            {c.granted_scopes.length > 0
              ? c.granted_scopes.join(" · ")
              : t("settings.nothingRecorded")}
          </span>
        </dd>
        <dt>{t("settings.checked")}</dt>
        <dd>{checkedLine(c, t)}</dd>
        <dt>{t("settings.lastSync")}</dt>
        <dd>{when(c.last_sync_at, t, locale)}</dd>
        <dt>{t("settings.history")}</dt>
        <dd>{historyLine(c, t, locale)}</dd>
        {c.provider === "shopify" && (
          <>
            <dt>{t("settings.carts")}</dt>
            <dd>
              {joinSentences(
                [
                  t("settings.cartsRead"),
                  c.granted_scopes.includes("read_customers")
                    ? t("settings.cartsCustomers")
                    : t("settings.cartsNoCustomers"),
                ],
                locale,
              )}
            </dd>
          </>
        )}
      </dl>

      <div className="cn-acts">
        {c.status === "connected" && !confirming && (
          <button type="button" className="ghost" disabled={busy} onClick={onSync}>
            {busy ? t("settings.syncing") : t("settings.syncNow")}
          </button>
        )}
        {provider !== null && needsNewKey(c.status, point) && !confirming && (
          <button type="button" className="ghost" disabled={busy} onClick={onNewKey}>
            {t("fix.newKey")}
          </button>
        )}
        {c.matching !== null && c.status !== "disconnected" && !confirming && (
          <button
            type="button"
            className="ghost"
            aria-pressed={matching}
            disabled={busy}
            onClick={() => setMatching((m) => !m)}
          >
            {matching
              ? t("settings.hideMatching")
              : c.matching === "product"
                ? t("settings.matchProducts")
                : t("settings.matchChannels")}
          </button>
        )}
        {confirming ? (
          <>
            <span className="cn-confirm">{t("settings.disconnectAsk", { label: c.label })}</span>
            <button type="button" className="ghost" disabled={busy} onClick={onDisconnect}>
              {t("settings.yesDisconnect")}
            </button>
            <button type="button" className="ghost quiet" disabled={busy} onClick={onCancel}>
              {t("settings.keepIt")}
            </button>
          </>
        ) : (
          <button type="button" className="ghost quiet" disabled={busy} onClick={onAskDisconnect}>
            {t("settings.disconnect")}
          </button>
        )}
      </div>
      {progress !== null && <ReadProgress progress={progress} />}
      {progress === null && note !== null && (
        <p className="cn-banner cn-read-note" role="status">
          {note}
        </p>
      )}

      {matching && <MappingPanel connection={c} />}
    </div>
  );
}

/* ── connecting one source ── */

/**
 * A Google key file: chosen from the computer, or pasted. A chosen file is
 * read here in the browser, into the same box a paste fills; one that isn't a
 * key file is refused and the box is left as it was.
 */
function KeyFileField({
  label,
  placeholder,
  value,
  disabled,
  onChange,
  onLook,
}: {
  label: string;
  placeholder: string;
  value: string;
  disabled: boolean;
  onChange: (text: string) => void;
  /** What is in the box is whole: pasted, chosen or left. */
  onLook: () => void;
}) {
  const { t } = useCn();
  const [name, setName] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);

  const pick = async (file: File) => {
    const text = file.size > KEY_FILE_MAX_BYTES ? "" : await file.text().catch(() => "");
    const good = isGoogleKeyFile(text);
    setRefused(!good);
    if (!good) return;
    setName(file.name);
    onChange(text);
    onLook();
  };

  return (
    <>
      <label className="cn-field">
        <span className="cn-field-label">{label}</span>
        <FilePick
          accept=".json,application/json"
          disabled={disabled}
          name={name}
          onPick={(file) => void pick(file)}
        />
      </label>
      {refused && (
        <p className="cn-error" role="alert">
          {t("keyFile.refused")}
        </p>
      )}
      <label className="cn-field">
        <span className="cn-field-label">{t("keyFile.orPaste")}</span>
        <textarea
          className="cn-input cn-textarea"
          rows={6}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            setName(null);
            setRefused(false);
            onChange(e.target.value);
          }}
          onPaste={onLook}
          onBlur={onLook}
          disabled={disabled}
        />
      </label>
    </>
  );
}

function ConnectPanel({
  provider,
  start,
  onStart,
  onConnected,
}: {
  provider: ProviderOption;
  /** The step to open at, when another key is needed. */
  start: FixStep | null;
  onStart: () => void;
  onConnected: (made: Connection | null) => Promise<void>;
}) {
  const { t } = useCn();
  const steps = useSteps(start);
  // The fixture has no steps of its own: it is there for tests and local work.
  const id: ConnectId | null = isConnectId(provider.id) ? provider.id : null;
  const [refused, setRefused] = useState<FixPoint | null>(null);
  const said = useSaid();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fields = provider.credential_fields;
  /** A form field's label and placeholder in the reader's words; the registry's where it is a code. */
  const fieldWords = (f: CredentialField) => {
    const key = `field.${provider.id}.${f.name}`;
    return {
      label: t.has(`${key}.label`) ? t(`${key}.label`) : f.label,
      placeholder: t.has(`${key}.placeholder`) ? t(`${key}.placeholder`) : f.placeholder,
    };
  };
  const complete = fields.every((f) => (values[f.name] ?? "").trim() !== "");
  const { verdict, look, forget, wrong } = useKeyCheck(id, values);
  const change = (name: string, text: string) => {
    setValues((prev) => ({ ...prev, [name]: text }));
    if (text === "") forget(name);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    onStart();
    setBusy(true);
    setError(null);
    setRefused(null);
    // One field travels as itself; several travel as one JSON object,
    // encrypted and stored whole (lib/connectors/credentials.ts).
    const only = fields[0];
    const secret =
      fields.length === 1 && only
        ? (values[only.name] ?? "").trim()
        : JSON.stringify(
            Object.fromEntries(fields.map((f) => [f.name, (values[f.name] ?? "").trim()])),
          );
    try {
      const { ok, payload } = await send("/api/connections", "POST", {
        provider: provider.id,
        secret,
      });
      if (!ok) {
        setError(errorText(payload, t("connect.failed"), said));
        setRefused(typeof payload?.error === "string" ? refusedAt(payload.error) : null);
        return;
      }
      setValues({});
      await onConnected(payload as unknown as Connection | null);
    } catch {
      setError(t("unreachable"));
    } finally {
      setBusy(false);
    }
  };

  const form = (
    <>
      <form className="cn-form" onSubmit={(e) => void submit(e)}>
        {fields.map((f) => (
          <div key={f.name} className="cn-field-said">
            {/* The only fields of several lines are Google's key files. */}
            {f.multiline ? (
              <KeyFileField
                label={fieldWords(f).label}
                placeholder={fieldWords(f).placeholder}
                value={values[f.name] ?? ""}
                disabled={busy}
                onChange={(text) => change(f.name, text)}
                onLook={() => look(f.name)}
              />
            ) : (
              <label className="cn-field">
                <span className="cn-field-label">{fieldWords(f).label}</span>
                <input
                  className="cn-input"
                  type={f.secret ? "password" : "text"}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={fieldWords(f).placeholder}
                  value={values[f.name] ?? ""}
                  onChange={(e) => change(f.name, e.target.value)}
                  onPaste={() => look(f.name)}
                  onBlur={() => look(f.name)}
                  disabled={busy}
                />
              </label>
            )}
            {id !== null && <KeyNote id={id} verdict={verdict(f.name)} onStep={steps.show} />}
          </div>
        ))}
        {error !== null && (
          <div role="alert">
            <p className="cn-error">{error}</p>
            {id !== null && <FixNote id={id} point={refused} onStep={steps.show} />}
          </div>
        )}
        <button className="next" type="submit" disabled={busy || !complete || wrong}>
          {busy ? t("connect.checking") : t("connect.button", { label: provider.label })}
        </button>
      </form>
      <ReadsNote provider={provider} />
    </>
  );

  return (
    <div className="cn-detail cn-connect">
      {id === null ? (
        form
      ) : (
        <WithSteps
          id={id}
          steps={steps}
          written={<Steps provider={provider} />}
          note={<BeforeNotes provider={provider} />}
        >
          {form}
        </WithSteps>
      )}
    </div>
  );
}

/* ── the screen ── */

interface PanelRow {
  id: string;
  label: string;
  gives: string;
  provider: ProviderOption | null;
  connection: Connection | null;
}

/** Where a platform stands: when it was last read, or that it needs fixing. Nothing when it isn't connected. */
function Standing({
  status,
  error = null,
  at,
}: {
  status: Connection["status"] | null;
  /** The last refusal, as it was stored. */
  error?: string | null;
  at?: string | undefined;
}) {
  const { t } = useCn();
  if (status === null) return null;
  if (needsFixing(status, error)) return <span className="word alarm">{t("fix.needs")}</span>;
  return at === undefined || at === "-" ? (
    <span className="word ok">{t("status.connected")}</span>
  ) : (
    <>
      {t("panel.lastRead")} <span className="cn-at">{at}</span>
    </>
  );
}

/** The permission card behind each social connection in the list. */
const SOCIAL_CARD: Readonly<Record<SocialRow["via"], WriteCardId>> = {
  meta_publish: "meta_publish",
  instagram: "instagram_publish",
  tiktok: "tiktok_publish",
};

/** Where the person is taken on the last part: one permission's card, or everything not given yet. */
type GoTo = { card: WriteCardId; open: boolean } | "all";

/** Instagram, Facebook or TikTok in the list; its button opens the connection that holds it. */
function SocialPlatformRow({ row, onOpen }: { row: SocialRow; onOpen: () => void }) {
  const { t } = useCn();
  return (
    <tr>
      <th scope="row" className="cn-name">
        {row.label}
        <span className="cn-gives">
          {t(row.reads ? "panel.social.postsAndReads" : "panel.social.posts")}
        </span>
      </th>
      <td className="cn-last">
        {row.available ? <Standing status={row.status} /> : t("tiktok.notSetUpYet")}
      </td>
      <td className="cn-act">
        {row.available && (
          <button type="button" className="prop-btn" onClick={onOpen}>
            {row.status !== null ? t("panel.settings") : t("panel.connect")}
            <span className="sr-only"> {row.label}</span>
          </button>
        )}
      </td>
    </tr>
  );
}

export function ConnectionsScreen() {
  // Idea 52: connecting, and granting write access, are an owner's (lib/auth/roles).
  const { t, locale } = useCn();
  const said = useSaid();
  const role = useRole();
  const connectWhy = role.why("connections.manage");
  // I-52b: a manager may read a connected source again, though the panel stays locked.
  const syncWhy = role.why("connections.sync");
  const consentWhy = role.why("write_access.manage");
  const [view, setView] = useState<View | null>(null);
  const [exec, setExec] = useState<ExecView | null>(null);
  // L6: the screen in three parts. The address is read after the first paint,
  // so the server's and the browser's first render agree (as useAddressParam
  // does), and before any section is drawn: they wait for the screen's data,
  // and a section clears its own sign-in result from the address.
  const [tab, setTab] = useState<CnTab>("read");
  // TASKS-TEDI 103: the permission asked for, by a button or by the address; the others fold away.
  const [asked, setAsked] = useState<WriteCardId | null>(null);
  /** Cards that just changed: they stay in sight, with what they say about it. */
  const [kept, setKept] = useState<ReadonlySet<WriteCardId>>(new Set());
  const [restOpen, setRestOpen] = useState(false);
  /** The source just connected, until its row under "Give more access" has been said. */
  const [connected, setConnected] = useState<string | null>(null);
  /** What it could be given, said to a screen reader until the next connect or disconnect. */
  const [raisedNow, setRaisedNow] = useState<readonly WriteCardId[]>([]);
  useEffect(() => {
    const part = tabFromSearch(window.location.search);
    if (part !== null) setTab(part);
    setAsked(cardFromSearch(window.location.search));
  }, []);
  // P4-15: campaign email, its own consent.
  const [email, setEmail] = useState<EmailView | null>(null);
  // I-45a: Google Business Profile, its own consent, used only to read reviews.
  const [google, setGoogle] = useState<GoogleView | null>(null);
  // 2026-11-08: TikTok posting, its own consent.
  const [tiktok, setTiktok] = useState<TikTokPostingView | null>(null);
  // 2026-12-15: Instagram posting through Instagram's own sign-in, its own consent.
  const [instagram, setInstagram] = useState<InstagramLoginView | null>(null);
  // Whether Meta's connection has an Instagram account with its Page (the set-up guide's own read).
  const [page, setPage] = useState<{ page: boolean; instagram: boolean } | null>(null);
  // TASKS-TEDI 92: the permission whose button was pressed in the list, or "all" for the rest of them.
  const [goTo, setGoTo] = useState<GoTo | null>(null);
  useEffect(() => {
    // Once its part is on screen: a hidden section can't be scrolled to.
    if (goTo === null || tab !== "write") return;
    if (goTo === "all") {
      const first =
        document.getElementById("cn-write-rest") ?? document.getElementById("cn-write-start");
      first?.scrollIntoView({ block: "start" });
      first?.focus({ preventScroll: true });
    } else showCard(goTo);
    setGoTo(null);
  }, [goTo, tab]);
  // P2-20 / P3-22: Google Ads, its own consent — reads spend, changes only what's approved.
  const [gads, setGads] = useState<GoogleAdsView | null>(null);
  // TikTok Ads: reading and acting, one consent (TikTok can't separate them for one app).
  const [ttads, setTtads] = useState<TikTokView | null>(null);
  // The headline speaks for writing too, so it waits until that side has answered.
  const [execDone, setExecDone] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "signed_out" | "error">("loading");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** A read under way: whose, where it was asked for, how far it has got. */
  const [progress, setProgress] = useState<ReadState | null>(null);
  /** How the last read asked for in a source's own row ended: said there, where the owner is looking. */
  const [rowNote, setRowNote] = useState<{ id: string; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  /** The confirmation is for putting another key in, at the step that makes one. */
  const [renewing, setRenewing] = useState<{ step: FixStep | null } | null>(null);
  /** The row whose form opens at a step: its old key was just taken out. */
  const [renewed, setRenewed] = useState<{ row: string; step: FixStep | null } | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const loadExec = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/execute");
      setExec(res.ok ? ((await res.json()) as ExecView) : null);
    } catch {
      setExec(null);
    } finally {
      setExecDone(true);
    }
  }, []);

  const loadGoogle = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/google-business");
      setGoogle(res.ok ? ((await res.json()) as GoogleView) : null);
    } catch {
      setGoogle(null);
    }
  }, []);

  const loadTiktok = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/tiktok-posting");
      setTiktok(res.ok ? ((await res.json()) as TikTokPostingView) : null);
    } catch {
      setTiktok(null);
    }
  }, []);

  const loadInstagram = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/instagram");
      setInstagram(res.ok ? ((await res.json()) as InstagramLoginView) : null);
    } catch {
      setInstagram(null);
    }
  }, []);

  const loadGads = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/google-ads");
      setGads(res.ok ? ((await res.json()) as GoogleAdsView) : null);
    } catch {
      setGads(null);
    }
  }, []);

  const loadTtads = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/tiktok");
      setTtads(res.ok ? ((await res.json()) as TikTokView) : null);
    } catch {
      setTtads(null);
    }
  }, []);

  const loadEmail = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/email");
      setEmail(res.ok ? ((await res.json()) as EmailView) : null);
    } catch {
      setEmail(null);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/connections");
      if (res.status === 401) {
        setState("signed_out");
        return;
      }
      if (!res.ok) {
        setState("error");
        return;
      }
      setView((await res.json()) as View);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    void load();
    void loadExec();
    void loadEmail();
    void loadGoogle();
    void loadTiktok();
    void loadInstagram();
    void loadGads();
    void loadTtads();
  }, [load, loadExec, loadEmail, loadGoogle, loadTiktok, loadInstagram, loadGads, loadTtads]);

  /** Again after Meta's publishing changed: whether its Page has Instagram with it. */
  const loadPage = useCallback(async () => {
    try {
      const res = await fetch("/api/page-setup");
      if (res.ok)
        setPage(((await res.json()) as { connected: NonNullable<typeof page> }).connected);
    } catch {
      // What was known stays.
    }
  }, []);

  /** A permission was given or taken back: read it again, and stay with its card where it now stands. */
  const changed = async (card: WriteCardId, ...reload: (() => Promise<void>)[]) => {
    setKept((k) => new Set(k).add(card));
    await Promise.all([loadExec(), ...reload.map((f) => f())]);
    setGoTo({ card, open: false });
  };

  // What an account already connected could still be given, and what paused (lib/execution/raises).
  const live = (view?.connections ?? []).filter((c) => c.status !== "disconnected");
  const held: HeldConnection[] = exec?.connections.filter((c) => c.status !== "disconnected") ?? [];
  const holds = (id: WriteCardId) => held.some((c) => c.provider === id);
  const instagramApart = instagram?.configured === true || holds("instagram_publish");
  const more = raises({
    reads: live,
    writes: exec === null ? null : held,
    offered: (id) =>
      canAsk(id, {
        signIns: {
          instagram_publish: instagram,
          tiktok_publish: tiktok,
          tiktok_ads: ttads,
          google_business_reviews: google,
          google_ads: gads,
        },
        listed: exec?.providers.map((p) => p.id) ?? [],
      }),
    // Until it is known that the Page has no Instagram with it, nothing more is offered for it.
    covered: new Set(
      holds("meta_publish") && page?.instagram !== false ? (["instagram_publish"] as const) : [],
    ),
  }).filter((r) => isWriteCard(r.write));
  const raised = more.filter((r) => r.from !== null && r.from === connected).map((r) => r.write);
  const raisedKey = raised.join(" ");
  useEffect(() => {
    if (connected === null) return;
    const now = raisedKey.split(" ").filter(isWriteCard);
    if (now.length > 0) {
      setRaisedNow(now);
    }
    setConnected(null);
  }, [connected, raisedKey]);
  const raisedNames = stillRaisable(raisedNow, more).map((id) =>
    raiseName(t, id, instagramApart, locale),
  );

  /**
   * Read one source again now. Its progress and how it ended are said where it
   * was asked for: in the source's own row, or by the buttons above the tabs.
   * The first read starts by itself once a source is connected, and ends with
   * what ScaleX can do now.
   */
  const syncNow = async (c: Connection, from: ReadState["from"], first = false) => {
    const say = (text: string) =>
      from === "row" ? setRowNote({ id: c.id, text }) : setNotice(text);
    setBusy(c.id);
    setNotice(first ? t("firstRead.start", { label: c.label }) : null);
    setRowNote(null);
    setProgress({ id: c.id, from, label: c.label, step: "reading", observations: 0 });
    try {
      const { ok, payload } = await readNow(c.id, (line) =>
        setProgress({
          id: c.id,
          from,
          label: c.label,
          step: line.step,
          observations: line.observations,
        }),
      );
      if (!ok) {
        say(errorText(payload, t("sync.didntRun"), said));
      } else if (payload?.skipped === "locked") {
        say(t("sync.locked", { label: c.label }));
      } else if (payload?.ok === true) {
        const count = typeof payload.observations === "number" ? payload.observations : 0;
        say(
          first
            ? joinSentences(
                [
                  t("firstRead.done", { label: c.label, count }),
                  count > 0 && isConnectId(c.provider) ? t(nowKey(c.provider)) : "",
                ],
                locale,
              )
            : t("sync.done", { label: c.label, count }),
        );
      } else {
        say(
          t("sync.failed", {
            label: c.label,
            reason: errorText(payload, t("sync.noReason"), said),
          }),
        );
      }
      await load();
    } catch {
      say(t("unreachable"));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const disconnectOne = async (c: Connection) => {
    setRaisedNow([]);
    setBusy(c.id);
    try {
      const { ok, payload } = await send("/api/connections", "DELETE", { id: c.id });
      setNotice(
        ok
          ? t("settings.disconnected", { label: c.label })
          : errorText(payload, t("settings.disconnectFailed"), said),
      );
      setConfirming(null);
      const again = ok && renewing !== null;
      setRenewing(null);
      await load();
      // For another key its row stays open, now with the form.
      setRenewed(again ? { row: c.provider, step: renewing.step } : null);
      setOpen(again ? c.provider : null);
    } catch {
      setNotice(t("unreachable"));
    } finally {
      setBusy(null);
    }
  };

  if (state === "loading" || (state === "ready" && !execDone)) {
    return (
      <main className="screen cn-screen">
        <PageHead kicker={<BusinessKicker screen="connections" />} title={t("loading")} />
      </main>
    );
  }
  if (state === "error") {
    return (
      <main className="screen cn-screen">
        <PageHead kicker={<BusinessKicker screen="connections" />} title={t("error.title")} />
        <SheetCard title={t("error.cardTitle")}>
          <p className="cn-copy">{t("error.body")}</p>
          <Retry />
        </SheetCard>
      </main>
    );
  }
  if (state === "signed_out") {
    return (
      <main className="screen cn-screen">
        <PageHead kicker={<BusinessKicker screen="connections" />} title={t("signedOut.title")} />
        <SheetCard title={t("signedOut.cardTitle")}>
          <p className="cn-copy">{t("signedOut.body")}</p>
          <Link className="next" href="/login">
            {t("signedOut.signIn")} <span aria-hidden="true">→</span>
          </Link>
        </SheetCard>
      </main>
    );
  }
  if (view === null) return null;

  const past = view.connections.filter((c) => c.status === "disconnected");
  const now = Date.now();

  // Every offered source, with its live connection when there is one;
  // a live connection to a source no longer offered still gets its row.
  const rows: PanelRow[] = view.providers.map((p) => ({
    id: p.id,
    label: p.label,
    gives: givesText(t, p.id, p.guide, locale),
    provider: p,
    connection: live.find((c) => c.provider === p.id) ?? null,
  }));
  for (const c of live) {
    if (!rows.some((r) => r.id === c.provider)) {
      rows.push({ id: c.provider, label: c.label, gives: "", provider: null, connection: c });
    }
  }

  // The write side's names in the reader's words (English keeps the server's).
  const writes =
    exec === null
      ? null
      : exec.connections.map((c) => ({
          ...c,
          label:
            locale !== "en" && t.has(`write.label.${c.provider}`)
              ? t(`write.label.${c.provider}`)
              : c.label,
        }));
  const title = headline(live, writes, t, locale);
  const counts = tabCounts(live, writes);
  const social = socialRows({
    meta:
      exec?.connections.find((c) => c.provider === "meta_publish" && c.status !== "disconnected")
        ?.status ?? null,
    metaHasInstagram: page?.instagram === true,
    instagram:
      instagram === null
        ? null
        : { configured: instagram.configured, status: instagram.connection?.status ?? null },
    tiktok:
      tiktok === null
        ? null
        : { configured: tiktok.configured, status: tiktok.connection?.status ?? null },
  });
  const show = (where: GoTo) => {
    setTab("write");
    setGoTo(where);
    setRestOpen(where === "all");
    if (where === "all") return;
    setAsked(where.card);
    setKept(new Set());
  };

  const execCard = (id: "meta_ads" | "meta_publish" | "shopify_write"): ReactNode =>
    exec !== null && exec.providers.some((p) => p.id === id) ? (
      <ExecutionSection
        view={exec}
        provider={id}
        onChanged={() => (id === "meta_publish" ? changed(id, loadPage) : changed(id))}
      />
    ) : null;
  const cards: Readonly<Record<WriteCardId, ReactNode>> = {
    meta_ads: execCard("meta_ads"),
    meta_publish: execCard("meta_publish"),
    // 2026-12-15: Instagram through Instagram's own sign-in — no Page needed, no delete.
    instagram_publish: instagram !== null && (
      <InstagramLoginSection
        view={instagram}
        onChanged={() => changed("instagram_publish", loadInstagram)}
      />
    ),
    // 2026-11-08: TikTok posting — the videos you approve, private until TikTok's audit.
    tiktok_publish: tiktok !== null && (
      <TikTokPostingSection view={tiktok} onChanged={() => changed("tiktok_publish", loadTiktok)} />
    ),
    // TikTok Ads — reading and acting are one TikTok permission list, so one consent.
    tiktok_ads: ttads !== null && (
      <TikTokAdsSection view={ttads} onChanged={() => changed("tiktok_ads", loadTtads, load)} />
    ),
    shopify_write: execCard("shopify_write"),
    // I-45a: Google Business Profile — a permission that can write; reads reviews, posts what you approve.
    google_business_reviews: google !== null && (
      <GoogleBusinessSection
        view={google}
        earlier={held.some((c) => c.provider === "google_business_reviews" && c.earlier_consent)}
        onChanged={() => changed("google_business_reviews", loadGoogle)}
      />
    ),
    // P2-20 / P3-22: Google Ads — a permission that can write; SYB reads, and changes only what you approve.
    google_ads: gads !== null && (
      <GoogleAdsSection view={gads} onChanged={() => changed("google_ads", loadGads, load)} />
    ),
    // P4-15: campaign email — no token of yours, SYB's own email service, your consent.
    email_campaign: email !== null && (
      <EmailCampaignSection view={email} onChanged={() => changed("email_campaign", loadEmail)} />
    ),
  };
  const places = writePlaces({
    drawn: (Object.keys(cards) as WriteCardId[]).filter((id) => Boolean(cards[id])),
    // The write side's own list, and each card's own word where that couldn't be read.
    held: new Set([
      ...held.map((c) => c.provider),
      ...(instagram?.connection ? ["instagram_publish"] : []),
      ...(tiktok?.connection ? ["tiktok_publish"] : []),
      ...(ttads?.connection ? ["tiktok_ads"] : []),
      ...(google?.connection ? ["google_business_reviews"] : []),
      ...(gads?.connection ? ["google_ads"] : []),
      ...(email?.connection ? ["email_campaign"] : []),
    ]),
    raisable: new Set(more.map((r) => r.write)),
    asked,
    // A sign-in waiting for its account to be picked is not folded away.
    kept: new Set([
      ...kept,
      ...(google?.pick ? ["google_business_reviews"] : []),
      ...(gads?.pick ? ["google_ads"] : []),
    ]),
  });
  /** One card, in its own lock: the fold's button beside it works for every role. */
  const slot = (id: WriteCardId, folded = false) => (
    <fieldset key={id} className="role-lock cn-slot" disabled={consentWhy !== null} hidden={folded}>
      {cards[id]}
    </fieldset>
  );
  // One list, so a card that moves within it keeps what it says and what was typed.
  const writeList: ReactNode[] = [
    <h2 key="given" className="cn-group-title" id="cn-write-start" tabIndex={-1}>
      {places.given.length > 0
        ? t("write.given")
        : t(exec === null ? "headline.writesUnknown" : "write.none")}
    </h2>,
    ...places.given.map((id) => slot(id)),
  ];
  if (places.next.length > 0) {
    writeList.push(
      <h2 key="next" className="cn-group-title">
        {t("raise.title")}
      </h2>,
      ...places.next.map((id) => slot(id)),
    );
  }
  if (places.rest.length > 0) {
    writeList.push(
      <h2 key="rest" className="cn-group-title">
        <button
          type="button"
          className="cn-rest"
          id="cn-write-rest"
          aria-expanded={restOpen}
          onClick={() => setRestOpen(!restOpen)}
        >
          {t("write.rest", { count: places.rest.length })}
        </button>
      </h2>,
    );
    for (const group of PLATFORM_GROUPS) {
      const ids = places.rest.filter((id) => platformGroup(id) === group);
      if (ids.length === 0) continue;
      if (restOpen) {
        writeList.push(
          <h3 key={group} className="cn-group-title">
            {t(`group.${group}`)}
          </h3>,
        );
      }
      writeList.push(...ids.map((id) => slot(id, !restOpen)));
    }
  }

  return (
    <main className="screen cn-screen">
      <PageHead kicker={<BusinessKicker screen="connections" />} title={title} />

      {notice !== null && (
        <p className="cn-banner" aria-live="polite">
          {notice}
        </p>
      )}
      {progress !== null && progress.from === "top" && <ReadProgress progress={progress} />}
      {connectWhy !== null && (
        <p className="cn-banner" role="note">
          {joinSentences(
            [connectWhy, t(syncWhy === null ? "banner.seeAndRead" : "banner.see")],
            locale,
          )}
        </p>
      )}
      {connectWhy !== null && syncWhy === null && live.some((c) => c.status === "connected") && (
        <div className="cn-acts" aria-label={t("banner.readAgainGroup")}>
          {live
            .filter((c) => c.status === "connected")
            .map((c) => (
              <button
                key={c.id}
                type="button"
                className="ghost"
                disabled={busy !== null}
                onClick={() => void syncNow(c, "top")}
              >
                {busy === c.id
                  ? t("banner.readingOne", { label: c.label })
                  : t("banner.readAgain", { label: c.label })}
              </button>
            ))}
        </div>
      )}

      <Tabs
        id="cn"
        label={t("tabs.label")}
        tabs={[
          { key: "read", label: t("tabs.read"), count: counts.read },
          { key: "files", label: t("tabs.files") },
          { key: "write", label: t("tabs.write"), count: counts.write },
        ]}
        value={tab}
        onChange={setTab}
      />

      {/* Each part stays in the page while another is open: a file half pasted is not lost. */}
      <TabPanel
        id="cn"
        tab="read"
        open={tab === "read"}
        keep
        className={more.length > 0 ? "cn-two" : ""}
      >
        <p className="sr-only" role="status">
          {raisedNames.length > 0 && t("raise.added", { label: labelList(raisedNames, locale) })}
        </p>
        <RaiseCard
          rows={more}
          instagramApart={instagramApart}
          why={consentWhy}
          onRaise={(card) => show({ card, open: true })}
        />
        <fieldset className="role-lock" disabled={connectWhy !== null}>
          <section className="cs cn-panel" aria-labelledby="cn-panel-title">
            <header className="cs-head">
              <h2 className="cs-title" id="cn-panel-title">
                {t("panel.platforms")}
              </h2>
              <button type="button" className="prop-btn" onClick={() => show("all")}>
                {t("panel.connectAnother")}
              </button>
            </header>
            <div className="cn-table-wrap">
              <table className="rt cn-table">
                <thead className="sr-only">
                  <tr>
                    <th scope="col">{t("panel.source")}</th>
                    <th scope="col">{t("panel.lastRead")}</th>
                    <th scope="col">{t("panel.action")}</th>
                  </tr>
                </thead>
                {(["connected", "open"] as const).map((group) => {
                  // Two lists: what is connected, those to be put right first, and what isn't yet.
                  const on = group === "connected";
                  const all = PLATFORM_GROUPS.flatMap((g) => inGroup(rows, g)).filter(
                    (r) => (r.connection !== null) === on,
                  );
                  const broken = (r: PanelRow) =>
                    r.connection !== null &&
                    needsFixing(r.connection.status, r.connection.last_error);
                  const listed = [...all.filter(broken), ...all.filter((r) => !broken(r))];
                  const posting = social.filter((x) => (x.status !== null) === on);
                  if (listed.length + posting.length === 0) return null;
                  return (
                    <tbody key={group} className={on ? "cn-on" : "cn-off"}>
                      <tr className="cn-group">
                        <th colSpan={3} scope="rowgroup">
                          {t(`group.${group}`)}
                        </th>
                      </tr>
                      {posting.map((s) => (
                        <SocialPlatformRow
                          key={s.id}
                          row={s}
                          onOpen={() => show({ card: SOCIAL_CARD[s.via], open: s.status === null })}
                        />
                      ))}
                      {listed.map((r) => {
                        const c = r.connection;
                        const isOpen = open === r.id;
                        const canConnect = c === null && r.provider !== null;
                        const panelId = `cn-row-${r.id}`;
                        return (
                          <Fragment key={r.id}>
                            <tr id={`cn-src-${r.id}`} className={isOpen ? "on" : undefined}>
                              <th scope="row" className="cn-name">
                                {r.label}
                                {r.gives !== "" && <span className="cn-gives">{r.gives}</span>}
                              </th>
                              <td className="cn-last">
                                <Standing
                                  status={c?.status ?? null}
                                  error={c?.last_error ?? null}
                                  at={
                                    c === null ? undefined : lastRead(c.last_sync_at, now, locale)
                                  }
                                />
                              </td>
                              <td className="cn-act">
                                {(c !== null || canConnect) && (
                                  <button
                                    type="button"
                                    className="prop-btn"
                                    aria-expanded={isOpen}
                                    aria-controls={panelId}
                                    onClick={() => {
                                      setOpen(isOpen ? null : r.id);
                                      setConfirming(null);
                                      setRenewing(null);
                                      setRenewed(null);
                                    }}
                                  >
                                    {isOpen
                                      ? t("panel.close")
                                      : c !== null
                                        ? t("panel.settings")
                                        : t("panel.connect")}
                                    <span className="sr-only"> {r.label}</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="cn-open" id={panelId}>
                                <td colSpan={3}>
                                  {c !== null ? (
                                    <SourceSettings
                                      connection={c}
                                      provider={r.provider}
                                      busy={busy === c.id}
                                      confirming={confirming === c.id}
                                      progress={
                                        progress?.id === c.id && progress.from === "row"
                                          ? progress
                                          : null
                                      }
                                      note={rowNote?.id === c.id ? rowNote.text : null}
                                      onSync={() => void syncNow(c, "row")}
                                      onAskDisconnect={() => {
                                        setRenewing(null);
                                        setConfirming(c.id);
                                      }}
                                      onNewKey={() => {
                                        const point =
                                          c.last_error === null ? null : refusedAt(c.last_error);
                                        setRenewing({
                                          step:
                                            point !== null && isConnectId(c.provider)
                                              ? stepAt(c.provider, point)
                                              : null,
                                        });
                                        setConfirming(c.id);
                                      }}
                                      onCancel={() => {
                                        setRenewing(null);
                                        setConfirming(null);
                                      }}
                                      onDisconnect={() => void disconnectOne(c)}
                                    />
                                  ) : r.provider !== null ? (
                                    <ConnectPanel
                                      provider={r.provider}
                                      onStart={() => setRaisedNow([])}
                                      start={renewed?.row === r.id ? renewed.step : null}
                                      onConnected={async (made) => {
                                        setOpen(null);
                                        setRenewed(null);
                                        // The form that was just sent may have been a long way down.
                                        document
                                          .querySelector(".cn-screen")
                                          ?.scrollIntoView({ block: "start" });
                                        await load();
                                        setConnected(r.id);
                                        if (made !== null) void syncNow(made, "top", true);
                                      }}
                                    />
                                  ) : null}
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  );
                })}
              </table>
            </div>
            <footer className="cs-foot cn-foot">
              {past.length > 0 && (
                <ul className="cn-past">
                  {past.map((c) => (
                    <li key={c.id}>
                      <span className="cn-past-at">
                        {storedDay(c.disconnected_at ?? c.created_at, locale)}
                      </span>{" "}
                      {t("panel.past", { label: c.label })}
                    </li>
                  ))}
                </ul>
              )}
              <Fold>
                <p>{t("panel.readOnly")}</p>
                <p>{t("panel.foot")}</p>
              </Fold>
            </footer>
          </section>
        </fieldset>
      </TabPanel>

      <TabPanel id="cn" tab="files" open={tab === "files"} keep>
        <fieldset className="role-lock" disabled={connectWhy !== null}>
          {/* Bookings (specs/bookings.md §5): an export from any booking system, read once. */}
          <div className="cn-pairs">
            <BookingsImportSection />
            <BankStatementSection />
          </div>
        </fieldset>
      </TabPanel>

      <TabPanel id="cn" tab="write" open={tab === "write"} keep>
        {/* Guided page set-up: for an owner with no Page yet. It reads and copies only, so it
            sits outside the lock that keeps a manager from granting write access. */}
        <PageSetupSection onRead={setPage} />
        {consentWhy !== null && (
          <p className="cn-banner" role="note">
            {consentWhy}
          </p>
        )}
        {/* P3-20h: write access, visibly apart from what is read. What is given comes first. */}
        <div className="cn-pairs cn-writes">{writeList}</div>
      </TabPanel>
    </main>
  );
}
