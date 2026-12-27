"use client";

// The two quiet hours on the Phone notifications card (TASKS-TEDI 80): two
// lists of whole hours, saved as soon as one is chosen. They are the whole
// business's, on its own clock, and only an owner may change them; anyone
// else reads them with the reason (lib/push/quiet-hours has the rule).

import { useId } from "react";
import { useTranslations } from "next-intl";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { QuietHours } from "../../lib/push/quiet-hours";
import { HOURS, hourText } from "../../lib/push/quiet-hours";

/** "Central European Time", "közép-európai idő": the zone in the reader's words. */
export function zoneText(zone: string, locale: AppLocale): string {
  try {
    const parts = new Intl.DateTimeFormat(intlTag(locale), {
      timeZone: zone,
      timeZoneName: "longGeneric",
    }).formatToParts(new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value ?? zone;
  } catch {
    return zone;
  }
}

/**
 * `unclear`: no answer came back, and the hours could not be read again.
 * `half`: not sent, because the other time has to change first.
 */
export type QuietSaved = "idle" | "saving" | "saved" | "half" | "failed" | "unclear";

export function QuietHoursForm({
  quiet,
  zone,
  locale,
  refusal,
  saved,
  error,
  onChange,
}: {
  quiet: QuietHours;
  /** Null while the business has none: the first phone will bring this browser's. */
  zone: string | null;
  locale: AppLocale;
  /** Why this person can't change them; null when they can. */
  refusal: string | null;
  saved: QuietSaved;
  error: string | null;
  onChange: (next: QuietHours) => void;
}) {
  const t = useTranslations("watch.alerts.quiet");
  const about = useId();
  const pick = (key: "from" | "until") => (
    <label>
      <span>{t(key)}</span>
      <select
        name={`quiet_${key}`}
        value={quiet[key]}
        disabled={refusal !== null}
        aria-describedby={about}
        onChange={(e) => onChange({ ...quiet, [key]: Number(e.target.value) })}
      >
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {hourText(h)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="wt-quiet">
      <div className="wt-quiet-row">
        {pick("from")}
        {pick("until")}
        <span className="wt-quiet-saved" role="status">
          {saved === "saving" && t("saving")}
          {saved === "saved" && t("saved")}
        </span>
      </div>
      {(saved === "half" || saved === "failed" || saved === "unclear") && (
        <p className="wt-why wt-quiet-failed" role="alert">
          {saved === "failed" ? t("failed", { error: error ?? "" }) : t(saved)}
        </p>
      )}
      <p className="wt-why" id={about}>
        {t("whose", {
          zone: zoneText(zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, locale),
        })}{" "}
        {t("same")}
      </p>
      {refusal && <p className="wt-why">{refusal}</p>}
    </div>
  );
}
