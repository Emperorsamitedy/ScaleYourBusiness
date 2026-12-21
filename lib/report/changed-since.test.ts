// A report says when the facts under it have moved (audit 2026-12-20, S8).

import { describe, expect, it } from "vitest";
import { CHANGED_KEYS_SHOWN, changedSince } from "./service";

const SNAPSHOT_AT = "2026-12-11T18:12:00.000Z";

describe("S8 — the facts recorded after a report's snapshot", () => {
  it("counts a fact recorded after the snapshot, once per key", () => {
    const changed = changedSince(
      [
        { field_key: "identity.stage", recorded_at: "2026-12-20T09:00:00.000Z" },
        { field_key: "costs.abc.amount", recorded_at: "2026-12-14T10:00:00.000Z" },
        { field_key: "costs.abc.amount", recorded_at: "2026-12-15T10:00:00.000Z" },
      ],
      SNAPSHOT_AT,
    );
    expect(changed).toEqual({
      since: SNAPSHOT_AT,
      count: 2,
      keys: ["costs.abc.amount", "identity.stage"],
    });
  });

  it("a fact the report already read is not a change", () => {
    const changed = changedSince(
      [
        { field_key: "identity.stage", recorded_at: "2026-12-09T09:00:00.000Z" },
        { field_key: "legal.country", recorded_at: SNAPSHOT_AT },
      ],
      SNAPSHOT_AT,
    );
    expect(changed.count).toBe(0);
    expect(changed.keys).toEqual([]);
  });

  it("names at most the first keys, but counts them all", () => {
    const rows = Array.from({ length: CHANGED_KEYS_SHOWN + 5 }, (_, i) => ({
      field_key: `k.${String(i).padStart(2, "0")}`,
      recorded_at: "2026-12-20T00:00:00.000Z",
    }));
    const changed = changedSince(rows, SNAPSHOT_AT);
    expect(changed.count).toBe(CHANGED_KEYS_SHOWN + 5);
    expect(changed.keys).toHaveLength(CHANGED_KEYS_SHOWN);
  });
});
