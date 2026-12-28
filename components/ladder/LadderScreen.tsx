"use client";

// The Trust Ladder screen (the v1 spec §4.6; its look is specs/ux-spec-v1.md
// §3, "The Trust Ladder screen"). Reads /api/ladder; every change is a POST
// the server checks against the ledger's evidence, so nothing here decides
// anything — a raise the evidence doesn't support is refused there,
// whatever this page shows.
//
// One sheet is the ladder: the four stations are columns, and every kind
// of action is a row whose marker sits in the column it has reached. A row
// opens to show what the next step needs, rule by rule, and its controls.
//
// 2026-11-23, the owner: pages a client "can't understand easily". Said
// plainly: "What Lex may do", each step's name with one sentence on what it
// means, where Lex stands in one sentence under the heading, and in an open
// row what happens now, what the next step would mean, a checklist in plain
// words and buttons that name the move. What it allows is unchanged.
//
// 2026-12-27 (specs/screen-criteria-v1.md): the heading itself says where
// Lex stands, the rules of the ladder fold under the sheet, the results
// column is drawn once there is a result, and a failed read says so.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SegBar } from "../charts/Viz";
import { Fold } from "../sheet/Fold";
import { PageHead, SheetCard } from "../sheet/PageHead";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { presentMoney } from "../../lib/i18n/format";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import type { LadderOverview, LadderRow } from "../../lib/ladder/overview";
import {
  STATIONS,
  cellState,
  groupRows,
  highestOpen,
  nextMove,
  recordSegs,
  sameStation,
  sharedCeiling,
} from "./ladder-view";

/** Rules that read differently met or unmet carry the state in their key. */
const SPLIT_RULES = new Set(["connector_healthy", "net_positive", "no_big_loss", "caps_set"]);
function ruleKey(rule: string, met: boolean): string {
  return SPLIT_RULES.has(rule) ? `rule.${rule}.${met ? "met" : "unmet"}` : `rule.${rule}`;
}

/** The step a rule speaks of, by its name: the screen shows no step numbers. */
function ruleParams(
  c: { rule: string; params?: Record<string, string | number> },
  tr: Tr,
): Record<string, string | number> {
  const params = c.params ?? {};
  return c.rule === "ceiling" && params["station"] !== undefined
    ? { ...params, station: tr(`station.${params["station"]}`) }
    : params;
}

type Change = (body: Record<string, unknown>) => Promise<void>;

export function LadderScreen() {
  const { tr, locale } = useTr("ladder");
  const [view, setView] = useState<LadderOverview | null>(null);
  const [unread, setUnread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setUnread(false);
    const res = await fetch("/api/ladder").catch(() => null);
    if (res?.ok) setView((await res.json()) as LadderOverview);
    else setUnread(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change: Change = async (body) => {
    setError(null);
    const res = await fetch("/api/ladder", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: string;
    } & Partial<LadderOverview>;
    if (!res.ok) {
      setError(tr("failed", { why: json.error ?? "" }));
      return;
    }
    if (json.rows) setView(json as LadderOverview);
    else await load();
  };

  if (view === null) {
    return (
      <main className="screen ladder" aria-busy={!unread}>
        <PageHead title={tr("title")} />
        {unread && (
          <SheetCard title={tr("unread.title")}>
            <button type="button" className="act" onClick={() => void load()}>
              {tr("unread.again")}
            </button>
          </SheetCard>
        )}
      </main>
    );
  }

  const top = highestOpen(view.rows);
  const ceiling = sharedCeiling(view.rows);
  const same = sameStation(view.rows);
  // Nothing measured yet anywhere: a column of "No results yet" isn't drawn.
  const measured = view.rows.some((r) => r.record.closed > 0);

  return (
    <main className="screen ladder">
      {/* Where Lex stands, when every kind of work stands on the same step. */}
      <PageHead title={same !== null ? tr(`titleAt.${same}`) : tr("title")} />

      {view.notices.map((notice) => {
        const p = (notice.payload ?? {}) as { capability?: string; provider?: string };
        return (
          <p key={notice.id} className="tl-notice" role="status">
            <span>
              {notice.kind === "auto_demotion"
                ? tr("notice.auto_demotion", { capability: p.capability ?? "" })
                : tr("notice.connector_demotion", { provider: p.provider ?? "" })}
            </span>
            <button
              type="button"
              className="act"
              onClick={() => void change({ op: "seen", notice_id: notice.id })}
            >
              {tr("notice.seen")}
            </button>
          </p>
        );
      })}
      {error && (
        <p className="tl-notice alarm" role="alert">
          {error}
        </p>
      )}

      <section className={`cs tl${measured ? "" : " tl-norec"}`} aria-label={tr("title")}>
        <div className="tl-steps tl-grid">
          <span className="tl-hdr">{tr("col.action")}</span>
          <ol className="tl-cols">
            {STATIONS.map((s) => (
              <li key={s} className={s > top ? "tl-col shut" : "tl-col"}>
                <span>{tr(`station.${s}`)}</span>
                <small>{s > top ? tr("notOpen") : tr(`stationDesc.${s}`)}</small>
              </li>
            ))}
          </ol>
          {measured && <span className="tl-hdr r">{tr("col.record")}</span>}
          <span />
        </div>

        {groupRows(view.rows).map((g) => (
          <div key={g.key} className="tl-group">
            <h2 className="tl-group-name">{tr(`group.${g.key}`)}</h2>
            <ul className="tl-rows">
              {g.rows.map((r) => (
                <Row
                  key={r.capability}
                  row={r}
                  tr={tr}
                  locale={locale}
                  measured={measured}
                  named={same === null}
                  open={open === r.capability}
                  toggle={() => setOpen(open === r.capability ? null : r.capability)}
                  change={change}
                />
              ))}
            </ul>
          </div>
        ))}

        <footer className="tl-foot">
          <Fold>
            <p>{tr("intro")}</p>
            {ceiling !== null && <p>{tr("foot.ceiling", { station: tr(`station.${ceiling}`) })}</p>}
          </Fold>
          <Link href="/shadow">{tr("shadowLink")}</Link>
        </footer>
      </section>
    </main>
  );
}

/** One kind of work: its step, its record, and, open, what the next step needs. */
export function Row({
  row,
  tr,
  locale,
  measured,
  named,
  open,
  toggle,
  change,
}: {
  row: LadderRow;
  tr: Tr;
  locale: AppLocale;
  /** Whether any kind of work has a result, so the results column is drawn. */
  measured: boolean;
  /** Whether the row names its step: not when the heading says it for every row. */
  named: boolean;
  open: boolean;
  toggle: () => void;
  change: Change;
}) {
  const n = (v: number) => num(v, 0, locale);
  const panel = `tl-more-${row.capability}`;
  const segs = recordSegs(row.record, (part) => tr(`viz.${part}`));
  return (
    <li className={`tl-row${open ? " open" : ""}`} data-lex={`ladder-${row.capability}`}>
      <button
        type="button"
        className="tl-row-btn tl-grid"
        aria-expanded={open}
        aria-controls={panel}
        onClick={toggle}
      >
        <span className="tl-name">
          <b>{tr(`capability.${row.capability}`)}</b>
          {named && <span>{tr(`station.${row.station}`)}</span>}
        </span>
        <span
          className="tl-track"
          role="img"
          aria-label={`${named ? "" : `${tr(`station.${row.station}`)}: `}${tr("trackAria", { n: n(row.station), total: n(STATIONS.length) })}`}
        >
          {STATIONS.map((s) => (
            <span key={s} className={`tl-cell ${cellState(row, s)}`} />
          ))}
        </span>
        {measured && (
          <span className="tl-rec">
            {row.record.closed === 0 ? (
              <span className="none">{tr("rec.none")}</span>
            ) : (
              <>
                <span>{tr("rec.measured", { count: row.record.closed })}</span>
                <span>
                  <span className="gain">{tr("rec.gains", { count: row.record.gains })}</span>
                  {" · "}
                  <span className="loss">{tr("rec.losses", { count: row.record.losses })}</span>
                </span>
                {segs.length > 0 && (
                  // The counts beside it are the words; the bar only repeats them.
                  <span className="tl-rec-bar" aria-hidden="true">
                    <SegBar bare segs={segs} label={tr("record", row.record)} />
                  </span>
                )}
              </>
            )}
          </span>
        )}
        <span className="tl-chev" aria-hidden="true">
          {open ? "−" : "+"}
        </span>
      </button>
      {open && <More id={panel} row={row} tr={tr} locale={locale} change={change} />}
    </li>
  );
}

/** The limits Lex acts within on its own, as figures: what a yes to that step rests on. */
function Limits({
  caps,
  tr,
  locale,
}: {
  caps: NonNullable<LadderRow["caps"]>;
  tr: Tr;
  locale: AppLocale;
}) {
  const money = (minor: number) =>
    presentMoney({ amount_minor: minor, currency: caps.currency }, locale, { whole: true });
  const figures: [string, string][] = [
    ["perDay", num(caps.max_actions_per_day, 0, locale)],
    ["single", money(caps.max_single_action_minor)],
    ...(caps.max_daily_spend_delta_minor === null
      ? []
      : [["budget", money(caps.max_daily_spend_delta_minor)] as [string, string]]),
    ...(caps.require_approval_above_minor === null
      ? []
      : [["above", money(caps.require_approval_above_minor)] as [string, string]]),
  ];
  return (
    <dl className="tl-limits">
      {figures.map(([key, value]) => (
        <div key={key}>
          <dt>{tr(`limits.${key}`)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function More({
  id,
  row,
  tr,
  locale,
  change,
}: {
  id: string;
  row: LadderRow;
  tr: Tr;
  locale: AppLocale;
  change: Change;
}) {
  const move = nextMove(row);
  const station = (to: number) => void change({ op: "station", capability: row.capability, to });
  return (
    <div className="tl-more" id={id}>
      <div className="tl-more-body">
        <div className="tl-nownext">
          <p>
            <b>{tr("now", { station: tr(`station.${row.station}`) })}</b>{" "}
            {tr(`stationDesc.${row.station}`)}
          </p>
          {row.station < STATIONS.length && row.station < row.ceiling && (
            <p>
              <b>{tr("next", { station: tr(`station.${row.station + 1}`) })}</b>{" "}
              {tr(`stationDesc.${row.station + 1}`)}
            </p>
          )}
        </div>
        {row.next && (
          <div className="tl-need">
            <h3>{tr("needs", { station: tr(`station.${row.next.to}`) })}</h3>
            <ul>
              {row.next.checks.map((c, i) => (
                <li key={`${c.rule}-${i}`}>
                  <span className={`flag ${c.met ? "ok" : "drift"}`}>
                    {tr(c.met ? "met" : "notMet")}
                  </span>
                  <span>{tr(ruleKey(c.rule, c.met), ruleParams(c, tr))}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {row.caps !== null && (row.station === 4 || row.next?.to === 4) && (
          <Limits caps={row.caps} tr={tr} locale={locale} />
        )}
        {move === "confirm" && <p className="tl-hint">{tr("confirmNote")}</p>}
        <div className="tl-acts">
          {move === "raise" && (
            <button type="button" className="act solid" onClick={() => station(row.station + 1)}>
              {tr(`raiseTo.${row.station + 1}`)}
            </button>
          )}
          {move === "ask" && (
            <button
              type="button"
              className="act solid"
              onClick={() => void change({ op: "request", capability: row.capability })}
            >
              {tr("raiseTo.4")}
            </button>
          )}
          {move === "confirm" && row.open_request && (
            <button
              type="button"
              className="act solid"
              onClick={() => void change({ op: "confirm", request_id: row.open_request?.id })}
            >
              {tr("confirm")}
            </button>
          )}
          {row.station > 1 && (
            <button type="button" className="act" onClick={() => station(row.station - 1)}>
              {tr("lower", { station: tr(`station.${row.station - 1}`) })}
            </button>
          )}
          {move === "ceiling" && (
            <span className="tl-hint">
              {tr("ceiling", { station: tr(`station.${row.ceiling}`) })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
