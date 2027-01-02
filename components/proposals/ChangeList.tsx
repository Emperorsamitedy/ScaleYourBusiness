// The lines a yes changes, one under the other: on the decision's own page,
// in the narrow queue and wherever something new is written, ordered or paid
// (TASKS-TEDI, exact words). A change names both sides; something new has one.
// A plan's posts are drawn by day (PlanDays.tsx).

import { useTranslations } from "next-intl";
import { readsAsWords } from "./card-model";
import { PlanDays } from "./PlanDays";
import type { ChangeLine } from "./queue-model";
import { NOTHING_BEFORE, planDays } from "./queue-model";

export function ChangeList({ lines }: { lines: readonly ChangeLine[] }) {
  const t = useTranslations("proposals");
  const days = planDays(lines);
  if (days) return <PlanDays days={days} />;
  return (
    <dl className="q-mlines">
      {lines.map((l, i) => {
        const isNew = l.before === NOTHING_BEFORE;
        const key = `${i}:${l.line}`;
        // Sentences don't fit a right-aligned figure line: they stack, each
        // side named, so before and after can't run together.
        if (readsAsWords(l)) {
          return (
            <div key={key} className="q-mline q-mline-words">
              <dt>
                {l.line}
                {l.sub && <span className="q-line-sub">{l.sub}</span>}
              </dt>
              {isNew ? (
                <dd className="q-mline-new">
                  <span className="q-after">{l.after}</span>
                </dd>
              ) : (
                <>
                  <dd>
                    <span className="q-mline-side">{t("change.before")}</span>
                    <span className="q-before">{l.before}</span>
                  </dd>
                  <dd>
                    <span className="q-mline-side">{t("change.after")}</span>
                    <span className="q-after">{l.after}</span>
                  </dd>
                </>
              )}
            </div>
          );
        }
        return (
          <div key={key} className="q-mline">
            <dt>
              {l.line}
              {l.sub && isNew && <span className="q-line-sub">{l.sub}</span>}
            </dt>
            <dd className="fig">
              {!isNew && (
                <>
                  {l.before} <span aria-hidden="true">→</span>
                  <span className="sr-only"> {t("change.becomes")} </span>{" "}
                </>
              )}
              {l.after}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
