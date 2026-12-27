"use client";

// How a Grow tool works (2026-11-23), in one closed fold at the foot of its
// screen (2026-12-27, the owner: "the buttons or the small text should do the
// talking"): what the tool does in one line, its three steps, and whatever
// else the screen has to say about how it works. The words are the
// catalogue's (grow.tools.<tool>), the same line its row on Grow carries.

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Fold } from "../sheet/Fold";
import type { GrowTool } from "./grow-tools";
import "../../app/grow.css";

const STEPS = ["s1", "s2", "s3"] as const;

export function ToolIntro({ tool, children }: { tool: GrowTool; children?: ReactNode }) {
  const t = useTranslations("grow");
  return (
    <Fold className="on-desk gw-how">
      <p>{t(`tools.${tool}.line`)}</p>
      <ol>
        {STEPS.map((s) => (
          <li key={s}>{t(`tools.${tool}.${s}`)}</li>
        ))}
      </ol>
      {children}
    </Fold>
  );
}
