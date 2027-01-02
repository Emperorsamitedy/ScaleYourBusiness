"use client";

// A plan's posts as a small calendar: each day once, beside it that day's
// posts. The same on the decision card, the plan's own page and Home.

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useAppLocale } from "../sheet/useTr";
import type { PlanDay } from "./queue-model";
import { dayParts } from "./queue-model";
import "../../app/plan-days.css";

export function PlanDays({ days }: { days: readonly PlanDay[] }) {
  const t = useTranslations("proposals");
  const locale = useAppLocale();
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const rest = days.reduce((n, d) => n + (d.shown ? 0 : d.lines.length), 0);
  return (
    <div className="pd">
      <dl>
        {days.map((d) => {
          const { first, join, second } = dayParts(d.day, locale);
          return (
            <div key={d.day} className="pd-day" hidden={!open && !d.shown}>
              <dt>
                <span>{first}</span>
                <span className="pd-join">{join}</span>
                <span>{second}</span>
              </dt>
              {d.lines.map((l, i) => (
                <dd key={i}>
                  {l.after}
                  {l.sub && <span className="pd-kind">{l.sub}</span>}
                </dd>
              ))}
            </div>
          );
        })}
      </dl>
      {rest > 0 && (
        <button
          ref={more}
          type="button"
          className="pd-more"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            // Closing takes the lines above away: the button stays in sight.
            if (open)
              requestAnimationFrame(() => more.current?.scrollIntoView({ block: "nearest" }));
          }}
        >
          {open ? t("change.showFewer") : t("change.showRest", { count: rest })}
        </button>
      )}
    </div>
  );
}
