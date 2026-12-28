"use client";

// The first day's words in the reader's language: a printer for the
// sentences lib/home/first-day.ts chose.

import { useCallback } from "react";
import type { FirstDayText } from "../../lib/home/first-day";
import { sayFirstDay } from "../../lib/home/first-day-say";
import { useTr } from "../sheet/useTr";

export function useFirstDayWords(): (said: FirstDayText) => string {
  const { tr, locale } = useTr("home.firstDay");
  return useCallback((said) => sayFirstDay(said, { tr, locale }), [tr, locale]);
}
