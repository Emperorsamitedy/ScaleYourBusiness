// The idea check's result (TASKS-IDEAS.md I-40): the plan's own money
// first (grade D, "your estimate"), the number it leans on most, the
// cheapest test with its lines set now, then businesses like it on record
// (grade C, Eurostat, with table and year). Never a verdict (rule 36).
// Pure: the form (client) and the shared page (server) both render it.
// Figures stand under their own names; how each was counted, and where the
// market figures come from, is under the one closed "How this works".

import type { IdeaAnswers, IdeaResult, NextTest } from "../../lib/ideas/check";
import { toMinor } from "../../lib/ideas/units";
import type { InputKey, Lever } from "../../lib/ideas/model";
import type { Local } from "../../lib/ideas/local";
import type { SectorLine } from "../../lib/ideas/sector";
import { presentMoney } from "../../lib/i18n/format";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { Fold } from "../sheet/Fold";

type Fmt = ReturnType<typeof formatters>;

function formatters(locale: AppLocale, currency: string) {
  const pct = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const count = new Intl.NumberFormat(locale);
  return {
    /** Whole units, for totals. */
    big: (minor: number) =>
      presentMoney({ amount_minor: minor, currency }, locale, { whole: true }),
    /** With cents, for one sale. */
    unit: (minor: number) => presentMoney({ amount_minor: minor, currency }, locale),
    bp: (bp: number) => pct.format(bp / 10_000), // not money: basis points as a percent
    pctOf: (v: number) => pct.format(v / 100), // not money: a published percentage
    count: (n: number) => count.format(n),
  };
}

const PER_SALE: ReadonlySet<InputKey> = new Set(["price", "variable_cost"]);

function leverValue(l: Lever, key: "stated" | "breaking_point", f: Fmt): string {
  const v = l[key];
  if (l.key === "customers") return f.count(v);
  return PER_SALE.has(l.key) ? f.unit(v) : f.big(v);
}

/** One figure under its name. */
type Fig = { label: string; value: string };

function Figures({ rows }: { rows: readonly Fig[] }) {
  return (
    <dl className="idea-figs">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The plan beside the sector, a line for each figure that has one. */
function SectorTable({
  margin,
  perPerson,
  tr,
  f,
}: {
  margin: SectorLine | null;
  perPerson: SectorLine | null;
  tr: Tr;
  f: Fmt;
}) {
  const rows = [
    ...(margin ? [{ name: tr("result.fig.margin"), line: margin }] : []),
    ...(perPerson ? [{ name: tr("result.fig.perPerson"), line: perPerson }] : []),
  ];
  if (rows.length === 0) return null;
  const v = (line: SectorLine, n: number) => (line.unit === "money" ? f.big(n) : f.pctOf(n));
  return (
    <table className="idea-table">
      <thead>
        <tr>
          <td />
          <th scope="col">{tr("result.fig.own")}</th>
          <th scope="col">{tr("result.fig.bench")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ name, line }) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{v(line, line.own)}</td>
            <td>{v(line, line.bench)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What the sector's figure is, said in full: the cell it was read from, and how the plan reads. */
function SectorHow({
  line,
  kind,
  tr,
  f,
}: {
  line: SectorLine;
  kind: "margin" | "perPerson";
  tr: Tr;
  f: Fmt;
}) {
  const v = (n: number) => (line.unit === "money" ? f.big(n) : f.pctOf(n));
  const reading = line.reading === "about the same" ? "same" : line.reading;
  return (
    <p>
      {tr(`result.${kind}`, {
        own: v(line.own),
        bench: v(line.bench),
        cell: line.cell.words,
        reading: tr(`result.reading.${reading}`),
      })}
      {line.cell.fallback && ` ${line.cell.fallback}`}
    </p>
  );
}

function LocalP({
  local,
  tr,
  f,
  locale,
}: {
  local: Local | undefined;
  tr: Tr;
  f: Fmt;
  locale: AppLocale;
}) {
  // A check made before D98 carries no local figure: nothing to say.
  if (!local) return null;
  if (local.status === "not_counted") {
    return <p className="auth-copy">{tr(`local.notCounted.${local.why}`)}</p>;
  }
  if (local.status === "no_city") {
    return local.offered ? <p className="auth-copy idea-note">{tr("local.noCity")}</p> : null;
  }
  if (local.status === "town") {
    if (local.state === "queued") {
      return <p className="auth-copy idea-note">{tr("local.town.queued", { town: local.town })}</p>;
    }
    if (local.state === "not_found") {
      return (
        <p className="auth-copy idea-note">{tr("local.town.notFound", { town: local.town })}</p>
      );
    }
    return (
      <>
        <p className="auth-copy">
          {local.per_10k === null
            ? tr("local.town.countedNoPop", {
                town: local.town,
                count: f.count(local.count),
                group: tr(`local.group.${local.group}`),
              })
            : tr("local.shown", {
                city: local.town,
                count: f.count(local.count),
                group: tr(`local.group.${local.group}`),
                per: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(
                  local.per_10k,
                ),
                base: f.count(10_000),
              })}
        </p>
      </>
    );
  }
  const name = (n: Record<string, string>) => n[locale] ?? n.en ?? "";
  const one = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (
    <p className="auth-copy">
      {tr("local.shown", {
        city: name(local.city.names),
        count: f.count(local.city.count),
        group: tr(`local.group.${local.group}`),
        per: one.format(local.city.per_10k),
        base: f.count(10_000),
      })}
    </p>
  );
}

/** How the map was counted, and the same count in the country's other cities. */
function LocalHow({
  local,
  tr,
  f,
  locale,
}: {
  local: Local | undefined;
  tr: Tr;
  f: Fmt;
  locale: AppLocale;
}) {
  if (!local || !("counted_at" in local) || !local.counted_at) return null;
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const list = new Intl.ListFormat([locale], { type: "conjunction" });
  const one = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const others = "others" in local ? local.others : [];
  return (
    <>
      <p>{tr("local.floor", { date: dates.format(new Date(local.counted_at)) })}</p>
      {others.length > 0 && (
        <p>
          {tr("local.others", {
            base: f.count(10_000),
            list: list.format(
              others.map((o) =>
                tr("local.other", {
                  city: o.names[locale] ?? o.names.en ?? "",
                  per: one.format(o.per_10k),
                }),
              ),
            ),
          })}
        </p>
      )}
    </>
  );
}

function TestP({ test, tr, f }: { test: NextTest; tr: Tr; f: Fmt }) {
  switch (test.id) {
    case "presale":
      return (
        <p className="auth-copy">
          {tr("result.test.presale", {
            weeks: String(test.weeks),
            pass: f.count(test.pass_at_least),
            fail: f.count(test.fail_below),
            count: f.count(test.break_even),
          })}
        </p>
      );
    case "pilots":
      return (
        <p className="auth-copy">
          {tr("result.test.pilots", {
            conversations: String(test.conversations),
            weeks: String(test.weeks),
            pass: String(test.pass_at_least),
            fail: String(test.fail_at_most),
          })}
        </p>
      );
    case "quotes": {
      const money = test.cost === "variable_cost" ? f.unit : f.big;
      return (
        <p className="auth-copy">
          {tr("result.test.quotes", {
            quotes: String(test.quotes),
            cost: tr(`result.test.cost.${test.cost}`),
            pass: money(test.pass_at_most_minor),
            fail: money(test.fail_at_least_minor),
          })}
        </p>
      );
    }
  }
}

export function IdeaResultView({
  result,
  answers,
  tr,
  locale,
}: {
  result: IdeaResult;
  answers: IdeaAnswers;
  tr: Tr;
  locale: AppLocale;
}) {
  if (result.status === "recruitment") {
    return (
      <section className="card entry-result idea-result" aria-live="polite">
        <h2 className="auth-title">{tr("result.recruitment.title")}</h2>
        <p className="auth-copy">{tr("result.recruitment.body")}</p>
      </section>
    );
  }
  const f = formatters(locale, result.currency);
  const m = result.money;
  const c = result.currency;
  const s = result.survival;
  const countryName =
    new Intl.DisplayNames([locale], { type: "region" }).of(answers.country) ?? answers.country;

  const plan: Fig[] =
    m.status === "loses_per_sale"
      ? []
      : [
          { label: tr("result.fig.perSale"), value: f.unit(m.contribution_minor) },
          ...(m.at_plan && answers.customers_month !== null && !m.short_at_plan
            ? [
                {
                  label: tr("result.fig.revenue", { count: answers.customers_month }),
                  value: f.big(m.at_plan.revenue_minor),
                },
                { label: tr("result.fig.profit"), value: f.big(m.at_plan.profit_minor) },
                ...(m.at_plan.margin_bp === null
                  ? []
                  : [{ label: tr("result.fig.margin"), value: f.bp(m.at_plan.margin_bp) }]),
              ]
            : []),
          ...(m.cash
            ? [
                { label: tr("result.fig.left"), value: f.big(m.cash.start_minor) },
                ...(m.cash.runs_out_month === null
                  ? [
                      {
                        label: tr("result.fig.lowest"),
                        value: `${f.big(m.cash.lowest_minor)} · ${tr("result.fig.month", {
                          month: String(m.cash.lowest_month),
                        })}`,
                      },
                    ]
                  : []),
                {
                  label: tr("result.fig.covers"),
                  value:
                    m.cash.covers_costs_month === null
                      ? tr("result.fig.none")
                      : tr("result.fig.month", { month: String(m.cash.covers_costs_month) }),
                },
              ]
            : []),
        ];
  const survival: Fig[] =
    s.status === "shown"
      ? (
          [
            [1, s.y1],
            [3, s.y3],
            [5, s.y5],
          ] as const
        ).flatMap(([years, r]) =>
          r
            ? [{ label: tr("result.survival.after", { count: years }), value: f.pctOf(r.pct) }]
            : [],
        )
      : [];
  // Which way each number can move before the plan stops working.
  const limit = (l: Lever) =>
    tr(l.key === "customers" || l.key === "price" ? "result.room.atLeast" : "result.room.atMost", {
      to: leverValue(l, "breaking_point", f),
    });

  return (
    <section className="card entry-result idea-result" aria-live="polite">
      {m.status === "loses_per_sale" ? (
        <>
          <p className="entry-figure">
            {tr("result.losesPerSale", { amount: f.unit(m.contribution_minor) })}
          </p>
          <p className="idea-note">{tr("result.notVerdict")}</p>
        </>
      ) : (
        <>
          <p className="entry-figure">
            {tr("result.breakEven", { count: f.count(m.break_even_customers) })}
          </p>
          <p className="idea-note">{tr("result.notVerdict")}</p>
          {m.short_at_plan && m.at_plan && answers.customers_month !== null && (
            <>
              <p className="auth-copy">
                <b>
                  {tr("result.short", {
                    customers: f.count(answers.customers_month),
                    loss: f.big(-m.at_plan.profit_minor),
                  })}
                </b>
              </p>
              <ul className="idea-list">
                {m.levers.map((l) => (
                  <li key={l.key}>
                    {tr(`result.lever.${l.key}`, { to: leverValue(l, "breaking_point", f) })}
                  </li>
                ))}
              </ul>
            </>
          )}
          {m.cash && m.cash.runs_out_month !== null && (
            <p className="auth-copy">
              <b>
                {m.cash.runs_out_month === 0
                  ? tr("result.cash.dayOne", { shortfall: f.big(m.cash.shortfall_minor) })
                  : tr("result.cash.runsOut", {
                      month: String(m.cash.runs_out_month),
                      shortfall: f.big(m.cash.shortfall_minor),
                    })}
              </b>
            </p>
          )}
          <h3 className="idea-h">{tr("result.yours")}</h3>
          <Figures rows={plan} />

          {!m.short_at_plan && (
            <>
              <h3 className="idea-h">{tr("result.riskiest.title")}</h3>
              <p className="auth-copy">
                {m.riskiest_basis === "unknown"
                  ? tr("result.riskiest.unknown", { count: f.count(m.break_even_customers) })
                  : m.riskiest_basis === "above_sector" && result.per_person
                    ? tr("result.riskiest.above_sector", {
                        own: f.big(result.per_person.own),
                        bench: f.big(result.per_person.bench),
                        cell: result.per_person.cell.words,
                      })
                    : (() => {
                        const l = m.levers.find((x) => x.key === m.riskiest);
                        return l
                          ? tr(`result.riskiest.${l.key}`, {
                              room: f.bp(Math.abs(l.room_bp)),
                              to: leverValue(l, "breaking_point", f),
                            })
                          : null;
                      })()}
              </p>
              {m.levers.length > 0 && (
                <table className="idea-table">
                  <thead>
                    <tr>
                      <td />
                      <th scope="col">{tr("result.room.plan")}</th>
                      <th scope="col">{tr("result.room.limit")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.levers.map((l) => (
                      <tr key={l.key}>
                        <th scope="row">{tr(`result.room.${l.key}`)}</th>
                        <td>{leverValue(l, "stated", f)}</td>
                        <td>{limit(l)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </>
      )}

      <h3 className="idea-h">{tr("result.test.title")}</h3>
      {result.test ? (
        <TestP test={result.test} tr={tr} f={f} />
      ) : (
        <p className="auth-copy">{tr("result.test.none")}</p>
      )}

      <h3 className="idea-h">{tr("result.market")}</h3>
      {s.status === "shown" ? (
        survival.length > 0 && (
          <>
            <p className="auth-copy">
              {tr("result.survival.caption", { group: s.group, country: countryName })}
            </p>
            <Figures rows={survival} />
          </>
        )
      ) : (
        <p className="auth-copy">{tr(`result.survival.${s.why}`)}</p>
      )}
      <SectorTable margin={result.margin} perPerson={result.per_person} tr={tr} f={f} />
      <LocalP local={result.local} tr={tr} f={f} locale={locale} />

      <Fold>
        {m.status !== "loses_per_sale" && m.cash && (
          <p>
            {tr("result.cash.start", {
              capital: f.big(toMinor(answers.capital ?? 0, c)),
              startup: f.big(toMinor(answers.startup ?? 0, c)),
              left: f.big(m.cash.start_minor),
            })}{" "}
            {m.cash.runs_out_month === null &&
              tr("result.cash.holds", {
                month: String(m.cash.lowest_month),
                lowest: f.big(m.cash.lowest_minor),
              })}
          </p>
        )}
        {m.status !== "loses_per_sale" && !m.short_at_plan && m.riskiest_basis === "least_room" && (
          <p>{tr("result.riskiest.how")}</p>
        )}
        {result.test && <p>{tr("result.test.setNow")}</p>}
        {s.status === "shown" && (
          <p>
            {tr("result.survival.about")} {s.parent && `${tr("result.survival.parent")} `}
            {[s.y1, s.y3, s.y5].some((r) => r?.flag === "b") && `${tr("result.survival.break")} `}
            {tr("result.survival.source", {
              dataset: s.dataset,
              year: String(s.y5?.year ?? s.y3?.year ?? s.y1?.year ?? ""),
            })}
          </p>
        )}
        {s.status === "shown" && s.newer_y1 && (
          <p>
            {tr("result.survival.newer", {
              pct: f.pctOf(s.newer_y1.pct),
              year: String(s.newer_y1.year),
              dataset: "bd_size",
            })}
          </p>
        )}
        {result.margin && <SectorHow line={result.margin} kind="margin" tr={tr} f={f} />}
        {result.per_person && <SectorHow line={result.per_person} kind="perPerson" tr={tr} f={f} />}
        <LocalHow local={result.local} tr={tr} f={f} locale={locale} />
        <p>{tr("result.sources", { datasets: "bd_9bd_sz_cl_r2, sbs_sc_ovw" })}</p>
      </Fold>
    </section>
  );
}
