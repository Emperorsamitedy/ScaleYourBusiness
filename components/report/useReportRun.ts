"use client";

// Follows the report being written from any screen (the bell, History): it
// starts from what the page was given, asks how far it is every few seconds
// while the tab is open to be seen, and says when it is there.

import { useEffect, useRef, useState } from "react";
import type { ReportRunState } from "../../app/api/report/run/route";
import type { RunningReport } from "../../lib/report/run-progress";

export const RUN_EVERY_MS = 4_000;

/** How far it is now; null when it couldn't be read (asked again at the next turn). */
export async function readRun(): Promise<ReportRunState | null> {
  try {
    const res = await fetch("/api/report/run", { cache: "no-store" });
    return res.ok ? ((await res.json()) as ReportRunState) : null;
  } catch {
    return null;
  }
}

/** The running report, "done" once it is there, or null when none is being written. */
export function useReportRun(given: RunningReport | null): RunningReport | "done" | null {
  const [run, setRun] = useState<RunningReport | "done" | null>(given);
  const latest = useRef(given);
  latest.current = given;
  const id = given?.id ?? null;
  // Only another run starts it over: the page's own later readings are older than these.
  useEffect(() => {
    if (id !== null) setRun(latest.current);
  }, [id]);
  const going = run !== null && run !== "done";
  useEffect(() => {
    if (!going) return;
    let alive = true;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void readRun().then((now) => {
        if (alive && now) setRun(now.running ?? (now.done ? "done" : null));
      });
    }, RUN_EVERY_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [going]);
  return run;
}
