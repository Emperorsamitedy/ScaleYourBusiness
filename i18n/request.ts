// next-intl's request configuration — L-1 (TASKS-LANGUAGES.md).
//
// No language in the URL: the locale comes from the language cookie,
// through the status gate (lib/i18n/server requestLocale), so every route
// keeps its address. The catalogue for that locale is the only one sent.
// Dates are formatted in UTC, as the hand-written formatters always were.

import { getRequestConfig } from "next-intl/server";
import { namedCatalogue } from "../lib/assistant/name";
import { requestAssistantName } from "../lib/assistant/name-store";
import { requestLocale } from "../lib/i18n/server";

export default getRequestConfig(async () => {
  const [locale, assistant] = await Promise.all([requestLocale(), requestAssistantName()]);
  return {
    locale,
    // The business's own name for Lex, in every sentence of this request (TASKS-TEDI 97).
    messages: namedCatalogue(
      (await import(`../messages/${locale}.json`)).default,
      assistant,
      locale,
    ),
    timeZone: "UTC",
  };
});
