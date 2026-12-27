// The page head every owner screen opens with — the owner's instrument
// designs (2026-10-17): one Zilla Slab headline that states the screen's main
// fact as a sentence, an optional mono line or action on the right, and a rule
// beneath. The small line above it ("INSIGHTS · WATCHING") said what the lit
// tab and menu entry already say, so it is gone (TASKS-TEDI item 72): a kicker
// is only for what neither says, such as the way back from a page of Settings.
// Under the rule stand the pages of another place that go with this one, where
// it has any (RelatedLinks).

import type { ReactNode } from "react";
import { RelatedLinks } from "../nav/RelatedLinks";

export function PageHead({
  kicker,
  title,
  aside,
  children,
}: {
  /** Only what the lit tab and menu entry do not say. A business's own screens pass BusinessKicker. */
  kicker?: ReactNode;
  /** The screen's one display line. */
  title: ReactNode;
  /** Right-aligned mono context or a single action. */
  aside?: ReactNode;
  /** Optional lines under the title (mono notes, a live status). */
  children?: ReactNode;
}) {
  return (
    <>
      <header className="ph">
        <div className="ph-main">
          {kicker && <p className="ph-kicker">{kicker}</p>}
          <h1 className="ph-title">{title}</h1>
          {children && <div className="ph-notes">{children}</div>}
        </div>
        {aside && <div className="ph-aside">{aside}</div>}
      </header>
      <RelatedLinks />
    </>
  );
}

/** A paper card with the designs' header band: mono label, Zilla title, right-hand meta. */
export function SheetCard({
  label,
  title,
  meta,
  children,
  foot,
  className,
  id,
}: {
  label?: string;
  title?: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
  foot?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={`cs${className ? ` ${className}` : ""}`} id={id}>
      {(label || title || meta) && (
        <header className="cs-head">
          <div>
            {label && <p className="cs-label">{label}</p>}
            {title && <h2 className="cs-title">{title}</h2>}
          </div>
          {meta && <div className="cs-meta">{meta}</div>}
        </header>
      )}
      {children !== undefined && <div className="cs-body">{children}</div>}
      {foot && <footer className="cs-foot">{foot}</footer>}
    </section>
  );
}
