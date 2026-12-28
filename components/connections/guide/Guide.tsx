// A connection's steps (TASKS-MARKETING G-1, G-4). With an id and a result, and
// every step saying what to expect and what to press, it is a walk through the
// screens, one at a time (Walk.tsx). Otherwise the steps are numbered down the
// page, each with its words and, where it has a scene, its moving picture.

import "../../../app/connect-guide.css";
import { GuideClip } from "./GuideClip";
import { Walk } from "./Walk";
import { sceneLabel } from "./scene";
import type { DoneStep, GuideStep } from "./types";
import { isWalkStep } from "./steps";

export function Guide({
  steps,
  id,
  done,
}: {
  steps: readonly GuideStep[];
  /** The platform's id: the reader's place is kept under it. */
  id?: string;
  done?: DoneStep;
}) {
  if (steps.length === 0) return null;
  if (id !== undefined && done !== undefined && steps.every(isWalkStep)) {
    // The key starts a walk afresh when the same place shows another platform.
    return <Walk key={id} guide={{ id, steps, done }} />;
  }
  return (
    <div className="gd">
      <ol className="gd-steps">
        {steps.map((step, i) => (
          <li key={i}>
            <div className="gd-step">
              <div className="gd-words">
                {isWalkStep(step) ? (
                  <>
                    <p>{step.expect}</p>
                    <p>{step.do}</p>
                  </>
                ) : (
                  step.words
                )}
              </div>
              {step.scene ? (
                <GuideClip scene={step.scene} label={step.label ?? sceneLabel(step.scene)} />
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
