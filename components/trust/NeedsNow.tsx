"use client";

// What needs them, one thing at a time, at the top of History (TASKS-TEDI
// 178): the same things the bell lists, each opened where it is answered. One
// that is answered is gone when they come back; "Next one" goes past one they
// would rather leave for later.

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { splitSummary } from "../proposals/card-model";
import { needSteps } from "../nav/attention";
import { useNavCounts } from "../nav/NavContext";

export function NeedsNow() {
  const t = useTranslations("history.needs");
  const bell = useTranslations("nav.bell");
  const steps = needSteps(useNavCounts());
  const [at, setAt] = useState(0);
  const step = steps[at % Math.max(steps.length, 1)];
  if (!step) return null;
  return (
    <section className="cs hi-needs" aria-labelledby="hi-needs-title">
      <div className="hi-needs-head">
        <h2 id="hi-needs-title">{bell("title")}</h2>
        {steps.length > 1 && (
          <span>{t("of", { at: (at % steps.length) + 1, total: steps.length })}</span>
        )}
      </div>
      <div className="hi-needs-one" aria-live="polite">
        <p className="hi-who">{t(`kind.${step.key}`)}</p>
        <p className="hi-what">
          {step.title === null
            ? bell(step.key, { count: step.count })
            : splitSummary(step.title).title}
        </p>
      </div>
      <div className="hi-needs-acts">
        <Link className="act solid" href={step.href}>
          {t("open")}
        </Link>
        {steps.length > 1 && (
          <button type="button" className="act" onClick={() => setAt((x) => x + 1)}>
            {t("next")}
          </button>
        )}
      </div>
    </section>
  );
}
