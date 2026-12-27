"use client";

// The one button under a screen that could not be read (criterion 25,
// specs/screen-criteria-v1.md): it asks for the page again, which is what the
// sentence there used to tell the person to do by hand.

import { useTranslations } from "next-intl";

export function Retry({ onRetry }: { onRetry?: () => void }) {
  const t = useTranslations("home.failed");
  return (
    <p className="retry-line">
      <button type="button" className="act" onClick={onRetry ?? (() => window.location.reload())}>
        {t("retry")}
      </button>
    </p>
  );
}
