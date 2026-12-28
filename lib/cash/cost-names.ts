// What a cost the owner gave no name is called, in the reader's language: its
// category in the question bank's own words, else "A cost you haven't named". Server only: it
// holds every language's bank words, so the cash screen never imports it.

import de from "../../specs/question-bank-v1.de-DE.json";
import es from "../../specs/question-bank-v1.es-ES.json";
import fr from "../../specs/question-bank-v1.fr-FR.json";
import hu from "../../specs/question-bank-v1.hu-HU.json";
import ru from "../../specs/question-bank-v1.ru-RU.json";
import zh from "../../specs/question-bank-v1.zh-Hans.json";
import { englishLabel } from "../bank/english-labels";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import type { CashInputs } from "./model";

/** The bank's words for each cost category, per language (its overlays, L-2). */
const COST_CATEGORY: Readonly<Partial<Record<AppLocale, Readonly<Record<string, string>>>>> = {
  "de-DE": de.vocabularies.cost_category,
  "es-ES": es.vocabularies.cost_category,
  "fr-FR": fr.vocabularies.cost_category,
  "hu-HU": hu.vocabularies.cost_category,
  "ru-RU": ru.vocabularies.cost_category,
  "zh-Hans": zh.vocabularies.cost_category,
};

/** Undefined when the language has no words for it: the label is then left as it is. */
export function unnamedCostIn(category: string | null, locale: AppLocale): string | undefined {
  return category === null
    ? trFor(locale, "cashWords")("tight.unnamedCost")
    : COST_CATEGORY[locale]?.[category];
}

/** Pure: a cost's kind in the reader's language, English too: "Rent", "Payment fees". */
export function costKindIn(category: string, locale: AppLocale): string {
  const phrase = category.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return COST_CATEGORY[locale]?.[category] ?? englishLabel("cost_category", category) ?? phrase;
}

/** Pure: the forecast's inputs with each unnamed cost called what the reader calls it. */
export function costsNamedIn(inputs: CashInputs, locale: AppLocale): CashInputs {
  if (locale === "en") return inputs;
  return {
    ...inputs,
    costs: inputs.costs.map((c) =>
      c.unnamed ? { ...c, label: unnamedCostIn(c.category, locale) ?? c.label } : c,
    ),
  };
}
