"use client";

// A chart that says what it means (specs/chart-screens-v1.md, the owner on
// 2026-12-27: graphs "with context, not just some dry graph"). One sheet, in
// one order: the chart's name, small; one sentence with the figure in it; one
// line of why; the marks; one next step; where the figures come from.
//
// Green is money kept or earned, red is money lost or missing, and neither
// stands alone: a loss is also striped, signed and said in words.

import "../../app/told.css";
import { useId, type ReactNode } from "react";
import Link from "next/link";

export function Told({
  name,
  aside,
  title,
  why,
  next,
  source,
  className,
  busy,
  children,
}: {
  /** What the chart is, in two or three words. */
  name: ReactNode;
  /** A control for the chart, at the right of its name. */
  aside?: ReactNode;
  /** The meaning: one sentence, worked out by what draws the marks. */
  title: ReactNode;
  why?: ReactNode;
  next?: { href: string; label: ReactNode } | null;
  source?: ReactNode;
  className?: string;
  busy?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section
      className={`cs told${className ? ` ${className}` : ""}`}
      aria-labelledby={`${id}-t`}
      aria-busy={busy || undefined}
    >
      <header className="told-head">
        <p className="told-name">{name}</p>
        {aside}
      </header>
      <h3 className="told-means" id={`${id}-t`}>
        {title}
      </h3>
      {why && <p className="told-why">{why}</p>}
      {children}
      {next && (
        <p className="told-next">
          <Link href={next.href}>{next.label}</Link>
        </p>
      )}
      {source && <p className="told-src">{source}</p>}
    </section>
  );
}

/** The stripes of a loss, for a drawing: `fill={`url(#${id})`}`. */
export function LossStripes({ id }: { id: string }) {
  return (
    <pattern
      id={id}
      width="6"
      height="6"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width="6" height="6" className="told-stripe-bg" />
      <line x1="0" y1="0" x2="0" y2="6" className="told-stripe" />
    </pattern>
  );
}
