"use client";

// What a form still lacks, in one short line beside its button while the
// button is off: a button that can't be pressed says why. The caller names
// what is empty; nothing is drawn once everything is there.

import { useTranslations } from "next-intl";
import { intlTag } from "../../lib/i18n/locales";
import { useAppLocale } from "./useTr";
import "../../app/needs.css";

export type Need =
  | "amount"
  | "iban"
  | "reference"
  | "name"
  | "deal"
  | "who"
  | "file"
  | "agreed"
  | "email"
  | "address"
  | "item";

export function Needs({ of }: { of: readonly (Need | false)[] }) {
  const t = useTranslations("common.needs");
  const locale = useAppLocale();
  const missing = of.filter((n): n is Need => n !== false);
  if (missing.length === 0) return null;
  const list = new Intl.ListFormat(intlTag(locale), { type: "conjunction" }).format(
    missing.map((n) => t(n)),
  );
  return <span className="needs">{t("line", { list })}</span>;
}
