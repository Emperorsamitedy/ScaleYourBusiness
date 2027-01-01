// "Details still missing": a figure typed in words ("two and a half
// grand"), read as the interview reads it (TASKS-TEDI 45) and handed back
// for its box, to be checked and saved on the next press.

import type { Filled } from "../intake/understand";
import { filledFrom, unclearKey, understand } from "../intake/understand";
import { isAppLocale } from "../../lib/i18n/locales";
import type { FillableField, FillableRow } from "./fill-table";

export type FillRead =
  | { kind: "filled"; filled: Filled }
  /** "Not sure": a gap the table already shows, so there is nothing to save. */
  | { kind: "unknown" }
  /** `say`: the line that tells them why (components/intake/understand unclearKey). */
  | { kind: "not_clear"; say: ReturnType<typeof unclearKey> };

export async function readFillWords(
  row: Pick<FillableRow, "question_id">,
  field: Pick<FillableField, "key" | "currency">,
  said: string,
  picked: string | null,
  locale: string,
): Promise<FillRead> {
  const reading = await understand(row.question_id, field.key, said);
  if (reading.kind === "unknown") return { kind: "unknown" };
  const filled = filledFrom(reading, said, {
    currency: picked ?? field.currency,
    locale: isAppLocale(locale) ? locale : "en",
  });
  return filled === null
    ? { kind: "not_clear", say: unclearKey(reading) }
    : { kind: "filled", filled };
}
