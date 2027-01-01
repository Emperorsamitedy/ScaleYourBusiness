"use client";

// What the report page knows about solving its findings (/api/report/solve):
// the ready-made ways, what is being solved, what they told ScaleX, and where
// each fact is changed. The ways are written once, the first time somebody
// who may answer the report opens it; the page reads on without them.

import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnerNote } from "../../lib/notes/keys";
import type { FindingWays, Solution } from "../../lib/solutions/types";
import type { Refusal } from "../notes/send";
import { send } from "../notes/send";

export interface Solving {
  /** Null while they are being thought of; the findings without any are absent. */
  ways: FindingWays[] | null;
  /** The ways could not be written: their own words still work. */
  waysFailed: boolean;
  solutions: Solution[];
  notes: OwnerNote[];
  /** A fact's key → where it is changed or answered. */
  change: Record<string, string>;
  /** Whether this person may pick, answer and start. */
  may: boolean;
  /** One step of a solution; null when it went through. */
  act: (body: Record<string, unknown>) => Promise<Refusal | null>;
  /** Keep, change or take back something they told ScaleX. */
  tell: (body: Record<string, unknown>) => Promise<Refusal | null>;
}

interface Read {
  ways: FindingWays[] | null;
  change: Record<string, string>;
  solutions: Solution[];
  notes: OwnerNote[];
}
const NOTHING: Read = { ways: null, change: {}, solutions: [], notes: [] };

/** Null until it has been read: the findings then show as they always did. */
export function useSolving(
  reportId: string | null,
  may: boolean,
  /** The bell and the menu list what waits. */
  onMoved: () => void,
): Solving | null {
  const [read, setRead] = useState<{ of: string; data: Read } | null>(null);
  const [waysFailed, setWaysFailed] = useState(false);
  const asked = useRef<string | null>(null);

  const load = useCallback(async (): Promise<Read | null> => {
    if (reportId === null) return null;
    try {
      const res = await fetch(`/api/report/solve?report=${reportId}`);
      if (!res.ok) return null;
      const data = { ...NOTHING, ...((await res.json()) as Partial<Read>) };
      setRead({ of: reportId, data });
      return data;
    } catch {
      return null;
    }
  }, [reportId]);

  useEffect(() => {
    if (reportId === null) return;
    void load().then(async (data) => {
      if (!data || data.ways !== null || !may || asked.current === reportId) return;
      asked.current = reportId;
      setWaysFailed(false);
      const got = await send<{ ways: FindingWays[] }>("/api/report/solve", {
        action: "ways",
        report_id: reportId,
      });
      if (!got.ok) return setWaysFailed(true);
      setRead((cur) =>
        cur?.of === reportId ? { ...cur, data: { ...cur.data, ways: got.data.ways } } : cur,
      );
    });
  }, [load, may, reportId]);

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      const got = await send<unknown>("/api/report/solve", body);
      // It moved on somewhere else (another tab, another person): show how it stands now.
      if (got.ok || got.why === "gone") await load();
      if (!got.ok) return got.why;
      onMoved();
      return null;
    },
    [load, onMoved],
  );

  const tell = useCallback(async (body: Record<string, unknown>) => {
    const got = await send<{ notes: OwnerNote[] }>("/api/notes", body);
    if (!got.ok) return got.why;
    const { notes } = got.data;
    setRead((cur) => (cur ? { ...cur, data: { ...cur.data, notes } } : cur));
    return null;
  }, []);

  if (read === null || read.of !== reportId) return null;
  return { ...read.data, waysFailed, may, act, tell };
}
