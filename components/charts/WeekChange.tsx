"use client";

// What changed since last week (specs/chart-screens-v1.md, design 5): from
// the week before to last week in steps, green for what added, striped red
// for what took away, over the range of a usual week. It says which part
// moved, never why people came (lib/charts/week-change).

import { shortDate } from "../../lib/charts/model";
import type { WeekChange as Model, WeekPartKey } from "../../lib/charts/week-change";
import { whole } from "../home/format";
import { Fold } from "../sheet/Fold";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { Steps } from "./Steps";
import type { Step } from "./Steps";
import { Told } from "./Told";

const NEXT: Readonly<Record<WeekPartKey, string>> = {
  visits: "/plan",
  share: "/site",
  orders: "/plan",
  size: "/simulate?tab=pricing",
};

export function WeekChange({ model, source }: { model: Model; source: string }) {
  const { tr: t, locale } = useTr("charts.told");
  const money = (v: number) => whole(Math.abs(v), model.currency, locale);
  const change = model.now - model.before;
  const booked = model.counted === "bookings";
  const part = (key: WeekPartKey) => (booked && key === "orders" ? "bookings" : key);
  const flat = model.verdict === "usual" || model.verdict === "same";
  const main = model.because === null ? null : model.parts.find((p) => p.key === model.because)!;

  const title = flat
    ? t("week.usual", { amount: money(model.now) })
    : main === null
      ? t(change > 0 ? "week.up" : "week.down", { amount: money(change) })
      : t(change > 0 ? `week.upBy.${part(main.key)}` : `week.downBy.${part(main.key)}`, {
          amount: money(change),
          count: Math.abs(Math.round(main.is - main.was)),
        });
  let at = model.before;
  const steps: Step[] = [
    {
      key: "before",
      name: t("week.before"),
      from: 0,
      to: model.before,
      tone: "pale",
      fig: money(model.before),
      total: true,
    },
    ...model.parts.map((p): Step => {
      const from = at;
      at += p.amount;
      return {
        key: p.key,
        name: t(`week.part.${part(p.key)}`),
        from,
        to: at,
        tone: p.amount >= 0 ? "good" : "bad",
        fig: `${p.amount > 0 ? "+" : p.amount < 0 ? "−" : ""}${money(p.amount)}`,
      };
    }),
    {
      key: "now",
      name: t("week.last"),
      from: 0,
      to: model.now,
      tone: "ink",
      fig: money(model.now),
      total: true,
    },
  ];
  const worst = [...model.parts].sort((a, b) => a.amount - b.amount)[0];
  return (
    <Told
      name={t("week.name")}
      title={title}
      next={
        !flat && worst && worst.amount < 0
          ? { href: NEXT[worst.key], label: t(`week.next.${worst.key}`) }
          : null
      }
      source={
        <>
          {source} · {shortDate(model.from, locale)}–{shortDate(model.to, locale)}
          {model.usual &&
            ` · ${t("week.shaded", {
              low: money(model.usual.low),
              high: money(model.usual.high),
            })}`}
        </>
      }
    >
      <Steps steps={steps} usual={model.usual} />
      {model.parts.length > 0 && (
        <Fold label="why">
          <ul className="plain">
            {model.parts.map((p) => (
              <li key={p.key}>
                {t("week.wasIs", {
                  part: t(`week.part.${part(p.key)}`),
                  was:
                    p.key === "size"
                      ? whole(p.was, model.currency, locale)
                      : p.key === "share"
                        ? `${num(p.was * 100, 1, locale)}%`
                        : num(p.was, 0, locale),
                  is:
                    p.key === "size"
                      ? whole(p.is, model.currency, locale)
                      : p.key === "share"
                        ? `${num(p.is * 100, 1, locale)}%`
                        : num(p.is, 0, locale),
                })}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </Told>
  );
}
