// What every download route asks (TASKS-TEDI 129): which file the reader
// wants, and the name of the business it is for.

import { readCurrentField } from "../profile/field-store";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import type { DownloadFormat } from "./respond";
import { formatFrom } from "./respond";

/**
 * The file asked for with ?format=. An address without one is an old link:
 * it gives Excel. Null for a format ScaleX doesn't make.
 */
export function wantedFormat(params: URLSearchParams): DownloadFormat | null {
  const asked = params.get("format");
  return asked === null || asked === "" ? "xlsx" : formatFrom(asked);
}

/** The business as its people call it, or the words for one with no name yet. */
export async function businessOn(profileId: string, locale: AppLocale): Promise<string> {
  for (const key of ["identity.trading_name", "identity.business_name", "identity.legal_name"]) {
    const f = await readCurrentField<unknown>(profileId, key);
    if (!f || (f.status !== "answered" && f.status !== "inferred")) continue;
    if (typeof f.value === "string" && f.value.trim() !== "") return f.value.trim();
  }
  return trFor(locale, "common")("businessUnnamed");
}
