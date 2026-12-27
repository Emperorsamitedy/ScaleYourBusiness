"use client";

// Lex's face floats over the page on a phone, where there is no lane to keep
// for it, and it covered whatever ended a row there: a figure, a "Decline"
// (2026-12-27). So it steps aside while someone reads down and is back at the
// first move up, and at the page's end, where the page leaves it room. Only a
// phone's layout uses this (app/shell.css, `[data-aside]`).

import { useEffect, useState } from "react";

/** A finger's tremble is not a direction. */
const STEP = 8;

/**
 * Pure: whether the face is aside after a scroll from `from` to `to`, on a
 * page that scrolls as far as `end`. A move too small to mean anything
 * changes nothing.
 */
export function stepsAside(aside: boolean, from: number, to: number, end: number): boolean {
  if (to <= STEP || to >= end - STEP) return false;
  if (Math.abs(to - from) < STEP) return aside;
  return to > from;
}

export function useStepAside(): boolean {
  const [aside, setAside] = useState(false);
  useEffect(() => {
    let from = window.scrollY;
    const onScroll = () => {
      const to = window.scrollY;
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const at = from;
      setAside((was) => stepsAside(was, at, to, end));
      // A slow drag adds up: the start is kept until the move counts.
      if (Math.abs(to - at) >= STEP) from = to;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return aside;
}
