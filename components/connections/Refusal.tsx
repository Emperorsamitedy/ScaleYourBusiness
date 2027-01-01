"use client";

// A refused connection, as an owner reads it (TASKS-TEDI 117): one sentence on
// what to do, one button to the step that does it, and what the platform said
// behind "Details". The cases are refusal-cases.ts's.

import type { ReactNode } from "react";
import { Fold } from "../sheet/Fold";
import type { FixPoint, FixStep } from "./fix";
import { refusedAt } from "./fix";
import { StepsView, useFixStep, useSteps } from "./ConnectSteps";
import type { ConnectId, OwnAppId } from "./openings";
import { permissionsIn, readCase, scopeFix, scopeRefusal } from "./refusal-cases";
import { useCn, useSaid } from "./useCn";

/** A permission's key in the catalogue: a dot in Google's addresses would read as a level there. */
export const PERM_KEY: Readonly<Record<string, string>> = {
  read_all_orders: "all_orders",
  "https://www.googleapis.com/auth/analytics.readonly": "analytics_readonly",
  "https://www.googleapis.com/auth/webmasters.readonly": "webmasters_readonly",
};

/** Permissions in plain words, with the platform's own name for each: it is what its list shows. */
export function Permissions({
  title,
  scopes,
}: {
  title: string | null;
  scopes: readonly string[];
}) {
  const { t } = useCn("connections.refusal");
  if (scopes.length === 0) return null;
  return (
    <>
      {title !== null && <p className="cn-refused-of">{title}</p>}
      <ul className="cn-refused-list">
        {scopes.map((s) => {
          const key = `perm.${Object.hasOwn(PERM_KEY, s) ? PERM_KEY[s] : s}`;
          return (
            <li key={s}>
              {t.has(key) && <span>{t(key)}</span>}
              <span className="cn-scope">{s}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Line({
  line,
  action,
  children = null,
}: {
  line: string;
  action: ReactNode;
  /** Behind "Details"; nothing when the line already says it all. */
  children?: ReactNode;
}) {
  const { t } = useCn("connections.refusal");
  return (
    <div className="cn-refused" role="alert">
      <p className="cn-error">{line}</p>
      {action}
      {children !== null && <Fold summary={t("details")}>{children}</Fold>}
    </div>
  );
}

/** The button to a step; nothing where no step puts it right. */
function ToStep({
  id,
  point,
  onStep,
}: {
  id: ConnectId | null;
  point: FixPoint | null;
  onStep: (step: FixStep) => void;
}) {
  const { t } = useCn();
  const { step, show } = useFixStep(id, point, onStep);
  if (step === null) return null;
  return (
    <button type="button" className="prop-btn" onClick={show}>
      {t("fix.show", { step: step.n })}
    </button>
  );
}

/** Why a connection could not be made, or stopped. */
export function Refusal({
  id,
  platform,
  text,
  status = null,
  point = refusedAt(text),
  onStep,
}: {
  id: ConnectId | null;
  platform: string;
  /** The server's sentence, or the stored last error, as it came. */
  text: string;
  /** How the connection stands, for a stored error; null while it is being made. */
  status?: string | null;
  point?: FixPoint | null;
  onStep: (step: FixStep) => void;
}) {
  const { t } = useCn("connections.refusal");
  const said = useSaid();
  const why = readCase(text, status);
  const action = <ToStep id={id} point={point} onStep={onStep} />;
  if (why === null) return <Line line={said(text)} action={action} />;
  const scopes = permissionsIn(text);
  return (
    <Line line={t(`read.${why}`, { platform })} action={action}>
      {scopes.length > 0 ? (
        <Permissions
          title={why === "lacks" ? t("lacks") : why === "over" ? t("over") : null}
          scopes={scopes}
        />
      ) : (
        <p>{said(text)}</p>
      )}
    </Line>
  );
}

/** The same for a connection that stands: its steps open under it. */
export function RefusalSteps({
  written = null,
  ...of
}: Omit<Parameters<typeof Refusal>[0], "onStep"> & {
  written?: ReactNode;
}) {
  const steps = useSteps();
  return (
    <>
      <Refusal {...of} onStep={steps.show} />
      {steps.open && of.id !== null && (
        <StepsView id={of.id} asked={steps.asked} written={written} />
      )}
    </>
  );
}

/** Why a permission to change something could not be given. */
export function WriteRefusal({
  id,
  platform,
  text,
  writes,
  onStep,
  facebook = null,
}: {
  id: OwnAppId;
  platform: string;
  text: string;
  /** What the consent may change. */
  writes: readonly string[];
  onStep: (step: FixStep) => void;
  /** Facebook's own sign-in was the way in: what to press instead of a step. */
  facebook?: { again: () => void; own: () => void } | null;
}) {
  const { t } = useCn("connections.refusal");
  const scopes = scopeRefusal(text, writes);
  if (scopes === null) return <Refusal id={id} platform={platform} text={text} onStep={onStep} />;
  const lists = (
    <>
      <Permissions title={t("lacks")} scopes={scopes.missing} />
      {/* The reading app keeps its own: nothing is to be taken off it. */}
      {scopes.why !== "reader" && <Permissions title={t("over")} scopes={scopes.extra} />}
    </>
  );
  if (facebook !== null) {
    // One Facebook login holds the same permissions for every card it is used on.
    const over = scopes.extra.length > 0;
    return (
      <Line
        line={t(over ? "facebook.extra" : "facebook.missing")}
        action={
          <button type="button" className="prop-btn" onClick={over ? facebook.own : facebook.again}>
            {t(over ? "facebook.own" : "facebook.again")}
          </button>
        }
      >
        {lists}
      </Line>
    );
  }
  const what = id === "own_app.shopify_write" ? "shop" : "key";
  return (
    <Line
      line={t(`${what}.${scopes.why}`)}
      action={<ToStep id={id} point={scopeFix(scopes.why)} onStep={onStep} />}
    >
      {lists}
    </Line>
  );
}
