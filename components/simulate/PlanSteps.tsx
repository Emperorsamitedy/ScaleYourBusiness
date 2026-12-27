"use client";

// How to make and test a plan (TASKS-TEDI 70), at the top of the campaign
// simulator: the facts still missing for a full answer, each a link to where
// it is given, and the three steps one tap away.

import { Fragment } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import "../../app/grow.css";
import { listSep } from "../../lib/i18n/punctuation";
import type { SimInputs } from "../../lib/simulate/model";
import { SIM } from "../../lib/simulate/model";
import { Fold } from "../sheet/Fold";
import { num } from "../sheet/num";
import { useAppLocale } from "../sheet/useTr";
import { planGaps } from "./view";

const STEPS = ["s1", "s2", "s3"] as const;

export function PlanSteps({ inputs }: { inputs: SimInputs | null }) {
  const t = useTranslations("simulate.start");
  const locale = useAppLocale();
  const gaps = inputs ? planGaps(inputs) : [];
  const figures = {
    min: num(SIM.min_options, 0, locale),
    max: num(SIM.max_options, 0, locale),
    days: num(SIM.horizon_days, 0, locale),
  };
  return (
    <div className="gw-intro">
      {gaps.length > 0 && (
        <p className="gw-line">
          {t("missing")}{" "}
          {gaps.map((g, i) => (
            <Fragment key={g.key}>
              {i > 0 && listSep(locale)}
              <Link href={g.href}>{t(`fact.${g.key}`)}</Link>
            </Fragment>
          ))}
        </p>
      )}
      <Fold summary={t("heading")} className="on-desk">
        <ol>
          {STEPS.map((s) => (
            <li key={s}>{t(s, figures)}</li>
          ))}
        </ol>
      </Fold>
    </div>
  );
}
