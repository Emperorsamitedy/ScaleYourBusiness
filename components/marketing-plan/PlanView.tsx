"use client";

// The plan on paper (TASKS-MARKETING M-1): six choices, one row each, then the
// four weeks. The choice is what stands out; what it rests on is one quiet
// line that opens the answer it came from. A part nobody has answered yet is
// the same row with one button. Every figure is the plan's own.

import Link from "next/link";
import type { ReactNode } from "react";
import type {
  Because,
  MarketingPlanBody,
  PieceJob,
  PlanChannel,
  PlanMoney,
  PlanPart,
  TestResult,
} from "../../lib/marketing/types";
import { dayMonth } from "../../lib/i18n/format";
import { Fold } from "../sheet/Fold";
import { SheetCard } from "../sheet/PageHead";
import { moneyText, num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { TestLine } from "./TestLine";
import type { PartRow } from "./view";
import {
  askHref,
  becauseHref,
  breakEvenText,
  figure,
  linesKey,
  partRows,
  planWeeks,
  shortened,
} from "./view";

/** How many reasons stand under a choice before the rest fold away. */
const REASONS_SHOWN = 2;
/** The longest their own words run in one line under the plan. */
const HOLDS_BACK_WORDS = 140;
const JOBS: readonly PieceJob[] = ["get_noticed", "build_trust", "ask_for_the_sale"];

function Reason({ of }: { of: Because }) {
  const { tr } = useTr("marketingPlan");
  const words = tr(`because.${of.say}`, of.values);
  const href = becauseHref(of);
  return href === null ? <>{words}</> : <Link href={href}>{words}</Link>;
}

function Reasons({ all }: { all: readonly Because[] }) {
  const line = (b: Because) => (
    <li key={`${b.kind}-${b.key}-${b.say}`}>
      <Reason of={b} />
    </li>
  );
  if (all.length === 0) return null;
  const rest = all.slice(REASONS_SHOWN);
  return (
    <>
      <ul className="mp-why">{all.slice(0, REASONS_SHOWN).map(line)}</ul>
      {rest.length > 0 && (
        <Fold label="why">
          <ul className="mp-why">{rest.map(line)}</ul>
        </Fold>
      )}
    </>
  );
}

/** Profit on a first order, what an ad must bring back, and the owner's own limit. */
function MoneyFigures({ of }: { of: PlanMoney }) {
  const { tr, locale } = useTr("marketingPlan");
  const rows: [string, string | null][] = [
    [
      "profit",
      of.profit_per_order &&
        moneyText(of.profit_per_order.amount_minor, of.profit_per_order.currency, locale),
    ],
    ["breakEven", breakEvenText(of, tr, locale)],
  ];
  return (
    <dl className="mp-figs">
      {rows.map(([key, value]) => (
        <div key={key}>
          <dt>{tr(`money.${key}`)}</dt>
          <dd>{value ?? tr("missing")}</dd>
        </div>
      ))}
      {of.ceiling && (
        <div>
          <dt>{tr("money.ceiling")}</dt>
          <dd>{moneyText(of.ceiling.amount_minor, of.ceiling.currency, locale)}</dd>
        </div>
      )}
    </dl>
  );
}

/** What the plan chose for a part, in bold, and what goes under it. */
function Chosen({
  part,
  body,
  result,
}: {
  part: PlanPart;
  body: MarketingPlanBody;
  result: TestResult | null;
}) {
  const { tr, locale } = useTr("marketingPlan");
  const said = (choice: ReactNode, more?: ReactNode) => (
    <>
      <p className="mp-choice">{choice}</p>
      {more}
    </>
  );
  const channel = (c: PlanChannel) => tr("channel", { name: c.name, count: c.per_week });
  switch (part) {
    case "goal":
      return body.goal && said(body.goal.value.text);
    case "audience": {
      const who = body.audience?.value;
      if (!who) return null;
      return said(
        who.near_km === null
          ? who.text
          : tr("near", { who: who.text, km: figure(who.near_km, locale) }),
      );
    }
    case "offer":
      return body.offer && said(tr(`way.${body.offer.value.way}`, { name: body.offer.value.name }));
    case "channels": {
      const c = body.channels?.value;
      if (!c) return null;
      return said(
        <>
          {channel(c.main)}
          {c.second && <span className="mp-second">{channel(c.second)}</span>}
        </>,
        c.leave.length > 0 && (
          <Fold summary={tr("leave", { count: c.leave.length })}>
            <ul className="mp-why">
              {c.leave.map((l) => (
                <li key={l.channel}>
                  <b>{l.name}</b> <Reason of={l.because} />
                </li>
              ))}
            </ul>
          </Fold>
        ),
      );
    }
    case "money": {
      const m = body.money?.value;
      if (!m) return null;
      return said(
        m.test_budget === null ? (
          tr("money.none")
        ) : (
          <>
            {tr("money.budget", {
              amount: moneyText(m.test_budget.amount_minor, m.test_budget.currency, locale),
            })}{" "}
            <span className="mp-lose">{tr("money.lose")}</span>
          </>
        ),
        <MoneyFigures of={m} />,
      );
    }
    case "test": {
      const x = body.test?.value;
      if (!x) return null;
      return said(
        tr(`test.what.${x.what}`, x.values),
        <>
          <TestLine test={x} result={result} />
          <p className="mp-line">
            {tr(linesKey(x), {
              measure: tr(`test.measure.${x.measure}`),
              pass: figure(x.pass_at_least, locale),
              stop: figure(x.stop_below, locale),
            })}{" "}
            {tr("weeks.read", { day: dayMonth(x.read_on, locale) })}
          </p>
        </>,
      );
    }
  }
}

function Row({
  row,
  body,
  result,
}: {
  row: PartRow;
  body: MarketingPlanBody;
  result: TestResult | null;
}) {
  const { tr } = useTr("marketingPlan");
  const name = tr(`part.${row.part}`);
  return (
    <li className="mp-row">
      <h3 className="mp-part">{name}</h3>
      <div className="mp-said">
        {row.state === "chosen" ? (
          <Chosen part={row.part} body={body} result={result} />
        ) : (
          <p className="mp-open">{tr(row.state === "missing" ? "missing" : "open")}</p>
        )}
        <Reasons all={row.because} />
      </div>
      {row.ask && (
        <Link
          className="mp-btn"
          href={askHref(row.ask)}
          aria-label={tr("answerFor", { part: name })}
        >
          {tr("answer")}
        </Link>
      )}
    </li>
  );
}

function Weeks({ body, staged }: { body: MarketingPlanBody; staged: boolean }) {
  const { tr, locale } = useTr("marketingPlan");
  const readOn = body.test?.value.read_on;
  // The funnel already shows the pieces of each stage: they are not counted out twice.
  const jobs = staged ? [] : JOBS.filter((j) => body.jobs[j] > 0);
  // Why they are shared out this way (M-8).
  const shared = body.funnel?.because ?? [];
  return (
    <SheetCard
      title={tr("weeks.title")}
      foot={
        jobs.length > 0 ? (
          <dl className="mp-jobs">
            {jobs.map((j) => (
              <div key={j}>
                <dt>{tr(`jobs.${j}`)}</dt>
                <dd>{tr("jobs.count", { count: body.jobs[j] })}</dd>
              </div>
            ))}
          </dl>
        ) : staged && shared.length > 0 ? (
          <Reasons all={shared} />
        ) : undefined
      }
    >
      <ol className="mp-weeks">
        {planWeeks(body).map((w) => (
          <li key={w.n} className={w.read ? "read" : undefined}>
            <b>{tr("weeks.week", { n: num(w.n, 0, locale) })}</b>
            <span>
              {tr("weeks.span", { from: dayMonth(w.from, locale), to: dayMonth(w.to, locale) })}
            </span>
            {w.read && readOn && (
              <span className="mp-read">{tr("weeks.read", { day: dayMonth(readOn, locale) })}</span>
            )}
          </li>
        ))}
      </ol>
    </SheetCard>
  );
}

export function PlanView({
  body,
  result = null,
  staged = false,
}: {
  body: MarketingPlanBody;
  result?: TestResult | null;
  /** The funnel stands above it. */
  staged?: boolean;
}) {
  const { tr } = useTr("marketingPlan");
  const holds = body.holds_back;
  return (
    <>
      <SheetCard
        foot={
          holds && (
            <Link
              className="mp-holds"
              href={becauseHref({ kind: "answer", key: holds.field_key })!}
            >
              {tr("holdsBack", { words: shortened(holds.text, HOLDS_BACK_WORDS) })}
            </Link>
          )
        }
      >
        <ul className="mp-rows">
          {partRows(body).map((r) => (
            <Row key={r.part} row={r} body={body} result={result} />
          ))}
        </ul>
      </SheetCard>
      <Weeks body={body} staged={staged} />
    </>
  );
}
