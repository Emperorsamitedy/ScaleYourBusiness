"use client";

// The connections screen — P2-12, extended for stores (Session C) and for
// analytics and ads (Session D); the owner's Connections design
// (2026-10-17), one page since TASKS-TEDI 142: one list, each platform once,
// with everything about it in its own row; the owner's own files under it.
//
// What an owner sees about each data source: what it reads (the scope
// registry's own words), whether it is on, that its key can never write, and
// when it last read. Settings opens the rest — the permissions it was
// granted (verbatim from the database), whether those were verified or
// only tested, how far its history reaches, the last error, matching,
// sync and disconnect. Connect opens the setup steps and the credential
// form, which render the scope registry (SCOPE_GUIDE), so the screen
// cannot promise a permission the code doesn't declare. Write access
// (P3-20h) stands in the platform's row too, and stays its own permission:
// its own key where the platform has one, its own consent and typed word, its
// own record. Connecting for reading never gives it (rule 13). The platforms
// the owner's answers name come first (TASKS-TEDI 140).
//
// L-3d: the screen's fixed words are the "connections" catalogue, and so
// are the registry's guide lines and form labels, word for word in English
// (words.ts); dates and counts are the reader's writing. What the server
// words (its errors, the role refusals) stays English until L-4.

import type { ReactNode } from "react";
import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fold } from "../sheet/Fold";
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
import {
  OwnWay,
  PostingInstead,
  PostingLeftover,
  PostingServiceSection,
  insteadPlace,
} from "./PostingServiceSection";
import type { PostingPlatform, PostingReturn } from "./posting";
import {
  POSTING_NAME,
  SERVICE_ID,
  clearPostingReturn,
  isPostingPlatform,
  postingReasonKey,
  readPostingReturn,
} from "./posting";
import type { PostingCard, PostingServiceView } from "../../lib/execution/posting-service-login";
import type { TikTokPostingView } from "./TikTokPostingSection";
import { TikTokPostingSection } from "./TikTokPostingSection";
import type { GoogleAdsView } from "./GoogleAdsSection";
import { GoogleAdsSection } from "./GoogleAdsSection";
import { BankStatementSection } from "./BankStatementSection";
import { BookingsImportSection } from "./BookingsImportSection";
import { PageSetupSection } from "./PageSetupSection";
import {
  KeyNote,
  StepsView,
  WithSteps,
  stepLink,
  useFixStep,
  useKeyCheck,
  useSteps,
} from "./ConnectSteps";
import { FilePick } from "./FilePick";
import { offersMore } from "./given";
import type { GoogleDataFailed } from "./GoogleData";
import { GoogleData, googleDataCardIn, isGoogleDataCard } from "./GoogleData";
import type { OneButtonResult } from "../../lib/connectors/oauth/platforms";
import { isOneButtonPlatform } from "../../lib/connectors/oauth/platforms";
import { OneButton, oneButtonSaid, useOneButtonReturn } from "./OneButton";
import type { FixStep } from "./fix";
import { canTryAgain, needsFixing, needsNewKey, refusedAt, stepAt } from "./fix";
import { Guide } from "./guide";
import { guideFor } from "./guide-data";
import { KEY_FILE_MAX_BYTES, isGoogleKeyFile } from "./key-file";
import type { ConnectId } from "./openings";
import { isConnectId, nowKey } from "./openings";
import type { Need } from "./PlatformRow";
import { PlatformRow } from "./PlatformRow";
import { OwnPages } from "../pages/OwnPages";
import type { WriteCardId } from "./raise";
import { WRITE_CARDS, canAsk, isWriteCard } from "./raise";
import { Permissions, Refusal, RefusalSteps } from "./Refusal";
import type { Landing, ListRow } from "./rows";
import {
  OWN_CARD,
  PAGE_PARTS,
  accessOf,
  couldGive,
  landing,
  landingLater,
  leadRow,
  listRows,
  offersOwnWay,
  optionalLeft,
  pageParts,
  showsChanges,
  standingCard,
} from "./rows";
import { SETUP_STEPS } from "./setup-steps";
import { cardDrawn, openForm, showCard } from "./show-card";
import { wantedDone } from "../../lib/connectors/wanted";
import { useWanted } from "./useWanted";
import type { HeldConnection } from "../../lib/execution/raises";
import { raises } from "../../lib/execution/raises";
import type { WriteConnection } from "./patch";
import { headline, keyOnlyRefused } from "./patch";
import "../../app/connections.css";
import { useRole } from "../auth/RoleContext";
import type {
  SyncDoneLine,
  SyncFailedLine,
  SyncProgressLine,
} from "../../lib/connectors/sync-stream";
import { GOOGLE_READ_OUTCOMES } from "../../lib/google-business/reasons";
import { notOnSale } from "../../lib/connectors/item-status";
import { NAV_CONNECTOR } from "../../lib/connectors/nav/id";
import { SYNC_STREAM_TYPE, readSyncStream } from "../../lib/connectors/sync-stream";
import type { AppLocale } from "../../lib/i18n/locales";
import { bold, useCn, useSaid } from "./useCn";
import type { CnTr, GuideEntry } from "./words";
import { guideLine, joinSentences, leftThere, moment, percent, sentence, storedDay } from "./words";
import { Retry } from "../sheet/Retry";

import type { Connection, CredentialField, ProviderOption, View } from "./types";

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
 * "Read now", with the read's progress as it arrives (a line per page: see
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

/** When the shop's stock was last read, and why there is no later one. */
function stockLine(
  read: NonNullable<Connection["stock_read"]>,
  t: CnTr,
  locale: AppLocale,
): string {
  const at = when(read.ok_at, t, locale);
  if (read.failed_at === null) return at;
  const why = t(read.too_many ? "settings.stockTooMany" : "settings.stockUnfinished");
  return joinSentences([sentence(at, locale), why], locale);
}

/** Whether pressing reads it: it is connected, or stopped and can start again. */
const readable = (c: Connection): boolean =>
  c.status === "connected" ||
  canTryAgain(c.status, c.last_error === null ? null : refusedAt(c.last_error));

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

function GuideList({
  provider,
  only = provider.guide,
}: {
  provider: ProviderOption;
  /** Some of its lines. */
  only?: readonly GuideEntry[];
}) {
  const { t } = useCn();
  return (
    <ul className="cn-list">
      {provider.guide.map((g, i) => {
        if (!only.includes(g)) return null;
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
  /** Asked for in the source's own row, or by the buttons above the list. */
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

/** Pure: whether Google Business Profile's last read ended otherwise than well. */
const readFailed = (words: string | null): boolean =>
  words !== null && words !== GOOGLE_READ_OUTCOMES.ok;

/**
 * Shopify says who left a cart only to an app that may read customers, and
 * only once Email is asked for there too (TASKS-TEDI 159): how to give it to
 * the owner's own app. Nothing here has to be connected again.
 */
function WhoLeftACart({ withheld, missing }: { withheld: boolean; missing: boolean }) {
  const { t } = useCn();
  const steps = useSteps();
  const { step, show } = useFixStep("shopify", withheld ? "customer_data" : null, steps.show);
  if (!withheld && !missing) return null;
  return (
    <div className="cn-more">
      <p className="cn-more-of">{t("settings.whoLeft.title")}</p>
      {withheld ? (
        <p>{t.rich("settings.whoLeft.withheld", bold)}</p>
      ) : (
        <Guide
          steps={(["version", "accept", "email", "read"] as const).map((s) => ({
            words: t.rich(`settings.whoLeft.${s}`, bold),
          }))}
        />
      )}
      {step !== null && (
        <button type="button" className="prop-btn" onClick={show}>
          {t("fix.show", { step: step.n })}
        </button>
      )}
      {steps.open && <StepsView id="shopify" asked={steps.asked} written={null} />}
    </div>
  );
}

function SourceSettings({
  connection: c,
  provider,
  busy,
  confirming,
  replacing,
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
  /** Asked for to put another key in its place. */
  replacing: boolean;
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
  const [matching, setMatching] = useState(false);
  const point = c.last_error === null ? null : refusedAt(c.last_error);
  const left = provider === null ? [] : optionalLeft(provider, c);
  const there = replacing ? "" : leftThere(t, c);

  return (
    <div className="cn-detail">
      {c.last_error !== null && (
        <div className="cn-wrong">
          <RefusalSteps
            id={isConnectId(c.provider) && provider !== null ? c.provider : null}
            platform={c.label}
            text={c.last_error}
            status={c.status}
            point={point}
            written={provider !== null && <Steps provider={provider} />}
          />
        </div>
      )}
      <dl className="cn-facts">
        <dt>{t("settings.lastSync")}</dt>
        <dd>{when(c.last_sync_at, t, locale)}</dd>
        <dt>{t("settings.history")}</dt>
        <dd>{historyLine(c, t, locale)}</dd>
        {c.stock_read && (
          <>
            <dt>{t("settings.stockRead")}</dt>
            <dd>{stockLine(c.stock_read, t, locale)}</dd>
          </>
        )}
      </dl>
      <Fold summary={t("opening.reads")} className="cn-proof">
        <p>{t("settings.readOnly")}</p>
        <Permissions title={null} scopes={c.granted_scopes} />
        <p>{checkedLine(c, t)}</p>
        {c.provider === "shopify" && (
          <p>
            {joinSentences(
              [
                t("settings.cartsRead"),
                c.one_button === true
                  ? t("settings.whoLeft.oneButton")
                  : c.granted_scopes.includes("read_customers") && c.customer_data_withheld !== true
                    ? t("settings.cartsCustomers")
                    : "",
              ],
              locale,
            )}
          </p>
        )}
      </Fold>
      {c.status === "connected" && c.provider === "shopify" && (
        <WhoLeftACart withheld={c.customer_data_withheld === true} missing={left.length > 0} />
      )}
      {c.status === "connected" &&
        c.provider !== "shopify" &&
        provider !== null &&
        left.length > 0 && (
          <div className="cn-more">
            <p>{t("change.optionalHow")}</p>
            <GuideList provider={provider} only={left} />
          </div>
        )}

      <div className="cn-acts">
        {c.status === "connected" && !confirming && (
          <button type="button" className="ghost" disabled={busy} onClick={onSync}>
            {busy ? t("settings.syncing") : t("settings.syncNow")}
          </button>
        )}
        {canTryAgain(c.status, point) && !confirming && (
          <button
            type="button"
            className={provider !== null && needsNewKey(point) ? "ghost" : "next"}
            disabled={busy}
            onClick={onSync}
          >
            {busy ? t("settings.syncing") : t("settings.tryAgain")}
          </button>
        )}
        {provider !== null && needsNewKey(point) && !confirming && (
          <button type="button" className="next" disabled={busy} onClick={onNewKey}>
            {t(
              provider.one_button === null && !isGoogleDataCard(provider.id)
                ? "fix.newKey"
                : "oneButton.again",
            )}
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
            <span className="cn-confirm">
              {joinSentences([t("settings.disconnectAsk", { label: c.label }), there], locale)}
            </span>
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
      <Fold summary={t("keyFile.orPaste")}>
        <textarea
          className="cn-input cn-textarea"
          aria-label={t("keyFile.orPaste")}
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
      </Fold>
    </>
  );
}

function ConnectPanel({
  provider,
  start,
  onConnected,
  googleFailed,
  onGoogle,
  cameBack,
}: {
  provider: ProviderOption;
  /** The step to open at, when another key is needed. */
  start: FixStep | null;
  onConnected: (made: Connection | null) => Promise<void>;
  /** Google's one sign-in had this one too, and it didn't connect. */
  googleFailed: GoogleDataFailed | null;
  /** That sign-in connected one or both of its two. */
  onGoogle: Parameters<typeof GoogleData>[0]["onConnected"];
  /** How the last one-button sign-in ended, when it just came back. */
  cameBack: OneButtonResult | null;
}) {
  const { t } = useCn();
  const steps = useSteps(start);
  // The fixture has no steps of its own: it is there for tests and local work.
  const id: ConnectId | null = isConnectId(provider.id) ? provider.id : null;
  /** The server's own words when it said no. */
  const [refused, setRefused] = useState<string | null>(null);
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
        if (typeof payload?.error === "string") setRefused(payload.error);
        else setError(t("connect.failed"));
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
          <p className="cn-error" role="alert">
            {error}
          </p>
        )}
        {refused !== null && (
          <Refusal id={id} platform={provider.label} text={refused} onStep={steps.show} />
        )}
        <button className="next" type="submit" disabled={busy || !complete || wrong}>
          {busy ? t("connect.checking") : t("connect.button", { label: provider.label })}
        </button>
      </form>
      <ReadsNote provider={provider} />
    </>
  );

  const byKey =
    id === null ? (
      form
    ) : (
      <WithSteps
        id={id}
        steps={steps}
        written={<Steps provider={provider} />}
        note={<BeforeNotes provider={provider} />}
        gain={provider.one_button === null}
      >
        {form}
      </WithSteps>
    );
  return (
    <div className="cn-detail cn-connect">
      {isGoogleDataCard(provider.id) ? (
        <GoogleData
          at={provider.id}
          keyOpen={start !== null}
          failed={googleFailed}
          onConnected={onGoogle}
        >
          {byKey}
        </GoogleData>
      ) : isOneButtonPlatform(provider.id) ? (
        <OneButton
          platform={provider.id}
          label={provider.label}
          offer={provider.one_button}
          came={cameBack}
          keyOpen={start !== null}
        >
          {keyOnlyRefused(provider.id) ? null : byKey}
        </OneButton>
      ) : (
        byKey
      )}
    </div>
  );
}

/* ── the screen ── */

function bringIntoSight(id: string): void {
  document.getElementById(id)?.scrollIntoView({ block: "start" });
}

/** What a row just opened for: the link that was pressed goes, so the keyboard goes on from there. */
function goOnFrom(selector: string, block: "nearest" | "start" = "nearest"): void {
  requestAnimationFrame(() => {
    const at = document.querySelector<HTMLElement>(selector);
    if (at === null) return;
    if (at.tabIndex < 0) at.tabIndex = -1;
    at.scrollIntoView({ block });
    at.focus({ preventScroll: true });
  });
}

/** A link to this page followed while it is open: what was in the address when it opened isn't one. */
function LaterAddress({ onArrive }: { onArrive: (search: string) => void }) {
  const search = useSearchParams().toString();
  const last = useRef(search);
  useEffect(() => {
    if (last.current === search) return;
    last.current = search;
    onArrive(search);
  }, [search, onArrive]);
  return null;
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
  /** Permissions asked for by name, or that just changed: in sight, whatever is connected. */
  const [shown, setShown] = useState<ReadonlySet<WriteCardId>>(new Set());
  /** The own sign-ins shown beside the posting service's: asked for, or just come back from. */
  const [ownWay, setOwnWay] = useState<ReadonlySet<WriteCardId>>(new Set());
  /** How the posting service's sign-in came back, when it just did. */
  const [posted, setPosted] = useState<PostingReturn | null>(null);
  /** Where the person is taken, once it is drawn. */
  const [goTo, setGoTo] = useState<Landing | null>(null);
  // The address is read after the first paint, so the server's and the
  // browser's first render agree (as useAddressParam does), and before any
  // section is drawn: they wait for the screen's data, and a section clears
  // its own sign-in result from the address.
  useEffect(() => {
    const land = landing(window.location.search);
    setPosted(readPostingReturn(window.location.search));
    // Back from Google's sign-in: its card opens, and says how it went.
    setOpen(googleDataCardIn(window.location.search) ?? land?.row ?? null);
    if (land === null) return;
    if (land.card !== null) setShown(new Set([land.card]));
    if (land.card !== null && !land.form) setOwnWay(new Set([land.card]));
    setGoTo(land);
  }, []);
  // TASKS-TEDI 140: the platforms the owner's answers name.
  const { wanted, whatsapp, load: loadWanted, say: sayNeeded } = useWanted();
  // P4-15: campaign email, its own consent.
  const [email, setEmail] = useState<EmailView | null>(null);
  // I-45a: Google Business Profile, its own consent, used only to read reviews.
  const [google, setGoogle] = useState<GoogleView | null>(null);
  // 2026-11-08: TikTok posting, its own consent.
  const [tiktok, setTiktok] = useState<TikTokPostingView | null>(null);
  // 2026-12-15: Instagram posting through Instagram's own sign-in, its own consent.
  const [instagram, setInstagram] = useState<InstagramLoginView | null>(null);
  // TASKS-TEDI 144: the three platforms through the posting service; null where this server hasn't got it.
  const [posting, setPosting] = useState<PostingServiceView | null>(null);
  const [postingDone, setPostingDone] = useState(false);
  // Whether Meta's connection has an Instagram account with its Page (the set-up guide's own read).
  const [page, setPage] = useState<{ page: boolean; instagram: boolean } | null>(null);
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
  /** The one of Google's two that didn't connect in the last sign-in. */
  const [googleFailed, setGoogleFailed] = useState<GoogleDataFailed | null>(null);

  const service = (id: string) => posting?.cards.find((p) => p.platform === id) ?? null;
  // The set-up guide's read counts the service's Instagram too; this is the Page's own.
  const pageHasInstagram = page?.instagram === true && service("instagram")?.route !== "service";
  const ready = state === "ready" && execDone && postingDone && wanted !== null;
  useEffect(() => {
    if (ready && posted !== null) clearPostingReturn();
  }, [ready, posted]);
  useEffect(() => {
    // Once it is on the page: each permission's own data comes in its own time.
    if (goTo === null || !ready) return;
    const holds = (id: WriteCardId) =>
      exec?.connections.some((c) => c.provider === id && c.status !== "disconnected") === true;
    // A form asked for is the one that stands in the row now, whichever way in the address names.
    const card =
      goTo.card === null || !goTo.form
        ? goTo.card
        : standingCard(goTo.card, {
            posting: posting?.cards ?? [],
            ownHeld: {
              instagram: holds("instagram_publish") || (holds("meta_publish") && pageHasInstagram),
              facebook: holds("meta_publish"),
              tiktok: holds("tiktok_publish"),
            },
          });
    // Back from a sign-in that was to take the place of the business's own: it is said under that one.
    const back = goTo.card === null ? null : WRITE_CARDS[goTo.card].row;
    if (
      isPostingPlatform(back) &&
      goTo.card === SERVICE_ID[back] &&
      offersMore(posting?.cards.find((p) => p.platform === back) ?? null)
    ) {
      setGoTo(null);
      goOnFrom(`#${insteadPlace(back)}`, "start");
      return;
    }
    if (card !== null && !cardDrawn(card)) return;
    setGoTo(null);
    if (card !== null) {
      if (goTo.bring === "card" || card !== goTo.card) showCard({ card, open: goTo.form });
      else if (goTo.form) openForm(card);
    }
    if (goTo.bring === "row" && goTo.row !== null) bringIntoSight(`cn-src-${goTo.row}`);
    if (goTo.bring === "files") bringIntoSight("cn-files");
  }, [
    goTo,
    ready,
    open,
    exec,
    posting,
    pageHasInstagram,
    instagram,
    tiktok,
    google,
    gads,
    ttads,
    email,
  ]);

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

  const loadPosting = useCallback(async () => {
    try {
      const res = await fetch("/api/connections/posting-service");
      setPosting(res.ok ? ((await res.json()) as PostingServiceView) : null);
    } catch {
      setPosting(null);
    } finally {
      setPostingDone(true);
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
    void loadWanted();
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
  }, [loadWanted]);

  useEffect(() => {
    void load();
    void loadExec();
    void loadEmail();
    void loadGoogle();
    void loadTiktok();
    void loadInstagram();
    void loadPosting();
    void loadGads();
    void loadTtads();
  }, [
    load,
    loadExec,
    loadEmail,
    loadGoogle,
    loadTiktok,
    loadInstagram,
    loadPosting,
    loadGads,
    loadTtads,
  ]);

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
    setShown((k) => new Set(k).add(card));
    setOwnWay((k) => new Set(k).add(card));
    await Promise.all([loadExec(), loadWanted(), ...reload.map((f) => f())]);
    setGoTo({ row: null, card, form: false, bring: "card" });
  };

  // What an account already connected could still be given, and what paused (lib/execution/raises).
  const live = (view?.connections ?? []).filter((c) => c.status !== "disconnected");
  /** The posting service's sign-in, where one can be made now. */
  const serviceSignIn = (p: PostingPlatform) => {
    const state = service(p)?.state;
    return state === undefined || state === "not_working" ? null : { configured: true };
  };
  const held: HeldConnection[] = exec?.connections.filter((c) => c.status !== "disconnected") ?? [];
  const more = raises({
    reads: live,
    writes: exec === null ? null : held,
    offered: (id) =>
      canAsk(id, {
        signIns: {
          instagram_publish: instagram,
          instagram_service: serviceSignIn("instagram"),
          facebook_service: serviceSignIn("facebook"),
          tiktok_service: serviceSignIn("tiktok"),
          tiktok_publish: tiktok,
          tiktok_ads: ttads,
          google_business_reviews: google,
          google_ads: gads,
        },
        listed: exec?.providers.map((p) => p.id) ?? [],
      }),
  });
  /**
   * Read one source again now. Its progress and how it ended are said where it
   * was asked for: in the source's own row, or by the buttons above the list.
   * The first read starts by itself once a source is connected, and ends with
   * what ScaleX can do now.
   */
  const syncNow = async (
    c: Pick<Connection, "id" | "label" | "provider">,
    from: ReadState["from"],
    first = false,
  ) => {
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

  // Back from a one-button sign-in: the first read starts, or its card opens and says why not.
  const cameBack = useOneButtonReturn(ready, (back) => {
    const made = live.find((c) => c.provider === back.platform);
    if (made === undefined) setOpen(back.platform);
    // Connected, and the platform still wants a yes before it can be read: its row says which.
    else if (back.kind === "connected" && needsFixing(made.status, made.last_error)) {
      setOpen(back.platform);
    } else if (back.kind === "connected") void syncNow(made, "top", true);
    else setNotice(oneButtonSaid(t, back, made.label));
  });

  const disconnectOne = async (c: Connection) => {
    setBusy(c.id);
    try {
      const { ok, payload } = await send("/api/connections", "DELETE", { id: c.id });
      setNotice(
        ok
          ? c.provider === NAV_CONNECTOR
            ? t("settings.disconnectedNav")
            : joinSentences(
                [
                  t("settings.disconnected", { label: c.label }),
                  renewing === null ? leftThere(t, c) : "",
                ],
                locale,
              )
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

  if (state === "loading" || (state === "ready" && !ready)) {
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

  // The write side by the platform's own name. Meta's one permission holds the Page and its Instagram.
  const writes: WriteConnection[] | null =
    exec === null
      ? null
      : exec.connections.flatMap((c) => {
          const known = isWriteCard(c.provider)
            ? (WRITE_CARDS[c.provider].name ?? t(`write.label.${c.provider}`))
            : c.label;
          const names =
            c.provider === "meta_publish" && pageHasInstagram ? [known, "Instagram"] : [known];
          return names.map((label) => ({ ...c, label }));
        });

  const execCard = (id: "meta_ads" | "meta_publish" | "shopify_write"): ReactNode =>
    exec !== null && exec.providers.some((p) => p.id === id) ? (
      <ExecutionSection
        view={exec}
        provider={id}
        onChanged={() => (id === "meta_publish" ? changed(id, loadPage, loadPosting) : changed(id))}
      />
    ) : null;
  // TASKS-TEDI 144: the ordinary sign-in, through the posting service.
  const serviceCard = (platform: PostingPlatform): ReactNode => {
    const card = service(platform);
    return card === null || posting === null ? null : (
      <PostingServiceSection
        card={card}
        came={posted?.platform === platform ? posted : null}
        onChanged={() => changed(SERVICE_ID[platform], loadPosting, loadPage)}
      />
    );
  };
  const cards: Readonly<Record<WriteCardId, ReactNode>> = {
    meta_ads: execCard("meta_ads"),
    meta_publish: execCard("meta_publish"),
    // 2026-12-15: Instagram through Instagram's own sign-in — no Page needed, no delete.
    instagram_publish: instagram !== null && (
      <InstagramLoginSection
        view={instagram}
        onChanged={() => changed("instagram_publish", loadInstagram, loadPosting)}
      />
    ),
    instagram_service: serviceCard("instagram"),
    facebook_service: serviceCard("facebook"),
    tiktok_service: serviceCard("tiktok"),
    // 2026-11-08: TikTok posting — the videos you approve, private until TikTok's audit.
    tiktok_publish: tiktok !== null && (
      <TikTokPostingSection
        view={tiktok}
        onChanged={() => changed("tiktok_publish", loadTiktok, loadPosting)}
      />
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
  // The write side's own list, and each card's own word where that couldn't be read.
  const writeStatus = new Map<string, Connection["status"]>();
  for (const [id, own] of [
    ["instagram_publish", instagram?.connection],
    ["tiktok_publish", tiktok?.connection],
    ["tiktok_ads", ttads?.connection],
    ["google_business_reviews", google?.connection],
    ["google_ads", gads?.connection],
    ["email_campaign", email?.connection],
  ] as const) {
    if (own && own.status !== "disconnected") writeStatus.set(id, own.status);
  }
  for (const c of held) writeStatus.set(c.provider, c.status);
  const named = wanted ?? [];
  const rows = listRows(
    {
      providers: view.providers,
      live,
      writes: [...writeStatus].map(([provider, status]) => ({ provider, status })),
      drawn: new Set((Object.keys(cards) as WriteCardId[]).filter((id) => Boolean(cards[id]))),
      metaHasInstagram: pageHasInstagram,
      posting: posting?.cards ?? [],
      instagram,
      tiktok,
      metaRead:
        exec?.connections.find(
          (c) => c.provider === "meta_publish" && c.status !== "disconnected",
        ) ?? null,
      google:
        google === null
          ? null
          : {
              ...google,
              last_read: google.last_read?.worked_at ?? null,
              read_failed: readFailed(google.last_read?.words ?? null),
            },
      gads:
        gads === null
          ? null
          : {
              ...gads,
              last_read: gads.last_read?.at ?? null,
              read_failed: gads.last_read !== null && gads.last_read.error !== null,
            },
      ttads,
      email,
      shown,
      wanted: named,
      whatsapp,
    },
    t,
    locale,
    now,
  );
  // How that sign-in ended, where it has no card to be said in.
  const unplaced =
    posted !== null &&
    posted.kind === "error" &&
    !rows.some((r) => posted.platform !== null && r.card === SERVICE_ID[posted.platform]) &&
    (posted.platform === null || !offersMore(service(posted.platform)))
      ? t(`posting.${postingReasonKey(posted.reason, posted.platform)}`, {
          platform: posted.platform === null ? "" : POSTING_NAME[posted.platform],
        })
      : null;
  const title = headline(rows, writes, t, locale);
  const parts = pageParts(rows, view.first ?? [], named);
  const lead = leadRow(parts);
  const done = wantedDone(named);
  const needOf = (id: string): Need => {
    const said = named.find((w) => w.id === id);
    return said === undefined ? null : said.state === "not_needed" ? "not_needed" : "own";
  };
  const need = async (row: ListRow, needed: boolean) => {
    const kept = await sayNeeded(row.id, needed);
    if (kept) {
      // The row has moved to another heading, and the keyboard's place went with it.
      const heading = document.getElementById("cn-panel-title");
      if (heading !== null) heading.tabIndex = -1;
      heading?.focus({ preventScroll: true });
    }
    setNotice(!kept ? t("need.failed") : needed ? null : t("need.off", { label: row.label }));
  };
  const openRow = (id: string | null) => {
    setOpen(id);
    setConfirming(null);
    setRenewing(null);
    setRenewed(null);
  };
  /** A row's own button: what is under it opens, with the form where that is what was asked for. */
  const press = (row: ListRow) => {
    if (open === row.id) {
      openRow(null);
      return;
    }
    openRow(row.id);
    const { card } = row;
    if (card === null) return;
    const readBroken =
      row.source?.connection != null &&
      needsFixing(row.source.connection.status, row.source.connection.last_error);
    if (row.source === null) {
      if (!row.held || row.broken) setGoTo({ row: null, card, form: true, bring: null });
    } else if (row.broken && !readBroken) {
      setGoTo({ row: null, card, form: true, bring: "card" });
    }
  };

  const arrive = (search: string) => {
    const land = landingLater(search);
    if (land === null) return;
    const { row, card } = land;
    if (row !== null) openRow(row);
    if (card !== null) setShown((k) => new Set(k).add(card));
    if (card !== null && !land.form) setOwnWay((k) => new Set(k).add(card));
    setGoTo(land);
  };

  /**
   * Instagram's, Facebook's and TikTok's rows hold two ways in: the posting
   * service's sign-in, and the business's own. The one in use, or the easier one while
   * there is none, stands first.
   */
  const waysIn = (platform: PostingPlatform, standing: WriteCardId): ReactNode => {
    const own = OWN_CARD[platform];
    const aside = standing === SERVICE_ID[platform];
    // ScaleX's own app is open to everyone once the platform has said so, for Meta's two at once.
    const publicMeta = exec?.access.level === "advanced";
    const open = {
      instagram: publicMeta && instagram?.configured === true,
      facebook: publicMeta,
      tiktok: tiktok?.configured === true && tiktok.audited,
    };
    const offered = offersOwnWay({
      aside,
      // For ads: Meta may refuse one run as a Page signed in only through the service, and ScaleX then sends the owner here.
      held: writeStatus.has(own) || (platform === "facebook" && writeStatus.has("meta_ads")),
      used: ownWay.has(own),
      // Nobody can sign in through the service now, so the other way in stands open.
      open: open[platform] || service(platform)?.state === "not_working",
    });
    return (
      <>
        {aside && cards[standing]}
        {cards[own] && offered ? (
          <OwnWay
            platform={platform}
            aside={aside}
            open={ownWay.has(own)}
            onToggle={() =>
              setOwnWay((k) => {
                const next = new Set(k);
                if (!next.delete(own)) next.add(own);
                return next;
              })
            }
          >
            {cards[own]}
          </OwnWay>
        ) : null}
      </>
    );
  };

  /** What opens under a row: the key that reads it, and its permission to change things. */
  const under = (r: ListRow, isOpen: boolean): ReactNode => {
    const c = r.source?.connection ?? null;
    const provider = r.source?.provider ?? null;
    return (
      <>
        {isOpen && r.source !== null && (
          <fieldset className="role-lock" disabled={connectWhy !== null}>
            {c !== null ? (
              <SourceSettings
                connection={c}
                provider={provider}
                busy={busy === c.id}
                confirming={confirming === c.id}
                replacing={renewing !== null}
                progress={progress?.id === c.id && progress.from === "row" ? progress : null}
                note={rowNote?.id === c.id ? rowNote.text : null}
                onSync={() => void syncNow(c, "row")}
                onAskDisconnect={() => {
                  setRenewing(null);
                  setConfirming(c.id);
                }}
                onNewKey={() => {
                  const point = c.last_error === null ? null : refusedAt(c.last_error);
                  setRenewing({
                    step:
                      point !== null && isConnectId(c.provider) ? stepAt(c.provider, point) : null,
                  });
                  setConfirming(c.id);
                }}
                onCancel={() => {
                  setRenewing(null);
                  setConfirming(null);
                }}
                onDisconnect={() => void disconnectOne(c)}
              />
            ) : provider !== null ? (
              <ConnectPanel
                provider={provider}
                start={renewed?.row === r.id ? renewed.step : null}
                onConnected={async (made) => {
                  setOpen(null);
                  setRenewed(null);
                  // The form that was just sent may have been a long way down.
                  document.querySelector(".cn-screen")?.scrollIntoView({ block: "start" });
                  await load();
                  if (made !== null) void syncNow(made, "top", true);
                }}
                cameBack={cameBack}
                googleFailed={googleFailed?.provider === r.id ? googleFailed : null}
                onGoogle={async (made, failed) => {
                  // The one that didn't connect stays open, with why.
                  setGoogleFailed(failed);
                  setOpen(failed?.provider ?? null);
                  setRenewed(null);
                  document.querySelector(".cn-screen")?.scrollIntoView({ block: "start" });
                  await load();
                  // One after the other: each says how its first read went.
                  void (async () => {
                    for (const c of made) await syncNow(c, "top", true);
                  })();
                }}
              />
            ) : null}
          </fieldset>
        )}
        {r.through !== null && (
          <div className="cn-part">
            <p className="cn-change-line">{t("change.through")}</p>
            <button
              type="button"
              className="prop-btn"
              onClick={() => {
                openRow(r.through);
                setGoTo({ row: null, card: "meta_publish", form: true, bring: "card" });
              }}
            >
              {t("change.openFacebook")}
            </button>
          </div>
        )}
        {r.card !== null && (
          // Drawn while its row is closed too: what was typed, and what it says, stays.
          <div
            className={r.source === null ? "cn-part cn-only" : "cn-part"}
            hidden={!showsChanges(r, new Set(writeStatus.keys()), shown)}
          >
            {consentWhy !== null && (
              <p className="cn-note" role="note">
                {consentWhy}
              </p>
            )}
            <fieldset className="role-lock" disabled={consentWhy !== null}>
              {isPostingPlatform(r.id) ? waysIn(r.id, r.card) : cards[r.card]}
            </fieldset>
          </div>
        )}
        {offersMore(service(r.id)) && (
          <fieldset className="role-lock" disabled={consentWhy !== null}>
            <PostingInstead
              card={service(r.id) as PostingCard}
              came={posted !== null && posted.platform === r.id ? posted : null}
              onFirst={(platform) => {
                openRow(platform);
                goOnFrom(`#${insteadPlace(platform)}`, "start");
              }}
            />
          </fieldset>
        )}
        {service(r.id)?.route === "own" && (
          // The service still holds a sign-in the business no longer posts through.
          <fieldset className="role-lock" disabled={consentWhy !== null}>
            <PostingLeftover
              card={service(r.id) as PostingCard}
              onChanged={async () => {
                await Promise.all([loadExec(), loadWanted(), loadPosting(), loadPage()]);
              }}
            />
          </fieldset>
        )}
        {/* Guided page set-up: for an owner with no Page yet. It reads and copies only, so it
            sits outside the lock that keeps a manager from granting write access. */}
        {r.id === "facebook" && (
          <div className="cn-part">
            <PageSetupSection onRead={setPage} />
          </div>
        )}
      </>
    );
  };

  // Square's own bookings are read by connecting it, where that can be done now.
  const squareOffered =
    live.some((c) => c.provider === "square") ||
    view.providers.some((p) => p.id === "square" && p.one_button !== null);

  // One list with its headings between the rows, so a row that moves to another
  // heading keeps what it says and what was typed in it.
  const list: ReactNode[] = [];
  for (const part of PAGE_PARTS) {
    if (parts[part].length === 0) continue;
    list.push(
      <tr key={`part:${part}`} className={part === "yours" ? "cn-group own" : "cn-group"}>
        <th colSpan={3}>
          {t(part === "connected" ? "group.connected" : `panel.${part}`)}
          {part === "yours" && done.total > 0 && (
            <span className="cn-group-count">
              {done.done
                ? t("panel.yoursDone")
                : t("panel.yoursCount", { connected: done.connected, total: done.total })}
            </span>
          )}
        </th>
      </tr>,
    );
    for (const r of parts[part]) {
      const isOpen = open === r.id;
      const give = couldGive(r, more);
      list.push(
        <Fragment key={r.id}>
          <PlatformRow
            row={r}
            // Only what stopped has the filled button, and not while another row is open.
            lead={r === lead && connectWhy === null && (open === null || isOpen)}
            open={isOpen}
            need={needOf(r.id)}
            give={give}
            access={accessOf(r, {
              may: role.access !== null && connectWhy === null && consentWhy === null,
              writes: exec === null ? null : held,
              more,
            })}
            onPress={() => press(r)}
            onGive={() => {
              openRow(r.id);
              // The rest of a sign-in through the posting service has a form of its own.
              if (isPostingPlatform(r.id) && offersMore(service(r.id))) {
                goOnFrom(`#${insteadPlace(r.id)}`, "start");
              } else if ((give !== null || r.given === "part") && r.card !== null) {
                setGoTo({ row: null, card: r.card, form: true, bring: "card" });
              } else {
                goOnFrom(`#cn-row-${r.id} .cn-more`);
              }
            }}
            onNeed={connectWhy === null ? (needed) => void need(r, needed) : null}
          />
          {(isOpen || r.card !== null || r.id === "facebook") && (
            <tr className="cn-open" id={`cn-row-${r.id}`} hidden={!isOpen}>
              <td colSpan={3}>{under(r, isOpen)}</td>
            </tr>
          )}
        </Fragment>,
      );
    }
  }

  return (
    <main className="screen cn-screen">
      <Suspense fallback={null}>
        <LaterAddress onArrive={arrive} />
      </Suspense>
      <PageHead kicker={<BusinessKicker screen="connections" />} title={title} />

      {notice !== null && (
        <p className="cn-banner" aria-live="polite">
          {notice}
        </p>
      )}
      {unplaced !== null && (
        <p className="cn-banner" role="alert">
          {unplaced}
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
      {connectWhy !== null && syncWhy === null && live.some(readable) && (
        <div className="cn-acts" aria-label={t("banner.readAgainGroup")}>
          {live.filter(readable).map((c) => (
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

      <section className="cs cn-panel" aria-labelledby="cn-panel-title">
        <header className="cs-head">
          <h2 className="cs-title" id="cn-panel-title">
            {t("panel.platforms")}
          </h2>
        </header>
        <fieldset className="role-lock" disabled={connectWhy !== null}>
          <OwnPages place="connections" />
        </fieldset>
        <div className="cn-table-wrap">
          <table className="rt cn-table">
            <thead className="sr-only">
              <tr>
                <th scope="col">{t("panel.source")}</th>
                <th scope="col">{t("panel.lastRead")}</th>
                <th scope="col">{t("panel.action")}</th>
              </tr>
            </thead>
            <tbody>{list}</tbody>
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

      {/* Bookings (specs/bookings.md §5) and bank statements: a file from the owner, read once. */}
      <section className="cn-files" id="cn-files" aria-labelledby="cn-files-title">
        <h2 className="cn-group-title" id="cn-files-title">
          {t("panel.files")}
        </h2>
        <fieldset className="role-lock" disabled={connectWhy !== null}>
          <div className="cn-pairs">
            <BookingsImportSection
              onSquare={
                squareOffered
                  ? () => {
                      openRow("square");
                      setGoTo({ row: "square", card: null, form: false, bring: "row" });
                      goOnFrom("#cn-src-square .cn-act button");
                    }
                  : null
              }
            />
            <BankStatementSection />
          </div>
        </fieldset>
      </section>
    </main>
  );
}
