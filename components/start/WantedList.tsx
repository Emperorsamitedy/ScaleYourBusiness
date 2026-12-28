"use client";

// Getting started's "Connect your data": the platforms the owner's own answers
// name, and where each stands (TASKS-TEDI 140). One that can't be connected yet
// says so and isn't counted; one the owner doesn't need is put aside with a
// press, and taken back with another. Nothing is connected from here.

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { WantedPlatform } from "../../lib/connectors/wanted";
import { wantedDone } from "../../lib/connectors/wanted";

export function WantedList({
  platforms,
  mayChange,
}: {
  platforms: readonly WantedPlatform[];
  /** Whether this person may say what the business needs. */
  mayChange: boolean;
}) {
  const t = useTranslations("journey.wanted");
  // Said as the list on /connections says it.
  const tCn = useTranslations("connections");
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { connected, total, done } = wantedDone(platforms);

  const say = async (id: string, needed: boolean) => {
    setBusy(id);
    setFailed(false);
    try {
      const res = await fetch("/api/connections/wanted", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, needed }),
      });
      if (!res.ok) throw new Error("not kept");
      // The page reads it again: the count, the step's word and "Continue" follow it.
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="gs-wanted">
      {total > 0 && (
        <p className="gs-wanted-count" role="status">
          {done ? tCn("panel.yoursDone") : tCn("panel.yoursCount", { connected, total })}
        </p>
      )}
      <ul className="gs-wanted-list">
        {platforms.map((p) => (
          <li key={p.id} className={`gs-wanted-row is-${p.state}`}>
            <span className="gs-wanted-name">{p.label}</span>
            <span className="gs-wanted-state">
              {p.state === "not_needed" ? tCn("need.said") : t(p.state)}
            </span>
            {mayChange && (p.state === "to_connect" || p.state === "not_needed") && (
              <button
                type="button"
                className="gs-wanted-act"
                disabled={busy !== null}
                onClick={() => void say(p.id, p.state === "not_needed")}
              >
                {tCn(p.state === "to_connect" ? "need.no" : "need.yes")}
                <span className="sr-only"> {p.label}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {failed && (
        <p className="gs-wanted-failed" role="alert">
          {tCn("need.failed")}
        </p>
      )}
    </div>
  );
}
