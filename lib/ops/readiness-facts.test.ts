// The database half of launch readiness, against this machine's database
// (migrated through the journal's newest entry and seeded, as the suite
// expects): the facts it reads, and the verdicts they produce.

import "dotenv/config";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../../db";
import { clipStoreMonths } from "../../db/schema";
import { countMonth, monthOf } from "../clips/month";
import journal from "../../db/migrations/meta/_journal.json";
import { BUNDLED_BANK_VERSION, bundledMigrations, readReadinessFacts } from "./readiness-facts";
import {
  EXECUTE_DUE_MARK,
  SOCIAL_READ_MARK,
  SOCIAL_SWEEP_MARK,
  clearMark,
  readMark,
  setMark,
} from "../core/marks";
import { teamTroubleOver, tellTeam } from "../posting-service/team";
import { launchReadiness } from "./readiness";

const known = { law_review: null, first_campaigns_waiting: 0 };

describe("readReadinessFacts — what the database says", () => {
  it("bundledMigrations is the journal this build carries, newest last", () => {
    const b = bundledMigrations();
    expect(b.count).toBe(journal.entries.length);
    expect(b.latest_tag).toBe(journal.entries[journal.entries.length - 1]!.tag);
    expect(
      bundledMigrations([
        { idx: 0, when: 1, tag: "0000_a" },
        { idx: 1, when: 2, tag: "0001_b" },
      ]),
    ).toEqual({ count: 2, latest_tag: "0001_b", latest_when: 2 });
    expect(() => bundledMigrations([])).toThrow(/empty/);
  });

  // Drizzle applies a migration only when its `when` is later than the last one
  // applied. Two branches merged out of that order leave one never applied, and
  // say nothing: the later one has to be generated again on the merged journal.
  it("every migration is later than the one before it, or it would be skipped in silence", () => {
    const skipped = (entries: readonly { idx: number; when: number; tag: string }[]) =>
      entries
        .filter((e, i) => {
          const last = entries[i - 1];
          return last !== undefined && (e.when <= last.when || e.idx <= last.idx);
        })
        .map((e) => e.tag);
    expect(skipped(journal.entries)).toEqual([]);
    expect(
      skipped([
        { idx: 135, when: 1798277517076, tag: "0135_first_live" },
        { idx: 136, when: 1798277481386, tag: "0136_only_renamed" },
      ]),
    ).toEqual(["0136_only_renamed"]);
  });

  it("a migrated, seeded database reads as all migrations applied and the bundled bank current", async () => {
    const facts = await readReadinessFacts(known);
    expect(facts.migrations).not.toBeNull();
    expect(facts.migrations!.latest_applied_at).toBe(facts.bundled_migrations.latest_when);
    expect(facts.migrations!.latest_applied_tag).toBe(facts.bundled_migrations.latest_tag);
    expect(facts.bank).toEqual({ seeded: BUNDLED_BANK_VERSION });

    const items = launchReadiness({}, facts).groups.find((g) => g.key === "database")!.items;
    expect(items.map((i) => i.status)).toEqual(["ready", "ready"]);
  });

  it("reads what the clips hold and what this month took of the file store", async () => {
    const before = (await readReadinessFacts(known)).clip_store!;
    expect(before.held).toBeGreaterThanOrEqual(0);
    await countMonth({ uploads: 3, bytes_out: 5_000 });
    try {
      const now = (await readReadinessFacts(known)).clip_store!;
      expect(now.uploads - before.uploads).toBeGreaterThanOrEqual(3);
      expect(now.bytes_out - before.bytes_out).toBeGreaterThanOrEqual(5_000);
    } finally {
      await db
        .update(clipStoreMonths)
        .set({
          uploads: sql`greatest(0, ${clipStoreMonths.uploads} - 3)`,
          bytes_out: sql`greatest(0, ${clipStoreMonths.bytes_out} - 5000)`,
        })
        .where(eq(clipStoreMonths.month, monthOf(new Date())));
    }
  });

  it("says when the posting run last ended, and what the posting service refused", async () => {
    const before = await readMark(EXECUTE_DUE_MARK);
    const now = new Date("2026-12-31T12:00:00Z");
    try {
      await clearMark(EXECUTE_DUE_MARK);
      await teamTroubleOver();
      expect(await readReadinessFacts(known, now)).toMatchObject({
        posting_run: { minutes_ago: null },
        posting_trouble: [],
      });
      await setMark(EXECUTE_DUE_MARK, new Date("2026-12-31T07:30:00Z"));
      await tellTeam(
        null,
        { status: 402, code: "payment_required" },
        new Date("2026-12-29T11:00:00Z"),
      );
      expect(await readReadinessFacts(known, now)).toMatchObject({
        posting_run: { minutes_ago: 270 },
        posting_trouble: [{ trouble: "billing", days_ago: 2 }],
      });
    } finally {
      await teamTroubleOver();
      await clearMark(EXECUTE_DUE_MARK);
      if (before) await setMark(EXECUTE_DUE_MARK, before);
    }
  });

  it("counts reading and answering through the posting service, and names nobody", async () => {
    const facts = await readReadinessFacts(known);
    expect(facts.social).not.toBeNull();
    for (const [key, n] of Object.entries(facts.social!)) {
      expect(n === null || (Number.isInteger(n) && n >= 0), key).toBe(true);
    }
  });

  it("says when each run on those accounts last ended, by its own mark", async () => {
    const marks = [SOCIAL_SWEEP_MARK, SOCIAL_READ_MARK] as const;
    const before = await Promise.all(marks.map((m) => readMark(m)));
    const now = new Date("2026-12-31T12:00:00Z");
    try {
      for (const m of marks) await clearMark(m);
      expect((await readReadinessFacts(known, now)).social).toMatchObject({
        sweep_minutes: null,
        read_minutes: null,
      });
      await setMark(SOCIAL_SWEEP_MARK, new Date("2026-12-31T11:20:00Z"));
      await setMark(SOCIAL_READ_MARK, new Date("2026-12-31T05:00:00Z"));
      expect((await readReadinessFacts(known, now)).social).toMatchObject({
        sweep_minutes: 40,
        read_minutes: 420,
      });
    } finally {
      for (const [i, m] of marks.entries()) {
        await clearMark(m);
        const was = before[i];
        if (was) await setMark(m, was);
      }
    }
  });

  it("the facts passed in are carried through untouched", async () => {
    const facts = await readReadinessFacts({
      law_review: { state: "stale", words: "It changed." },
      first_campaigns_waiting: 3,
    });
    expect(facts.law_review).toEqual({ state: "stale", words: "It changed." });
    expect(facts.first_campaigns_waiting).toBe(3);
  });
});
