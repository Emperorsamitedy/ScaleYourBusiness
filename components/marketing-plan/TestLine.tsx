"use client";

// The plan's test as one line (TASKS-MARKETING M-6): under the stop mark it
// stops, over the pass mark it worked, between them one thing is changed. Once
// it has been read, the result stands on the same line, so the number is seen
// against what was agreed before it started. The words under it say the same.

import type { CSSProperties } from "react";
import type { PlanTest, TestResult } from "../../lib/marketing/types";
import { useTr } from "../sheet/useTr";
import { figure, linesKey, testScale } from "./view";

const at = (percent: number) => ({ "--at": `${percent}%` }) as CSSProperties;

export function TestLine({ test, result }: { test: PlanTest; result: TestResult | null }) {
  const { tr, locale } = useTr("marketingPlan");
  const scale = testScale(test, result?.orders ?? null);
  const name = tr(`test.measure.${test.measure}`);
  return (
    <div
      className="mp-scale"
      role="img"
      aria-label={tr(linesKey(test), {
        measure: name,
        pass: figure(test.pass_at_least, locale),
        stop: figure(test.stop_below, locale),
      })}
    >
      <div
        className="mp-track"
        style={{ "--stop": `${scale.stop}%`, "--pass": `${scale.pass}%` } as CSSProperties}
      >
        {scale.result !== null && (
          <span className={`mp-mark ${result!.verdict}`} style={at(scale.result)}>
            <b>{figure(result!.orders!, locale)}</b>
          </span>
        )}
      </div>
      <div className={scale.near ? "mp-ticks near" : "mp-ticks"}>
        {scale.stop > 0 && <span style={at(scale.stop)}>{figure(test.stop_below, locale)}</span>}
        {scale.pass !== scale.stop && (
          <span style={at(scale.pass)}>{figure(test.pass_at_least, locale)}</span>
        )}
      </div>
    </div>
  );
}
