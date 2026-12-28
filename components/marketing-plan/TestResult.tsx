"use client";

// Reading the test (TASKS-MARKETING M-6). A connected account that counted
// every day has already answered; otherwise the owner is asked one number,
// once, with the days it is for. The result says what was agreed for it.

import { useId, useState } from "react";
import type { MarketingPlanView } from "../../lib/marketing/types";
import { shiftDays } from "../../lib/signals/holidays";
import { dayMonth } from "../../lib/i18n/format";
import { SheetCard } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import { figure, orderCount, resultKey } from "./view";

export function TestResultCard({
  plan,
  canDecide,
  busy,
  onResult,
}: {
  plan: MarketingPlanView;
  canDecide: boolean;
  busy: boolean;
  /** Null: the ad never ran. */
  onResult: (orders: number | null) => void;
}) {
  const { tr, locale } = useTr("marketingPlan");
  const field = useId();
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState(false);
  const test = plan.body.test?.value;
  if (!test) return null;
  if (plan.result) {
    const { orders, verdict, source } = plan.result;
    return (
      <SheetCard title={tr("result.title")}>
        <p className={`mp-choice mp-verdict ${verdict}`}>{tr(resultKey(test, plan.result))}</p>
        <p className="mp-line">
          {orders !== null && `${tr("result.orders", { count: orders })} `}
          {tr(`result.${source}`)}
        </p>
      </SheetCard>
    );
  }
  if (!plan.result_due || !canDecide) return null;
  const days = {
    from: dayMonth(plan.body.from, locale),
    to: dayMonth(shiftDays(test.read_on, -1), locale),
  };
  const send = () => {
    const orders = orderCount(typed);
    setWrong(orders === null);
    if (orders !== null) onResult(orders);
  };
  return (
    <SheetCard title={tr("result.title")}>
      <form
        className="mp-read-ask"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label htmlFor={field}>{tr(`result.ask.${test.what}`, days)}</label>
        <div className="mp-read-row">
          <input
            id={field}
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            aria-invalid={wrong}
            aria-describedby={wrong ? `${field}-wrong` : undefined}
            onChange={(e) => {
              setTyped(e.target.value);
              setWrong(false);
            }}
          />
          <button type="submit" className="mp-btn" disabled={busy}>
            {tr("result.save")}
          </button>
          {test.what === "one_ad" && (
            <button type="button" className="mp-btn" disabled={busy} onClick={() => onResult(null)}>
              {tr("result.notRun")}
            </button>
          )}
        </div>
        {wrong && (
          <p className="mp-line" id={`${field}-wrong`} role="alert">
            {tr("result.number", { example: figure(12, locale) })}
          </p>
        )}
      </form>
    </SheetCard>
  );
}
