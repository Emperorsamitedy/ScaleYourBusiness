"use client";

// Grow · Your marketing plan (TASKS-MARKETING M-1). The head says the plan in
// one line and holds the one button: draw it up, or approve it. Approving
// sends, posts and spends nothing; the line beside the button says so. A person
// who can't decide sees the same plan and who can. The plan itself is PlanView.

import Link from "next/link";
import { useState } from "react";
import type { ReactNode } from "react";
import "../../app/marketing-plan.css";
import type { FunnelView } from "../../lib/marketing/funnel";
import type { MarketingPlanView } from "../../lib/marketing/types";
import { dayMonth } from "../../lib/i18n/format";
import { useRole } from "../auth/RoleContext";
import { ToolIntro } from "../grow/ToolIntro";
import { useRead } from "../home/useRead";
import { PageHead } from "../sheet/PageHead";
import { Retry } from "../sheet/Retry";
import { useTr } from "../sheet/useTr";
import { Skeleton } from "../ui/Skeleton";
import { FunnelFigure } from "./FunnelFigure";
import { PlanView } from "./PlanView";
import { TestResultCard } from "./TestResult";
import type { PlanAction } from "./view";
import { planActions, planState, planTitle } from "./view";

/** GET /api/marketing-plan. */
interface PlanRead {
  plan: MarketingPlanView | null;
  can_decide: boolean;
  /** M-8: the plan's stages, with what was counted at each; null when it couldn't be read. */
  funnel?: FunnelView | null;
}

const PLAN_URL = "/api/marketing-plan";

function Frame({
  title,
  aside,
  notes,
  children,
}: {
  title: ReactNode;
  aside?: ReactNode;
  notes?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main className="screen mp">
      <PageHead title={title} aside={aside}>
        {notes}
      </PageHead>
      {children}
    </main>
  );
}

/** A plan is decided under a person's name, so someone not signed in signs in first. */
function SignIn() {
  const { tr } = useTr("proposals.signedOut");
  return (
    <p className="mp-acts on-desk">
      <Link className="act" href="/login">
        {tr("signIn")}
      </Link>
    </p>
  );
}

/** The state's buttons; ending a plan is asked once more in the same place. */
function Actions({
  actions,
  again,
  draft,
  busy,
  onDo,
}: {
  actions: readonly PlanAction[];
  /** There is a plan already, so drawing one up is drawing it up again. */
  again: boolean;
  /** Nobody follows a draft yet, so putting it aside asks nothing twice. */
  draft: boolean;
  busy: boolean;
  onDo: (action: PlanAction) => void;
}) {
  const { tr } = useTr("marketingPlan");
  const [ending, setEnding] = useState(false);
  if (ending)
    return (
      <div className="mp-acts on-desk" role="group" aria-label={tr("act.endAsk")}>
        <span className="mp-ask">{tr("act.endAsk")}</span>
        <button type="button" className="act" disabled={busy} onClick={() => onDo("end")}>
          {tr("act.end")}
        </button>
        <button type="button" className="act" disabled={busy} onClick={() => setEnding(false)}>
          {tr("act.keep")}
        </button>
      </div>
    );
  return (
    <div className="mp-acts on-desk">
      {actions.map((a) => (
        <button
          key={a}
          type="button"
          className={a === "end" ? "act" : "act solid"}
          disabled={busy}
          onClick={() => (a === "end" && !draft ? setEnding(true) : onDo(a))}
        >
          {tr(
            a === "draw_up" && again
              ? "act.again"
              : a === "end" && draft
                ? "act.aside"
                : `act.${a}`,
          )}
        </button>
      ))}
    </div>
  );
}

export function PlanScreen() {
  const { tr, locale } = useTr("marketingPlan");
  const home = useTr("home.failed").tr;
  const [read, reload] = useRead<PlanRead>(PLAN_URL);
  const { access } = useRole();
  const signedOut = access?.signed_in === false;
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<"failed" | "viewer" | null>(null);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setRefused(null);
    try {
      const res = await fetch(PLAN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) setRefused(res.status === 403 ? "viewer" : "failed");
      // Read again either way: a refusal may mean someone else just decided.
      reload();
    } catch {
      setRefused("failed");
    } finally {
      setBusy(false);
    }
  };

  // The plan on the screen, so a yes never lands on one nobody has read.
  const act = (action: PlanAction, id: string | undefined) =>
    send(action === "draw_up" ? { action } : { action, id });

  if (read.state === "reading")
    return (
      <Frame title={tr("title")}>
        <div className="cs mp-wait" aria-busy="true">
          <Skeleton lines={8} />
        </div>
      </Frame>
    );
  if (read.state === "signed_out")
    return (
      <Frame title={tr("title")}>
        <SignIn />
      </Frame>
    );
  if (read.state === "failed")
    return (
      <Frame title={tr("title")}>
        <p className="mp-note">{home("text")}</p>
        <Retry onRetry={reload} />
      </Frame>
    );

  const { plan, can_decide } = read.data;
  const state = planState(plan);
  const shown = plan !== null && state !== "none" && state !== "ended" ? plan : null;
  const span = shown && {
    from: dayMonth(shown.body.from, locale),
    to: dayMonth(shown.body.to, locale),
  };
  return (
    <Frame
      title={
        shown
          ? planTitle(shown.body, tr, locale)
          : tr(state === "ended" ? "head.ended" : "head.none")
      }
      aside={
        signedOut && !can_decide ? (
          <SignIn />
        ) : (
          <Actions
            // A new state starts with its own buttons, never the last one's question.
            key={`${plan?.id ?? ""}-${state}`}
            actions={planActions(plan, can_decide)}
            again={shown !== null && state !== "over"}
            draft={state === "draft"}
            busy={busy}
            onDo={(a) => void act(a, plan?.id)}
          />
        )
      }
      notes={
        <>
          {shown && span && (
            <p>
              {shown.status === "approved" ? tr("status.approved", span) : tr("status.draft", span)}
            </p>
          )}
          {state === "none" && <p>{tr("empty")}</p>}
          {state === "over" && <p>{tr("over")}</p>}
          {state === "outdated" && <p className="mp-changed">{tr("outdated")}</p>}
          {state === "draft" && can_decide && <p>{tr("approveNote")}</p>}
          {!can_decide && !signedOut && <p>{tr("viewer")}</p>}
          {refused !== null && (refused === "failed" || can_decide) && (
            <p className="mp-changed" role="alert">
              {tr(refused)}
            </p>
          )}
        </>
      }
    >
      {shown && (
        <TestResultCard
          plan={shown}
          canDecide={can_decide}
          busy={busy}
          onResult={(orders) => void send({ action: "result", id: shown.id, orders })}
        />
      )}
      {shown && read.data.funnel && <FunnelFigure of={read.data.funnel} />}
      {shown && (
        <PlanView body={shown.body} result={shown.result} staged={Boolean(read.data.funnel)} />
      )}
      <ToolIntro tool="plan" />
    </Frame>
  );
}
