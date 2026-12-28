"use client";

// Home on a business's first days (lib/home/first-day.ts): what its own
// answers and the first diagnosis already say, in the places the measured
// figures take later. The opening sentence stands on the desk; one sheet holds
// the money finding, which leads, and what a sale leaves; under it one of the
// approved figures, worked out from the same answers. What Lex can start now
// and the one connection worth making stand in Home's own columns.
//
// Which parts are drawn is decided on the server (lib/home/home-start.ts), so
// nothing changes place while the page loads.

import "../../app/first-day.css";
import Link from "next/link";
import type { CSSProperties } from "react";
import type { FirstDay, FirstDayItem, FirstDayKey } from "../../lib/home/first-day";
import type { AnyReady } from "../../lib/graphs/model";
import { rangeWhole } from "../../lib/charts/opportunity";
import { percentText } from "../../lib/charts/words";
import type { Money } from "../../lib/core/money";
import { FigureOf } from "../graphs/FigureOf";
import { rough } from "../graphs/words";
import { moneyText, num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import type { SaleView } from "./first-day-model";
import { moneyLead, openingOf, readyRows, saleView } from "./first-day-model";
import { whole } from "./format";
import { useFirstDayWords } from "./useFirstDayWords";

const itemOf = (day: FirstDay, key: FirstDayKey): FirstDayItem | undefined =>
  day.items.find((i) => i.key === key);

/** The first screen's lead: who they are, what costs them money, what a sale leaves. */
export function FirstDayTop({
  day,
  figure,
  moneyLeads,
}: {
  day: FirstDay;
  figure: AnyReady | null;
  /** The diagnosis's grade lets a money range stand large (lib/home/home-start.ts). */
  moneyLeads: boolean;
}) {
  const say = useFirstDayWords();
  const { tr, locale } = useTr("home.firstDayScreen");
  const opening = openingOf(day);
  const you = itemOf(day, "you");
  const money = itemOf(day, "money");
  const sale = itemOf(day, "sale");
  return (
    <section className="fd" aria-labelledby="fd-title">
      {you && (
        <header className="fd-open">
          <h1 className="fd-title" id="fd-title">
            {opening
              ? tr(`opening.${opening.key}`, {
                  name: opening.name,
                  share: percentText(Math.round(opening.share * 100), locale),
                })
              : say(you.title)}
          </h1>
          <p className="fd-lede">
            {say(you.line)}
            {you.status === "ask" && (
              <>
                {" "}
                <Link href={you.next.href}>{say(you.next.label)}</Link>
              </>
            )}
          </p>
        </header>
      )}
      <div className="fd-sheet">
        {money && <Finding item={money} leads={moneyLeads} />}
        {sale && <Sale item={sale} mapped={figure?.key === "map"} />}
      </div>
      {figure && (
        <div className="fd-figure">
          <FigureOf m={figure} />
        </div>
      )}
    </section>
  );
}

/**
 * The finding that leads, and the one thing to do about it. Its range stands
 * large only at a grade that lets it (v1 build spec §6.2); otherwise the
 * finding itself is the lead and its line says the range.
 */
function Finding({ item, leads }: { item: FirstDayItem; leads: boolean }) {
  const say = useFirstDayWords();
  const { tr, locale } = useTr("home.firstDayScreen");
  const r = item.range;
  const lead = leads ? moneyLead(item) : null;
  const line = lead ? lead.line : item.line;
  const text =
    r && lead
      ? lead.kind === "upTo"
        ? tr("upTo", { amount: whole(rough(r.high.amount_minor), r.high.currency, locale) })
        : rangeWhole(
            {
              low_minor: rough(r.low.amount_minor),
              high_minor: rough(r.high.amount_minor),
              currency: r.low.currency,
            },
            locale,
          )
      : null;
  return (
    <div className="fd-money">
      <h2 className="fd-h">{say(item.title)}</h2>
      {text && lead && (
        // The size follows the length: a range in forints is twice as long as one in euros.
        <p className="fd-fig" style={{ "--fd-len": text.length } as CSSProperties}>
          <span className="fd-fig-val">{text}</span>
          <span className="fd-fig-per">{tr(lead.kind === "swing" ? "swing" : "gain")}</span>
        </p>
      )}
      {line && <p className="fd-line">{say(line)}</p>}
      <div className="fd-act">
        <Link className="home-btn fd-go" href={item.next.href}>
          {say(item.next.label)}
        </Link>
        {item.basis && <span className="fd-basis">{say(item.basis.text)}</span>}
      </div>
    </div>
  );
}

function Sale({
  item,
  mapped,
}: {
  item: FirstDayItem;
  /** The profit map stands under this sheet, with the same way to try a price. */
  mapped: boolean;
}) {
  const say = useFirstDayWords();
  const view = saleView(item);
  return (
    <div className="fd-sale">
      <h2 className="fd-h">{say(item.title)}</h2>
      {view && <SaleDrawing v={view} />}
      {/* Where the month is drawn, its labels say what the line would. */}
      {!view?.cover && <p className="fd-line">{say(item.line)}</p>}
      <div className="fd-act">
        {!(mapped && item.next.href.startsWith("/simulate")) && (
          <Link className={item.status === "ask" ? "home-btn" : "home-link"} href={item.next.href}>
            {say(item.next.label)}
          </Link>
        )}
        {item.basis && <span className="fd-basis">{say(item.basis.text)}</span>}
      </div>
    </div>
  );
}

/**
 * One sale as a bar, what goes out and what stays; under it the month on one
 * scale, with what covers the bills marked.
 */
function SaleDrawing({ v }: { v: SaleView }) {
  const { tr, locale } = useTr("home.firstDayScreen");
  const money = (m: Money) => moneyText(m.amount_minor, m.currency, locale);
  const share = (n: number) => percentText(Math.round(n * 100), locale);
  const pct = (at: number) => `${(at * 100).toFixed(2)}%`;
  const c = v.cover;
  const about = (minor: number) => (c ? whole(rough(minor), c.bills.currency, locale) : "");
  return (
    <div className="fd-draw">
      <div className="fd-split">
        <p className="fd-row">
          <span>{tr(v.amounts ? "price" : "each")}</span>
          {v.amounts && <b>{money(v.amounts.price)}</b>}
        </p>
        <div className="fd-bar" aria-hidden="true">
          {v.kept < 1 && <i className="fd-out" style={{ width: pct(1 - v.kept) }} />}
          {v.kept > 0 && <i className="fd-kept" style={{ width: pct(v.kept) }} />}
        </div>
        <p className="fd-row">
          <span>
            {tr("costs")} <b>{v.amounts ? money(v.amounts.costs) : share(1 - v.kept)}</b>
          </span>
          <span className={v.kept > 0 ? "fd-good" : "fd-bad"}>
            {tr("leaves")} <b>{v.amounts ? money(v.amounts.leaves) : share(v.kept)}</b>
          </span>
        </p>
      </div>
      {c && (
        <div className="fd-cover" role="group" aria-label={tr("cover")}>
          <p className="fd-row">
            <span>{tr(c.in === "sales" ? "now" : "nowMoney")}</span>
            <b>{c.in === "sales" ? num(c.now, 0, locale) : about(c.now)}</b>
          </p>
          <div className="fd-bar fd-track" aria-hidden="true">
            <i className={c.enough ? "fd-kept" : "fd-short"} style={{ width: pct(c.nowAt) }} />
            <em style={{ left: pct(c.needAt) }} />
          </div>
          <p className="fd-row fd-need">
            <span style={{ "--at": c.needAt } as CSSProperties}>
              <b>{c.in === "sales" ? num(c.need, 0, locale) : about(c.need)}</b>{" "}
              {tr(c.in === "sales" ? "coverBills" : "coverMoney", {
                count: c.need,
                bills: money(c.bills),
              })}
            </span>
          </p>
        </div>
      )}
    </div>
  );
}

/** What Lex can start now, each with its own button. */
export function FirstDayReady({
  day,
  under,
}: {
  day: FirstDay;
  /** What the column above already lists. */
  under: { needs: boolean; plan: boolean };
}) {
  const say = useFirstDayWords();
  const item = itemOf(day, "ready");
  if (!item) return null;
  const rows = readyRows(item, under);
  if (rows.length === 0 && item.ready.length > 0) return null;
  return (
    <section className="fd-ready" aria-labelledby="fd-ready-title">
      <header className="hx-col-head">
        <h2 className="hx-col-title" id="fd-ready-title">
          {say(
            rows.length > 0
              ? { ...item.title, values: { ...item.title.values, count: rows.length } }
              : item.title,
          )}
        </h2>
      </header>
      {rows.length > 0 ? (
        <ul className="fd-rows">
          {rows.map((r) => (
            <li key={r.key}>
              <div>
                <h3 className="fd-row-title">{say(r.title)}</h3>
                <p className="fd-row-line">{say(r.line)}</p>
              </div>
              <Link className="home-btn" href={r.step.href}>
                {say(r.step.label)}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="fd-rows">
          <li>
            <p className="fd-row-line">{say(item.line)}</p>
            <Link className="home-btn" href={item.next.href}>
              {say(item.next.label)}
            </Link>
          </li>
        </ul>
      )}
    </section>
  );
}

/** The one connection that adds the most, and what it adds. */
export function FirstDayConnect({ day }: { day: FirstDay }) {
  const say = useFirstDayWords();
  const { tr } = useTr("home.firstDayScreen");
  const item = itemOf(day, "connect");
  if (!item) return null;
  return (
    <section className="fd-ready" aria-labelledby="fd-connect-title">
      <header className="hx-col-head">
        <h2 className="hx-col-title" id="fd-connect-title">
          {tr("connect")}
        </h2>
      </header>
      <ul className="fd-rows">
        <li>
          <div>
            <h3 className="fd-row-title">{say(item.title)}</h3>
            <p className="fd-row-line">{say(item.line)}</p>
          </div>
          <Link className="home-btn" href={item.next.href}>
            {say(item.next.label)}
          </Link>
        </li>
      </ul>
    </section>
  );
}
