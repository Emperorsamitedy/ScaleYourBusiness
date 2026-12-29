"use client";

// Where a connection stands, in a word (TASKS-TEDI 118). The green one slowly
// breathes from its middle: a transform only, so nothing beside it moves; it
// rests while it is off the screen, and for people who turned motion off
// (app/connections.css).

import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { AppLocale } from "../../lib/i18n/locales";
import { useCn } from "./useCn";
import { storedDay } from "./words";

export function LiveWord({ children }: { children: ReactNode }) {
  const word = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (word.current === null || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver((entries) =>
      setSeen(entries[entries.length - 1]?.isIntersecting === true),
    );
    watch.observe(word.current);
    return () => watch.disconnect();
  }, []);
  return (
    <span ref={word} className="word ok cn-live" data-seen={seen ? "yes" : undefined}>
      {children}
    </span>
  );
}

/** Under a permission's name: connected and since when, what is wrong with it, or not allowed yet. */
export function CardState({
  held,
  none,
  locale,
}: {
  held: { status: string; created_at: string } | null;
  /** What it says with nothing held, where that isn't "Not allowed yet". */
  none?: string | undefined;
  locale: AppLocale;
}) {
  const { t } = useCn("connections.write");
  const { t: tc } = useCn("connections.card");
  if (held === null) return <p className="cn-wp-state">{none ?? t("notGranted")}</p>;
  const word = t.has(`status.${held.status}`) ? t(`status.${held.status}`) : held.status;
  return (
    <p className="cn-wp-state">
      {held.status === "connected" ? (
        <LiveWord>{word}</LiveWord>
      ) : (
        <span className="word alarm cn-stopped">{word}</span>
      )}{" "}
      <span>{tc("since", { day: storedDay(held.created_at, locale) })}</span>
    </p>
  );
}
