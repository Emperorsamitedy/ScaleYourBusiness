"use client";

// "People to write to today" (TASKS-TEDI 125), at the top of /customers: who,
// why in a few words, and the message ready to go. One reason is open at a
// time, with its email exactly as each of them gets it, so the yes is to
// those words and those people. Nothing is sent before it.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import type { TodayReason, Why } from "../../lib/crm/rhythm";
import type { StyleFollowed } from "../../lib/style/rules";
import { followedWords } from "../style/followed";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import type { Tr } from "../../lib/i18n/tr";
import { maskEmail } from "./customers-view";
import "../../app/today.css";

export interface TodayMessage {
  id: string;
  subject: string;
  /** The words themselves; `whole` is the email with its greeting, note and footer. */
  body: string;
  whole: string;
  /** Sent back with the yes: the email goes only if it is still this one. */
  shown?: string;
  by_owner: boolean;
  /** What the words did with the owner's style (components/style/followed). */
  style?: StyleFollowed | null;
}
export interface TodayView {
  people: { contact_id: string; name: string | null; email: string | null; why: Why }[];
  later: number;
  not_agreed: number;
  rhythm: { gap: number | null; second: number | null };
  results: { written: number; came_back: number; second: { came: number; of: number } | null };
  /** What the results look back over. */
  days: number;
  groups: { reason: TodayReason; message: TodayMessage | null }[];
  held?: string | null;
  /** This kind of work is at "Suggests": a yes is recorded, nothing goes out. */
  suggests?: boolean;
  gaps?: string[];
  ask?: { question_id: string; label: string }[];
}

const SLOT = "{{unsubscribe_url}}";
const MAX = { subject: 120, body: 2000 };
const CODES = [
  "nobody",
  "changed",
  "gaps",
  "empty",
  "too_long",
  "slot",
  "not_written",
  "written_enough",
  "signed_out",
];

/** Why this person, in a few words. */
export function whyWords(why: Why, tr: Tr): string {
  switch (why.reason) {
    case "righted":
      return tr("why.righted", { days: why.days });
    case "second":
      return tr("why.second", { days: why.days });
    case "late":
      return tr(why.own ? "why.lateOwn" : "why.lateMost", { days: why.days, usual: why.usual });
    case "thanks":
      return why.visits === null ? tr("why.best") : tr("why.thanks", { visits: why.visits });
  }
}

export function TodayCard({
  view,
  reload,
  onImport,
  start,
}: {
  view: TodayView;
  reload: () => Promise<void>;
  onImport: () => void;
  start?: { reason?: TodayReason; editing?: boolean; notice?: string };
}) {
  const { tr, locale } = useTr("customers.today");
  const customers = useTr("customers").tr;
  const styleTr = useTr("style").tr;
  const id = useId();
  const [picked, setPicked] = useState<TodayReason | null>(start?.reason ?? null);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"send" | "write" | "other" | null>(null);
  const [notice, setNotice] = useState<string | null>(start?.notice ?? null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ subject: string; body: string } | null>(() => {
    const m = start?.editing ? view.groups[0]?.message : null;
    return m ? { subject: m.subject, body: m.body } : null;
  });
  const mail = useRef<HTMLDivElement>(null);

  const group = view.groups.find((g) => g.reason === picked) ?? view.groups[0] ?? null;
  const of = (reason: TodayReason) => view.people.filter((p) => p.why.reason === reason);
  const chosen = group ? of(group.reason).filter((p) => !off.has(p.contact_id)) : [];
  const message = group?.message ?? null;
  const styled = message?.by_owner ? null : followedWords(message?.style, styleTr);
  const gaps = view.gaps ?? [];
  const waits = view.held ?? (gaps.length > 0 ? tr("needs", { gaps: gaps.join("; ") }) : null);

  const post = async (
    kind: "send" | "write" | "other",
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> => {
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/crm/today", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const code = String(j.error ?? "");
        // A gate's or the owner's own limit's words; else the screen's; a role's refusal is a sentence already.
        setError(
          typeof j.words === "string"
            ? code === "limit"
              ? tr("error.limit", { limit: j.words })
              : j.words
            : typeof j.needs === "string"
              ? code
              : tr(`error.${CODES.includes(code) ? code : "failed"}`),
        );
        if (code === "nobody" || code === "changed") await reload();
        return null;
      }
      await reload();
      return j;
    } catch {
      setError(tr("error.failed"));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const open = (reason: TodayReason) => {
    setPicked(reason);
    setEdit(null);
    setError(null);
    if (window.matchMedia("(max-width: 899px)").matches) {
      requestAnimationFrame(() => mail.current?.scrollIntoView({ block: "start" }));
    }
  };

  const send = async () => {
    if (!group || !message) return;
    const j = await post("send", {
      action: "send",
      picks: chosen.map((p) => ({
        contact_id: p.contact_id,
        reason: group.reason,
        message_id: message.id,
        shown: message.shown,
      })),
    });
    if (!j) return;
    setPicked(null);
    setNotice(
      j.suggested === true
        ? tr("recorded")
        : typeof j.held === "string"
          ? j.held
          : tr("sent", { count: Number(j.sent ?? 0) }),
    );
  };

  const back = [
    view.results.written > 0 &&
      tr("results", {
        days: num(view.days, 0, locale),
        written: view.results.written,
        back: view.results.came_back,
      }),
    view.results.second &&
      tr("second", {
        came: view.results.second.came,
        of: num(view.results.second.of, 0, locale),
      }),
  ].filter((x): x is string => typeof x === "string");
  const rest = [
    view.later > 0 && tr("later", { count: view.later }),
    view.not_agreed > 0 && tr("notAgreed", { count: view.not_agreed }),
  ].filter((x): x is string => typeof x === "string");
  const knows = view.rhythm.gap !== null || view.rhythm.second !== null;

  return (
    <section className="cs td" aria-labelledby={`${id}-t`}>
      <header className="cs-head">
        <h2 className="cs-title" id={`${id}-t`}>
          {tr("title")}
        </h2>
      </header>
      <div className="cs-body">
        <p className="td-note" role="status">
          {notice}
        </p>
        {!group ? (
          <div className="td-none">
            <p>{knows ? tr("nobody") : tr("noDates")}</p>
            {!knows && (
              <button type="button" className="prop-btn" onClick={onImport}>
                {tr("addDates")}
              </button>
            )}
          </div>
        ) : (
          <div className="td-grid">
            <div className="td-list">
              {view.groups.map((g) => (
                <div key={g.reason} className={`td-group${g.reason === group.reason ? " on" : ""}`}>
                  <h3>
                    <button
                      type="button"
                      aria-expanded={g.reason === group.reason}
                      aria-controls={`${id}-m`}
                      onClick={() => open(g.reason)}
                    >
                      <span className="td-g">{tr(`group.${g.reason}`)}</span>
                      <span className="td-n">{num(of(g.reason).length, 0, locale)}</span>
                      {view.groups.length > 1 && (
                        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                          <path d="M4.5 2.5 8 6l-3.5 3.5" />
                        </svg>
                      )}
                    </button>
                  </h3>
                  <ul>
                    {of(g.reason).map((p) => {
                      const name = p.name ?? maskEmail(p.email, customers);
                      return (
                        <li key={p.contact_id}>
                          <label>
                            <input
                              type="checkbox"
                              checked={!off.has(p.contact_id)}
                              onChange={(e) => {
                                const next = new Set(off);
                                if (e.target.checked) next.delete(p.contact_id);
                                else next.add(p.contact_id);
                                setOff(next);
                              }}
                            />
                            <span className="td-who">{name}</span>
                            <span className="td-why">{whyWords(p.why, tr)}</span>
                          </label>
                          <button
                            type="button"
                            className="td-later"
                            disabled={busy !== null}
                            aria-label={tr("notNowName", { name })}
                            onClick={() =>
                              void post("other", { action: "not_now", contact_id: p.contact_id })
                            }
                          >
                            {tr("notNow")}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
              {rest.length > 0 && <p className="td-rest">{rest.join(" ")}</p>}
            </div>

            <div className="td-mail" id={`${id}-m`} ref={mail}>
              {message === null ? (
                <div className="td-none">
                  <p>{busy === "write" ? tr("writing") : tr("noMessage")}</p>
                  <button
                    type="button"
                    className="prop-btn"
                    disabled={busy !== null}
                    onClick={() => void post("write", { action: "write", reason: group.reason })}
                  >
                    {tr("write")}
                  </button>
                </div>
              ) : edit ? (
                <form
                  className="td-edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void post("other", { action: "change", reason: group.reason, ...edit }).then(
                      (j) => j && setEdit(null),
                    );
                  }}
                >
                  <label htmlFor={`${id}-s`}>{tr("subject")}</label>
                  <input
                    id={`${id}-s`}
                    maxLength={MAX.subject}
                    value={edit.subject}
                    onChange={(e) => setEdit({ ...edit, subject: e.target.value })}
                  />
                  <label htmlFor={`${id}-b`}>{tr("message")}</label>
                  <textarea
                    id={`${id}-b`}
                    rows={9}
                    maxLength={MAX.body}
                    value={edit.body}
                    onChange={(e) => setEdit({ ...edit, body: e.target.value })}
                  />
                  <div className="td-do">
                    <button
                      className="next"
                      disabled={
                        busy !== null || edit.subject.trim() === "" || edit.body.trim() === ""
                      }
                    >
                      {tr("save")}
                    </button>
                    <button type="button" className="prop-btn quiet" onClick={() => setEdit(null)}>
                      {tr("cancel")}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="td-subject">
                    <span className="sr-only">{tr("subject")}: </span>
                    {message.subject}
                  </p>
                  <div className="td-body">{message.whole.replaceAll(SLOT, tr("unsubscribe"))}</div>
                  {styled && <p className="td-styled">{styled}</p>}
                  {waits && (
                    <p className="td-waits">
                      {waits}{" "}
                      {!view.held &&
                        (view.ask ?? []).map((q) => (
                          <Link
                            key={q.question_id}
                            href={`/intake?ask=${encodeURIComponent(q.question_id)}`}
                          >
                            {q.label}
                          </Link>
                        ))}
                    </p>
                  )}
                  {!waits && view.suggests && (
                    <p className="td-waits">
                      {tr("suggests")} <Link href="/ladder">{tr("ladder")}</Link>
                    </p>
                  )}
                  <div className="td-do">
                    <button
                      type="button"
                      className="next"
                      disabled={busy !== null || waits !== null || chosen.length === 0}
                      onClick={() => void send()}
                    >
                      {busy === "send"
                        ? tr("sending")
                        : chosen.length === 0
                          ? tr("chooseSomebody")
                          : tr("send", { count: chosen.length })}
                    </button>
                    <button
                      type="button"
                      className="prop-btn quiet"
                      disabled={busy !== null}
                      onClick={() => setEdit({ subject: message.subject, body: message.body })}
                    >
                      {tr("change")}
                    </button>
                    <button
                      type="button"
                      className="prop-btn quiet"
                      disabled={busy !== null}
                      onClick={() =>
                        void post("write", { action: "write", reason: group.reason, again: true })
                      }
                    >
                      {busy === "write" ? tr("writing") : tr("again")}
                    </button>
                  </div>
                </>
              )}
              {error && (
                <p className="td-bad" role="alert">
                  {error}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
      {back.length > 0 && <footer className="cs-foot td-foot">{back.join(" ")}</footer>}
    </section>
  );
}

/** The card with its own data: it neither waits for the customer list nor holds it up. */
export function PeopleToday({ onImport }: { onImport: () => void }) {
  const [view, setView] = useState<TodayView | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/crm/today");
      // Left out when it can't be read: the customers below are the page.
      if (res.ok) setView((await res.json()) as TodayView);
    } catch {
      /* the list under it says when the connection is gone */
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (view === null) return null;
  return <TodayCard view={view} onImport={onImport} reload={load} />;
}
