"use client";

// Getting started's "Connect your data": the platforms the owner's own answers
// name, and where each stands (TASKS-TEDI 140). One that can't be connected yet
// says so and isn't counted; one the owner doesn't need is put aside with a
// press, and taken back with another. Connecting one, or putting one right, is
// done on /connections: each has its own way there.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { WantedPlatform, WantedState } from "../../lib/connectors/wanted";
import { wantedDone } from "../../lib/connectors/wanted";

/** Each state in the words its row on /connections has, under "connections". */
const SAID: Readonly<Record<WantedState, string>> = {
  connected: "status.connected",
  needs_fixing: "status.needsFixing",
  to_connect: "status.notConnected",
  not_yet: "status.unavailable",
  not_needed: "need.said",
};

export function WantedList({
  platforms,
  places,
  mayChange,
}: {
  platforms: readonly WantedPlatform[];
  /** Where each is connected or put right, by its id (lib/connectors/named-tools placeOf). */
  places: Readonly<Record<string, string>>;
  /** Whether this person may connect, and say what the business needs. */
  mayChange: boolean;
}) {
  // Said as the list on /connections says it.
  const t = useTranslations("connections");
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
          {done ? t("panel.yoursDone") : t("panel.yoursCount", { connected, total })}
        </p>
      )}
      <ul className="gs-wanted-list">
        {platforms.map((p) => {
          const place = places[p.id];
          return (
            <li key={p.id} className={`gs-wanted-row is-${p.state}`}>
              <span className="gs-wanted-name">{p.label}</span>
              <span className="gs-wanted-state">{t(SAID[p.state] as "need.said")}</span>
              {mayChange && p.state !== "connected" && p.state !== "not_yet" && (
                <span className="gs-wanted-acts">
                  {place !== undefined && (
                    <Link className="gs-wanted-go" href={place}>
                      {t(p.state === "needs_fixing" ? "panel.fix" : "panel.connect")}
                      <span className="sr-only"> {p.label}</span>
                    </Link>
                  )}
                  {p.state !== "needs_fixing" && (
                    <button
                      type="button"
                      className="gs-wanted-act"
                      disabled={busy !== null}
                      onClick={() => void say(p.id, p.state === "not_needed")}
                    >
                      {t(p.state === "to_connect" ? "need.no" : "need.yes")}
                      <span className="sr-only"> {p.label}</span>
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {failed && (
        <p className="gs-wanted-failed" role="alert">
          {t("need.failed")}
        </p>
      )}
    </div>
  );
}
