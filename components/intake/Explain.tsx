"use client";

// The "i" beside a question (TASKS-TEDI 40): press it and two or three short
// sentences say what is being asked, what counts and what doesn't. The words
// are the bank's own (a question's or a table field's help_text). It took the
// place of the "Why?" under the question: one control, one job.
//
// The words open under the question, so what was pressed stays where it was,
// and go away on a second press or Escape. The focus never moves.

import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import "../../app/explain.css";

/** Escape closes the words, unless it was pressed in a dialog they are not part of (Lex, open over the form). */
export function escapeCloses(
  e: Pick<KeyboardEvent, "key" | "isComposing" | "target">,
  root: Node | null,
): boolean {
  if (e.key !== "Escape" || e.isComposing) return false;
  const at = e.target as { closest?: (selector: string) => Element | null } | null;
  const dialog = at?.closest?.('[role="dialog"]') ?? null;
  return dialog === null || dialog.contains(root);
}

/**
 * While `open`, the first Escape calls `close` and no dialog around the words
 * hears it. It listens on the window: a sheet's own listener is on the
 * document and older (components/ui/overlay.ts), so there it would run first.
 */
export function useEscape(
  open: boolean,
  close: () => void,
  root: RefObject<HTMLElement | null>,
): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (!escapeCloses(e, root.current)) return;
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, root]);
}

/** As drawn: the question, its "i", and the words when they are open. */
export function ExplainView({
  id,
  text,
  label,
  open,
  onToggle,
  more,
  className,
  children,
}: {
  id: string;
  text: string;
  label: string;
  open: boolean;
  onToggle: () => void;
  /** A way on, under the words: where ScaleX already looked the answer up. */
  more?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={className ? `ask ${className}` : "ask"}>
      <div className="ask-row">
        {children}
        <button
          type="button"
          className="ask-i"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={onToggle}
        >
          <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
            <circle cx="10" cy="10" r="9" />
            <path d="M10 9v5.5M10 5.4v.2" />
          </svg>
        </button>
      </div>
      {open && (
        <p className="ask-text" id={id}>
          {text}
          {more}
        </p>
      )}
    </div>
  );
}

/** A question, or a table's field, with its "i"; without words for it, just the question. */
export function Explain({
  text,
  label,
  more,
  className,
  children,
}: {
  text: string | null | undefined;
  /** The button's name for a screen reader. */
  label: string;
  more?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);

  useEscape(open, () => setOpen(false), root);

  if (!text) return <>{children}</>;
  return (
    <div className="ask-root" ref={root}>
      <ExplainView
        id={id}
        text={text}
        label={label}
        open={open}
        onToggle={() => setOpen((o) => !o)}
        more={more}
        className={className}
      >
        {children}
      </ExplainView>
    </div>
  );
}
