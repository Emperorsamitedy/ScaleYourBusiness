"use client";

// "Is your account set up to be found?" (TASKS-TEDI 123): one account at a
// time, what to change with where to tap, then what only the owner can say,
// then what is right, folded. ScaleX never changes a setting itself, and the
// card counts; it never scores.

import Link from "next/link";
import type { ReactNode } from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { dayMonthYear } from "../../lib/i18n/format";
import { SETTING_PLATFORM_NAME, settingById } from "../../lib/social-settings/data";
import type {
  SettingAnswer,
  SettingPlatform,
  SettingRow,
  SettingsReply,
  SettingsView,
} from "../../lib/social-settings/types";
import { Fold } from "../sheet/Fold";
import { SheetCard } from "../sheet/PageHead";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { TabPanel, Tabs } from "../ui/Tabs";
import "../../app/account-settings.css";

/** Each account's row on Connected platforms; YouTube can't be connected. */
const ROW: Readonly<Record<Exclude<SettingPlatform, "youtube">, string>> = {
  instagram: "instagram",
  facebook: "facebook",
  tiktok: "tiktok",
  google: "google_business_reviews",
};

/** Questions shown before "more". */
const FEW = 4;

type Act = Record<string, unknown> & { action: string };

const seesItself = (r: SettingRow) => settingById(r.id)?.see.how === "connection";

export function SettingsCard({ first }: { first: SettingsView }) {
  const { tr, locale } = useTr("accountSettings");
  const id = useId();
  const [view, setView] = useState(first);
  const [open, setOpen] = useState<SettingPlatform | null>(first.accounts[0]?.platform ?? null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<{ id: string | null; text: string; bad: boolean } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const next = useRef<{ group: string; index: number } | null>(null);
  // The row that was pressed leaves its list: the next one takes the keyboard,
  // once its buttons can be pressed again.
  useEffect(() => {
    const to = next.current;
    if (busy !== null || to === null) return;
    next.current = null;
    const rows = body.current?.querySelectorAll<HTMLElement>(`[data-group="${to.group}"] > li`);
    const row = rows?.[Math.min(to.index, rows.length - 1)];
    const target = row?.querySelector<HTMLElement>("button") ?? body.current;
    target?.focus({ preventScroll: true });
  }, [busy]);
  const account = view.accounts.find((a) => a.platform === open) ?? view.accounts[0];
  if (!account) return null;

  const platform = SETTING_PLATFORM_NAME[account.platform];
  const day = (iso: string) => dayMonthYear(iso, locale);
  const change = account.rows.filter((r) => r.state === "change");
  const ask = account.rows.filter((r) => r.state === "ask");
  const settled = account.rows.filter((r) => r.state === "right" || r.state === "none");
  const stale = account.rows.filter((r) => r.stale).length;
  const unread =
    account.connected && account.read_at === null ? account.rows.filter(seesItself).length : 0;
  const shownAsk = all ? ask : ask.slice(0, FEW);

  const act = async (key: string, sent: Act, from?: { group: string; index: number }) => {
    if (busy !== null) return;
    setBusy(key);
    setSaid(null);
    try {
      const res = await fetch("/api/social-settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sent),
      });
      const reply = (await res.json().catch(() => ({}))) as Partial<SettingsReply> & {
        error?: string;
      };
      if (!res.ok || !reply.accounts || !reply.can) {
        setSaid({ id: key, text: reply.error ?? tr("error.failed"), bad: true });
        return;
      }
      setView({ accounts: reply.accounts, can: reply.can });
      if (reply.outcome === "still" || reply.outcome === "failed") {
        setSaid({ id: key, text: tr(`outcome.${reply.outcome}`, { platform }), bad: true });
      } else {
        setSaid({ id: null, text: tr("outcome.right"), bad: false });
        if (from) next.current = from;
      }
    } catch {
      setSaid({ id: key, text: tr("error.failed"), bad: true });
    } finally {
      setBusy(null);
    }
  };
  const answer = (r: SettingRow, a: SettingAnswer, index: number) =>
    void act(r.id, { action: "answer", id: r.id, answer: a }, { group: "ask", index });

  const note = (key: string) =>
    said?.bad && said.id === key ? (
      <p className="as-bad" role="alert">
        {said.text}
      </p>
    ) : null;
  const now = (r: SettingRow) =>
    r.shown === null ? null : (
      <p className="as-now">
        {r.id === "gb_special"
          ? tr("holiday", { day: day(r.shown) })
          : tr("now", { value: r.shown })}
      </p>
    );
  const path = (r: SettingRow) => (
    <p className="as-path">
      {tr(`set.${r.id}.path`)
        .split(" > ")
        .map((step, i) => (
          <span key={step}>
            {i > 0 && (
              <>
                <span className="as-sep" aria-hidden="true">
                  ›
                </span>{" "}
              </>
            )}
            {step}
          </span>
        ))}
    </p>
  );

  return (
    <SheetCard
      id="account-settings"
      className="as"
      title={tr("title")}
      meta={
        view.can.change && view.accounts.some((a) => a.connected && a.platform !== "youtube") ? (
          <button
            type="button"
            className="prop-btn as-check"
            disabled={busy !== null}
            onClick={() => void act("look", { action: "look" })}
          >
            {tr(busy === "look" ? "checking" : "check")}
          </button>
        ) : undefined
      }
    >
      {note("look")}
      {view.accounts.length > 1 && (
        <Tabs
          id={id}
          label={tr("tabs")}
          tabs={view.accounts.map((a) => ({
            key: a.platform,
            label: SETTING_PLATFORM_NAME[a.platform],
            count: a.rows.filter((r) => r.state === "change" || r.state === "ask").length,
          }))}
          value={account.platform}
          onChange={(p) => {
            setOpen(p);
            setAll(false);
            setSaid(null);
          }}
        />
      )}
      <Panel many={view.accounts.length > 1} id={id} value={account.platform}>
        <div className="as-in" ref={body} tabIndex={-1}>
          <p className="as-who">
            {view.accounts.length === 1 && <b>{platform}</b>}
            {account.url ? (
              <a href={account.url} target="_blank" rel="noreferrer">
                {account.handle ?? platform}
              </a>
            ) : (
              account.handle && <span>{account.handle}</span>
            )}
            {account.read_at && <span>{tr("seen", { day: day(account.read_at) })}</span>}
            {unread > 0 && <span>{tr("unread", { count: unread })}</span>}
            {!account.connected && !account.posting && account.platform !== "youtube" && (
              <Link href={`/connections?focus=cn-src-${ROW[account.platform]}`}>
                {tr("connect", { platform })}
              </Link>
            )}
          </p>
          {account.failed && <p className="as-bad">{tr("outcome.failed", { platform })}</p>}
          {stale > 0 && view.can.change && (
            <div className="as-stale">
              <p>{tr("stale", { count: stale })}</p>
              <button
                type="button"
                className="prop-btn"
                disabled={busy !== null}
                onClick={() => void act("same", { action: "same", platform: account.platform })}
              >
                {tr("same")}
              </button>
              {note("same")}
            </div>
          )}

          {change.length > 0 && (
            <section aria-labelledby={`${id}-change`}>
              <h3 id={`${id}-change`}>
                {tr("head.change")}{" "}
                <span className="as-n as-due">{num(change.length, 0, locale)}</span>
              </h3>
              <ul className="as-rows" data-group="change">
                {change.map((r, i) => (
                  <li key={r.id}>
                    <div className="as-say">
                      <p className="as-goal">{tr(`set.${r.id}.goal`)}</p>
                      <p className="as-why">
                        {tr(`set.${r.id}.why`)}{" "}
                        {r.source && (
                          <a
                            href={r.source}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={tr("sourceOf", { setting: tr(`set.${r.id}.goal`) })}
                          >
                            {tr("source")}
                          </a>
                        )}
                      </p>
                      {now(r)}
                      {path(r)}
                      {note(r.id)}
                    </div>
                    {view.can.change && (
                      <div className="as-act">
                        <button
                          type="button"
                          className="prop-btn"
                          disabled={busy !== null}
                          aria-label={`${tr("done")}: ${tr(`set.${r.id}.goal`)}`}
                          onClick={() =>
                            void act(
                              r.id,
                              { action: "done", id: r.id },
                              { group: "change", index: i },
                            )
                          }
                        >
                          {tr(busy === r.id ? "checking" : "done")}
                        </button>
                        {r.may_not_apply && (
                          <button
                            type="button"
                            className="as-quiet"
                            disabled={busy !== null}
                            onClick={() =>
                              void act(
                                r.id,
                                { action: "answer", id: r.id, answer: "none" },
                                { group: "change", index: i },
                              )
                            }
                          >
                            {tr("none")}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {ask.length > 0 && (
            <section aria-labelledby={`${id}-ask`}>
              <h3 id={`${id}-ask`}>
                {tr("head.ask")} <span className="as-n">{num(ask.length, 0, locale)}</span>
              </h3>
              <ul className="as-rows" data-group="ask">
                {shownAsk.map((r, i) => (
                  <li key={r.id}>
                    <div className="as-say">
                      <p className="as-goal" id={`${id}-${r.id}`}>
                        {tr(`set.${r.id}.ask`)}
                      </p>
                      {now(r)}
                      {path(r)}
                      {note(r.id)}
                    </div>
                    {view.can.change && (
                      <div className="as-act" role="group" aria-labelledby={`${id}-${r.id}`}>
                        {(["yes", "no"] as const).map((a) => (
                          <button
                            key={a}
                            type="button"
                            className="prop-btn"
                            disabled={busy !== null}
                            onClick={() => answer(r, a, i)}
                          >
                            {tr(a)}
                          </button>
                        ))}
                        {r.may_not_apply && (
                          <button
                            type="button"
                            className="as-quiet"
                            disabled={busy !== null}
                            onClick={() => answer(r, "none", i)}
                          >
                            {tr("none")}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {ask.length > shownAsk.length && (
                <button type="button" className="as-quiet as-more" onClick={() => setAll(true)}>
                  {tr("more", { count: ask.length - shownAsk.length })}
                </button>
              )}
            </section>
          )}

          {change.length + ask.length === 0 && <p className="as-all">{tr("allSet")}</p>}

          {settled.length > 0 && (
            <Fold
              className="as-right"
              summary={
                <>
                  {tr("head.right")} {num(settled.length, 0, locale)}
                </>
              }
            >
              <ul className="as-done">
                {settled.map((r) => (
                  <li key={r.id}>
                    <span className="as-goal">{tr(`set.${r.id}.goal`)}</span>
                    <span className="as-when">
                      {r.state === "none"
                        ? tr("none")
                        : r.at && tr(r.basis === "told" ? "told" : "seen", { day: day(r.at) })}
                    </span>
                    {view.can.change && r.basis === "told" && (
                      <button
                        type="button"
                        className="as-quiet"
                        disabled={busy !== null}
                        aria-label={`${tr(r.state === "none" ? "applies" : "not")}: ${tr(`set.${r.id}.goal`)}`}
                        onClick={() =>
                          void act(
                            r.id,
                            r.state === "none"
                              ? { action: "again", id: r.id }
                              : { action: "answer", id: r.id, answer: "no" },
                          )
                        }
                      >
                        {tr(r.state === "none" ? "applies" : "not")}
                      </button>
                    )}
                    {note(r.id)}
                  </li>
                ))}
              </ul>
            </Fold>
          )}
          <p className="as-live" role="status">
            {said && !said.bad ? said.text : ""}
          </p>
        </div>
      </Panel>
    </SheetCard>
  );
}

function Panel({
  many,
  id,
  value,
  children,
}: {
  many: boolean;
  id: string;
  value: string;
  children: ReactNode;
}) {
  return many ? (
    <TabPanel id={id} tab={value} open>
      {children}
    </TabPanel>
  ) : (
    <>{children}</>
  );
}

/** The card, once it has read what is on file. Nothing shows without an account to speak about. */
export function AccountSettings() {
  const [first, setFirst] = useState<SettingsView | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/social-settings", { cache: "no-store" });
      if (res.ok) setFirst((await res.json()) as SettingsView);
    } catch {
      // The rest of the page works without it.
    }
  }, []);
  useEffect(() => void load(), [load]);
  return first && first.accounts.length > 0 ? <SettingsCard first={first} /> : null;
}
