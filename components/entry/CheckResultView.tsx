// The free check's result (TASKS-TEDI 7; ux-spec §7.0): the visitor's sales
// per person beside Eurostat's figure, one sum from what they typed with
// its working in full, and what their website says to anyone who opens it.
// Pure: the form (client) and a shared page (server) both draw it. It takes
// the check's types only: Eurostat's words arrive ready-made from the
// server, so its snapshot is never sent to a phone.

import type { ReactNode } from "react";
import type { CheckResult, CheckSum } from "../../lib/entry/check";
import type { BenchWords } from "../../lib/entry/options";
import type { SiteReading } from "../../lib/entry/read-site";
import { scaleMinorBy } from "../../lib/core/money";
import { presentMoney } from "../../lib/i18n/format";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { num } from "../sheet/num";

const WEEKS = 52;
const MONTHS = 12;
const MONTH_DAYS = 30;

const percent = (bp: number, locale: AppLocale, decimals = 0) =>
  new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: decimals }).format(
    bp / 10_000,
  ); // not money: a share

/** An amount as typed: its cents only when it has some. */
const amount = (minor: number, currency: string, locale: AppLocale) =>
  presentMoney({ amount_minor: minor, currency }, locale, { whole: minor % 100 === 0 });

export function CheckResultView({
  result,
  bench,
  tr,
  locale,
  shared = false,
  children,
}: {
  result: CheckResult;
  bench: BenchWords;
  tr: Tr;
  locale: AppLocale;
  /** Read by someone it isn't about: "this business", and no advice on whose records to open. */
  shared?: boolean;
  /** The website's block, where there is one. */
  children?: ReactNode;
}) {
  return (
    <>
      <PerPersonBlock result={result} bench={bench} tr={tr} locale={locale} shared={shared} />
      <section className="ck-block">
        <SumBlock result={result} tr={tr} locale={locale} shared={shared} />
      </section>
      {children}
    </>
  );
}

function PerPersonBlock({
  result,
  bench,
  tr,
  locale,
  shared,
}: {
  result: CheckResult;
  bench: BenchWords;
  tr: Tr;
  locale: AppLocale;
  shared: boolean;
}) {
  const p = result.per_person;
  const whole = (minor: number) =>
    presentMoney({ amount_minor: minor, currency: result.currency }, locale, { whole: true });
  if (p.status === "none") {
    return (
      <section className="ck-block">
        <h3 className="ck-h">{tr("person.title")}</h3>
        <p className="ax-copy">{bench.why}</p>
      </section>
    );
  }
  const own = p.status === "compared" ? p.own_minor : null;
  const theirs = p.bench.month_minor;
  const top = Math.max(own ?? 0, theirs, 1);
  const bar = (minor: number) => ({ width: `${(minor / top) * 100}%` }); // not money: a drawn width
  const apart = own === null ? 0 : Math.abs(own - theirs);
  return (
    <section className="ck-block">
      <h3 className="ck-h">{tr("person.title")}</h3>
      <dl className="ck-bars">
        {own !== null && (
          <div>
            <dt>{tr(shared ? "person.shared" : "person.you")}</dt>
            <dd>{whole(own)}</dd>
            <i className="ck-bar is-own" style={bar(own)} aria-hidden="true" />
          </div>
        )}
        <div>
          <dt>Eurostat</dt>
          <dd>{whole(theirs)}</dd>
          <i className="ck-bar" style={bar(theirs)} aria-hidden="true" />
        </div>
      </dl>
      {p.status === "compared" ? (
        <p className="ck-say">
          {p.reading === "about the same"
            ? tr("person.same")
            : tr(p.reading === "below" ? "person.lower" : "person.higher", {
                pct: percent(scaleMinorBy(apart, 10_000, theirs), locale),
              })}
        </p>
      ) : (
        <p className="ck-say">
          {tr("person.unknown")}
          {!shared && ` ${tr("sum.record.takings")}`}
        </p>
      )}
      <p className="ax-note">
        {[bench.cell, ...bench.notes].filter(Boolean).map(sentence).join(" ")}
      </p>
      <p className="ax-note">
        {p.status === "compared"
          ? tr(shared ? "person.caveatShared" : "person.caveat", { count: result.employees })
          : tr("person.average")}
      </p>
    </section>
  );
}

/** Text as a sentence of its own: a capital first, a full stop last. */
function sentence(s: string | null): string {
  const t = s ?? "";
  const first = t.slice(0, 1).toUpperCase() + t.slice(1);
  return /[.。!?]$/.test(first) ? first : `${first}${/\p{Script=Han}/u.test(first) ? "。" : "."}`;
}

function SumBlock({
  result,
  tr,
  locale,
  shared,
}: {
  result: CheckResult;
  tr: Tr;
  locale: AppLocale;
  shared: boolean;
}) {
  const s = result.sum;
  const head = (
    <>
      <h3 className="ck-h">{tr(`sum.${s.kind}.title`)}</h3>
      <p className="ax-note">{tr(shared ? "sum.shared" : "sum.label")}</p>
    </>
  );
  if (s.status === "none") {
    return (
      <>
        {head}
        <p className="ck-say">{tr(`sum.none.${s.field}`)}</p>
      </>
    );
  }
  if (s.status === "no_figure") {
    return (
      <>
        {head}
        {s.zero.map((id) => (
          <p className="ck-say" key={id}>
            {tr(`sum.zero.${id}`)}
          </p>
        ))}
        {s.unknown.length > 0 && (
          <p className="ck-say">{tr("sum.noFigure", { count: s.unknown.length })}</p>
        )}
        {!shared && (
          <p className="ax-copy">
            {[...new Set([...s.unknown, ...s.zero].map((id) => tr(`sum.record.${id}`)))].join(" ")}
          </p>
        )}
      </>
    );
  }
  const values = sumWords(s, result.currency, locale);
  return (
    <>
      {head}
      <p className="ck-figure">{tr(`sum.${s.kind}.figure`, values)}</p>
      <p className="ck-work">{tr(`sum.${s.kind}.working`, values)}</p>
      <p className="ax-copy">{tr(`sum.${s.kind}.more`, values)}</p>
      {!shared && <p className="ax-note">{tr(`measure.${result.measure}`)}</p>}
    </>
  );
}

/** Pure: a shown sum's figures as its sentences take them. */
function sumWords(
  s: Extract<CheckSum, { status: "shown" }>,
  currency: string,
  locale: AppLocale,
): Record<string, string | number> {
  const m = (minor: number) => amount(minor, currency, locale);
  const n = (x: number, decimals = 0) => num(x, decimals, locale);
  // Tenths under ten, whole numbers above: "2.4 weeks", "31 days".
  const tenths = (t: number) => {
    const decimals = t < 100 && t % 10 !== 0 ? 1 : 0;
    const count = decimals === 1 ? t / 10 : Math.round(t / 10); // not money: weeks or days
    return { count, n: n(count, decimals) };
  };
  switch (s.kind) {
    case "missed_value":
      return {
        missed: n(s.missed),
        price: m(s.price_minor),
        week: m(s.week_minor),
        month: m(s.month_minor),
        weeks: n(WEEKS),
        months: n(MONTHS),
      };
    case "share_of_sales":
      return {
        bought: m(s.bought_minor),
        sales: m(s.takings_minor),
        share: percent(s.share_bp, locale, 1),
        point: m(s.point_minor),
      };
    case "weeks_of_stock":
      return {
        ...tenths(s.tenths),
        stock: m(s.stock_minor),
        bought: m(s.bought_minor),
        weeks: n(WEEKS),
        months: n(MONTHS),
      };
    case "days_waiting":
      return {
        ...tenths(s.tenths),
        unpaid: m(s.unpaid_minor),
        sales: m(s.takings_minor),
        days: n(MONTH_DAYS),
      };
  }
}

/** A page's address short enough to read: no scheme, no www, no long tail. */
const shortUrl = (url: string): string => {
  const u = url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return u.length > 42 ? `${u.slice(0, 41)}…` : u;
};

/** What the website says. `reading` names the site while it is still being read. */
export function SiteBlock({
  site,
  reading,
  tr,
  locale,
}: {
  site: SiteReading | "none" | null;
  reading: string | null;
  tr: Tr;
  locale: AppLocale;
}) {
  if (site === null && reading === null) return null;
  return (
    <section className="ck-block" aria-live="polite">
      <h3 className="ck-h">{tr("site.title")}</h3>
      {site === null ? (
        <p className="ax-copy">{tr("site.reading", { host: reading! })}</p>
      ) : site === "none" ? (
        <p className="ax-copy">{tr("site.none")}</p>
      ) : (
        <SiteWords site={site} tr={tr} locale={locale} />
      )}
    </section>
  );
}

function SiteWords({ site, tr, locale }: { site: SiteReading; tr: Tr; locale: AppLocale }) {
  if (site.status === "social") {
    return (
      <p className="ax-copy">
        {tr("site.social", { platform: site.platform })} {tr("site.none")}
      </p>
    );
  }
  if (site.status === "failed") {
    return <p className="ax-copy">{tr(`site.fail.${site.why}`, { host: site.host })}</p>;
  }
  const values = { count: site.pages, host: site.host };
  return (
    <>
      {site.facts.length > 0 ? (
        <>
          <p className="ax-copy">{tr("site.found", values)}</p>
          <ul className="ck-facts">
            {site.facts.map((f) => (
              <li key={f.code}>
                {tr(`site.fact.${f.code}`, { count: site.pages, text: f.text ?? "" })}{" "}
                <a href={f.url} target="_blank" rel="noreferrer noopener nofollow">
                  {shortUrl(f.url)}
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="ax-copy">
          {tr("site.clean", {
            ...values,
            list: new Intl.ListFormat([locale], { type: "conjunction" }).format(
              site.looked.map((c) => tr(`site.looked.${c}`)),
            ),
          })}
        </p>
      )}
      {site.prices.length > 0 && (
        <>
          <p className="ck-sub">{tr("site.prices")}</p>
          <dl className="ck-prices">
            {site.prices.map((p) => (
              <div key={p.name}>
                <dt>{p.name}</dt>
                <dd>
                  {p.from
                    ? tr("site.from", { price: amount(p.amount_minor, p.currency, locale) })
                    : amount(p.amount_minor, p.currency, locale)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </>
  );
}
