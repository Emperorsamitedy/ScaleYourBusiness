// When a posting connection's figures were last read, and whether that read
// failed (TASKS-TEDI 159): what /connections says in its row. Each readback
// keeps its outcome in connector_syncs; the error itself stays there, for it
// is the platform's own English.

import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import { connectorSyncs } from "../../db/schema";

export interface LastReadback {
  /** The newest one that worked, also one that found no post to read. Null when none has. */
  last_read: string | null;
  last_read_failed: boolean;
}

export const NO_READBACK: LastReadback = { last_read: null, last_read_failed: false };

/** By connection id. The ids are the caller's own account's. */
export async function lastReadbacks(ids: readonly string[]): Promise<Map<string, LastReadback>> {
  if (ids.length === 0) return new Map();
  const newest = (ok: boolean) =>
    db
      .selectDistinctOn([connectorSyncs.connection_id], {
        id: connectorSyncs.connection_id,
        at: connectorSyncs.started_at,
        ok: connectorSyncs.ok,
      })
      .from(connectorSyncs)
      .where(
        and(
          inArray(connectorSyncs.connection_id, [...ids]),
          eq(connectorSyncs.kind, "readback"),
          ok ? eq(connectorSyncs.ok, true) : undefined,
        ),
      )
      .orderBy(connectorSyncs.connection_id, desc(connectorSyncs.started_at));
  const [last, good] = await Promise.all([newest(false), newest(true)]);
  return new Map(
    last.map((r) => [
      r.id,
      { last_read: good.find((g) => g.id === r.id)?.at ?? null, last_read_failed: !r.ok },
    ]),
  );
}
