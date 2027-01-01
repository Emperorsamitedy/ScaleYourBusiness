// How far a running report is, from 0 to 100 (Levi's list of 30 December,
// point 1). Worked out from the step it is on and how long it has been
// there, never from a guess of the model's: each step has its own part of
// the line, the line slows down as it nears the end of that part, and only
// the next step beginning moves it past. So it never says a step is over
// before it is, and never stands at 100 while the report isn't there. Pure.

/** The steps, in order. The first and the last are quick; the model writes in the two between. */
export const REPORT_STEPS = ["reading", "findings", "recommendations", "writing"] as const;
export type ReportStep = (typeof REPORT_STEPS)[number];

/** A run still going, as the screens show it. */
export interface RunningReport {
  id: string;
  started_at: string;
  step: ReportStep;
  /** Whole percent, 0 to 99. */
  percent: number;
}

/**
 * No step takes this long: the function that writes a report is stopped
 * after five minutes (app/api/report/route.ts). A run that has stood still
 * for longer was cut off, and another may start.
 */
export const STOPPED_AFTER_MS = 6 * 60_000;

/** Each step's part of the line, and about how long it takes to be most of the way through it. */
const PART: Record<ReportStep, { from: number; to: number; seconds: number }> = {
  reading: { from: 0, to: 5, seconds: 4 },
  findings: { from: 5, to: 52, seconds: 60 },
  recommendations: { from: 52, to: 95, seconds: 60 },
  writing: { from: 95, to: 100, seconds: 10 },
};

export const isReportStep = (v: unknown): v is ReportStep =>
  (REPORT_STEPS as readonly unknown[]).includes(v);

/** Pure: how far a run is that has been on `step` since `stepAt`. */
export function percentOf(step: ReportStep, stepAt: string, now: Date): number {
  const { from, to, seconds } = PART[step];
  const began = Date.parse(stepAt);
  const inStep = Number.isNaN(began) ? 0 : Math.max(0, (now.getTime() - began) / 1000);
  const through = 1 - Math.exp(-inStep / seconds);
  return Math.min(to - 1, Math.floor(from + (to - from) * through));
}

/** Pure: a run that has stood on one step for longer than any step can take. */
export const stoodStill = (stepAt: string, now: Date): boolean =>
  now.getTime() - Date.parse(stepAt) > STOPPED_AFTER_MS;
