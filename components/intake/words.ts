// The intake's own words in the person's language — L-2 of
// TASKS-LANGUAGES.md. The catalogue is messages/<locale>.json, namespace
// "intake"; the pure wording helpers in ./record take a translator so they
// stay testable without React, and default to English from the same
// catalogue — so English has one source, and what the screen said before
// L-2 is what it still says (components/intake/record.test.ts).

import { useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import { englishAt, knowEnglish } from "@/lib/i18n/english";
import intakeError from "@/lib/i18n/english/intake.error.json";
import intakeTapeName from "@/lib/i18n/english/intake.tape.name.json";
import type { AppLocale } from "@/lib/i18n/locales";
import { isAppLocale } from "@/lib/i18n/locales";
import { englishTr } from "@/lib/i18n/tr";

/** A plain translator over the "intake" namespace: key → text. */
export type Tr = (key: string, values?: Record<string, string | number>) => string;

knowEnglish(intakeError, intakeTapeName);

/** English, from messages/en.json — the default every helper falls back to. */
export const EN_TR: Tr = englishTr("intake");

/** The refusal codes the catalogue words (intake.error.*): anything else falls back to a general line. */
export const INTAKE_ERROR_CODES: ReadonlySet<string> = new Set(
  Object.keys(englishAt("intake.error") ?? {}),
);

/**
 * The catalogue key of a fact's short name in the tape, "costs.<id>.cadence" →
 * "tape.name.costs.cadence"; null for a fact that has none.
 */
export function tapeNameKey(factKey: string): string | null {
  const segs = factKey.split(".").filter((s) => !/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(s));
  const [group = "", name = "list"] = segs;
  const known = englishAt(`intake.tape.name.${group}.${name}`) !== undefined;
  return segs.length <= 2 && known ? `tape.name.${group}.${name}` : null;
}

/**
 * The intake translator and locale for a client component. The translator is
 * the same function from one render to the next while the language stays
 * (see components/sheet/useTr.ts for why that matters).
 */
export function useIntakeWords(): { tr: Tr; locale: AppLocale } {
  const t = useTranslations("intake");
  const raw = useLocale();
  const tr = useCallback<Tr>(
    (key, values) =>
      (t as unknown as (k: string, v?: Record<string, string | number>) => string)(key, values),
    [t],
  );
  return { tr, locale: isAppLocale(raw) ? raw : "en" };
}
