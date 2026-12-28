"use client";

// The figures of one screen: asks for them once and draws those the business
// has the history for. One that isn't ready says nothing here (the Charts
// screen lists what each still needs) and leaves its place to whatever the
// screen showed before. The page never waits for them: they are read after it
// has drawn, and where this browser has seen the figure ready before, its room
// is kept so that nothing jumps when it arrives.

import "../../app/graphs.css";
import "../../app/graphs-place.css";
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { figurePath, isFigureKey, type FigureKey } from "../../lib/graphs/kinds";
import type { AnyReady, FigureResult, NotYet } from "../../lib/graphs/model";
import { Skeleton } from "../ui/Skeleton";
import { FigureOf } from "./FigureOf";

export type Waits = NotYet & { key: FigureKey };
export interface FiguresRead {
  /** Null while they are being read. */
  figures: FigureResult[] | null;
  failed: false | "signed_out" | "error";
  /** Those asked for that were ready the last time this browser looked. */
  expected: readonly FigureKey[];
  again: () => void;
}

/** One request on its way for the same figures is shared: two places on a page, or two replies. */
const asking = new Map<string, Promise<FigureResult[] | "signed_out">>();
function ask(url: string): Promise<FigureResult[] | "signed_out"> {
  const going = asking.get(url);
  if (going) return going;
  const read = fetch(url, { cache: "no-store" })
    .then(async (r) => {
      if (r.status === 401) return "signed_out" as const;
      if (!r.ok) throw new Error(String(r.status));
      return ((await r.json()) as { figures: FigureResult[] }).figures;
    })
    .finally(() => asking.delete(url));
  asking.set(url, read);
  return read;
}

/** Only which figures were ready, never a figure: it decides how much room is kept. */
const SEEN = "scalex.figures.ready";
function seen(): string {
  try {
    return window.localStorage.getItem(SEEN) ?? "";
  } catch {
    return "";
  }
}
function remember(figures: readonly FigureResult[]) {
  try {
    const kept = new Set(seen().split(",").filter(isFigureKey));
    for (const f of figures) {
      if (f.status === "ready") kept.add(f.key);
      else kept.delete(f.key);
    }
    window.localStorage.setItem(SEEN, [...kept].join(","));
  } catch {
    /* storage blocked: no room is kept, and the figure takes its place when it comes */
  }
}
const never = () => () => {};

export function useFigures(keys: readonly FigureKey[], subject?: string | null): FiguresRead {
  const q = new URLSearchParams({ keys: keys.join(","), ...(subject ? { subject } : {}) });
  const url = `/api/graphs?${q}`;
  const [state, setState] = useState<{
    url: string;
    figures: FigureResult[] | null;
    failed: FiguresRead["failed"];
  }>({ url: "", figures: null, failed: false });
  const [turn, setTurn] = useState(0);
  const last = useSyncExternalStore(never, seen, () => "");
  useEffect(() => {
    let here = true;
    ask(url)
      .then((got) => {
        if (!here) return;
        if (got === "signed_out") return setState({ url, figures: null, failed: "signed_out" });
        remember(got);
        setState({ url, figures: got, failed: false });
      })
      .catch(() => {
        if (here) setState({ url, figures: null, failed: "error" });
      });
    return () => {
      here = false;
    };
  }, [url, turn]);
  const again = useCallback(() => {
    setState({ url: "", figures: null, failed: false });
    setTurn((n) => n + 1);
  }, []);
  const mine = state.url === url;
  const known = new Set(last.split(","));
  return {
    figures: mine ? state.figures : null,
    failed: mine && state.failed,
    expected: keys.filter((k) => known.has(k)),
    again,
  };
}

/** Pure: the ready ones, in the order asked. */
export const readyOf = (figures: readonly FigureResult[] | null): AnyReady[] =>
  (figures ?? []).filter((f): f is AnyReady => f.status === "ready");

/** Pure: whether this figure is drawn, or about to be: what it replaces steps aside. */
export function takesPlace(read: Omit<FiguresRead, "again">, key: FigureKey): boolean {
  if (read.failed) return false;
  if (read.figures === null) return read.expected.includes(key);
  return read.figures.some((f) => f.key === key && f.status === "ready");
}

/** "charts-cash": a figure's anchor on the Charts screen. */
export const figureAnchor = (key: FigureKey): string => figurePath(key).slice(1).replace("/", "-");

/** Where a figure will stand, while it is read. */
export function FigureHold() {
  return (
    <div className="figs-hold" aria-busy="true">
      <Skeleton lines={3} />
    </div>
  );
}

/** Their names say which product they are about; one that waits has none to say. */
const NAMES_ONE: readonly FigureKey[] = ["map", "price", "stock"];

/** One line: what a figure still needs, with the way to give it. */
export function Waiting({ f }: { f: Waits }) {
  const t = useTranslations("graphs");
  const say = t as unknown as (k: string, v?: Record<string, number | string>) => string;
  const name = say(NAMES_ONE.includes(f.key) ? `screen.short.${f.key}` : `${f.key}.name`);
  return (
    <p className="fig-wait">
      {/* Some languages set the name apart with a colon, so the sentence after it reads. */}
      <b>{say("common.wait", { name })}</b>{" "}
      {say(`${f.key}.notYet.${f.reason}`, { have: f.have ?? 0, need: f.need ?? 0 })}
      {f.href && (
        <>
          {" "}
          <Link href={f.href}>{say("common.give")}</Link>
        </>
      )}
    </p>
  );
}

/** The ready ones of a read, or the room for them. */
export function FigureList({
  read,
  className,
  instead = null,
}: {
  read: Omit<FiguresRead, "again">;
  className?: string | undefined;
  /** What stands here when none of them is ready. */
  instead?: ReactNode;
}) {
  const ready = readyOf(read.figures);
  const hold = read.figures === null && !read.failed ? read.expected : [];
  if (ready.length === 0 && hold.length === 0) return <>{instead}</>;
  return (
    <div className={className ? `figs ${className}` : "figs"}>
      {hold.map((k) => (
        <div key={k}>
          <FigureHold />
        </div>
      ))}
      {ready.map((m) => (
        <div key={m.key} className={`fig-at-${m.key}`}>
          <FigureOf m={m} />
        </div>
      ))}
    </div>
  );
}

export function Figures({
  keys,
  subject,
  className,
  instead,
}: {
  keys: readonly FigureKey[];
  subject?: string | null;
  className?: string;
  /** What stands here when none of them is ready. */
  instead?: ReactNode;
}) {
  const read = useFigures(keys, subject);
  return <FigureList read={read} className={className} instead={instead} />;
}
