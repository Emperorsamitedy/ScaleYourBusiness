"use client";

// A sheet of the frame whose words come after the page
// (components/locale/Words.tsx). They are nearly always here by the time
// somebody presses anything; until they are, the sheet opens with its name and
// fills when they come. Not reached, it says so and can be asked again.

import { useEffect } from "react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { LateWords, useLaterWords } from "../locale/Words";
import { Retry } from "../sheet/Retry";
import { Sheet } from "../ui/Sheet";

/**
 * Asks for the later words while something that needs them is open, every time
 * it opens: they may be here in the language of before (a switch whose new
 * words did not come), and asking is nothing when the right ones are.
 */
export function useWantedWords(open: boolean) {
  const later = useLaterWords();
  const { want } = later;
  useEffect(() => {
    if (open) want();
  }, [open, want]);
  return later;
}

/** In place of what is waiting for its words: nothing, or that they could not be read. */
export function WordsNotRead() {
  const t = useTranslations("common");
  const { failed, want } = useLaterWords();
  if (!failed) return null;
  return (
    <div role="status">
      <p>{t("unreachable")}</p>
      <Retry onRetry={want} />
    </div>
  );
}

export function LaterSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { ready } = useWantedWords(true);
  if (ready) return <LateWords>{children}</LateWords>;
  return (
    <Sheet open onClose={onClose} title={title}>
      <WordsNotRead />
    </Sheet>
  );
}
