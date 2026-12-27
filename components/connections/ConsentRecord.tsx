"use client";

// What a permission allows is read in the reader's language (useSaid, from
// `connectionsWords.said.consent`); the consent row's hash covers the
// registry's English (lib/execution/consent.ts). Outside English, that
// recorded wording stays one press away, so the person can see exactly what
// is kept.

import { Fold } from "../sheet/Fold";
import { useCn } from "./useCn";

export function ConsentRecord({ lines }: { lines: readonly string[] }) {
  const { t, locale } = useCn("connections.write");
  if (locale === "en" || lines.length === 0) return null;
  return (
    <Fold summary={t("onRecord")} className="cn-record">
      {lines.map((line) => (
        <p key={line} lang="en">
          {line}
        </p>
      ))}
    </Fold>
  );
}
