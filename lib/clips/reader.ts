// Who reads which file, and when. A file is claimed in the database, read in a
// folder of its own (./read, ./picture), its copies are sent to the store and
// only then is it ready and its upload deleted.
//
// It runs right after the answer that confirmed the file (`after` in the
// route), again whenever the editor asks for its files and one is still due,
// and on the render-footage sweep. Three tries; then the file is failed with a
// plain reason. A server without FFmpeg spends no try: the file waits.

import { promises as fs } from "node:fs";
import path from "node:path";
import { and, asc, eq, inArray, isNotNull, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../db";
import type { DbTx } from "../../db";
import {
  businessProfiles,
  clipFiles,
  clipFinishes,
  clipProjects,
  clipRemovals,
} from "../../db/schema";
import { ffmpegAvailable } from "../content/edit";
import { logSafeError } from "../core/log-safe";
import { UnreadableFile } from "./error";
import type { FileNote } from "./error";
import type { Facts, FileRow, Kept } from "./files";
import { clipPath, letGo } from "./files";
import { readPicture } from "./picture";
import { CutShort, partFile, readAudio, readVideo } from "./read";
import { GRANT_MS, KEEP_DAYS, READ_TRIES, STALE_READ_MS } from "./rules";
import type { ClipStore } from "./storage";
import { configuredClipStore } from "./storage";
import { ToolError, workFolder } from "./tools";

const MB = 1024 * 1024;

/** When to stop starting pieces. The function lives 300 seconds, and joining, checking and sending come after. */
const READ_BUDGET_MS = 170_000;

/** One reading at a time in one server: FFmpeg takes all it has. */
let busy = false;

/** Ready to be read, and not being read by anyone alive. */
const due = (now: Date) => {
  const dead = new Date(now.getTime() - STALE_READ_MS).toISOString();
  return and(
    isNotNull(clipFiles.url),
    or(
      eq(clipFiles.status, "uploaded"),
      and(eq(clipFiles.status, "reading"), lt(clipFiles.reading_at, dead)),
    ),
  );
};

/** Is anything of this project waiting to be read? The route asks before it starts a reading. */
export async function anythingDue(projectId: string, now = new Date()): Promise<boolean> {
  const [row] = await db
    .select({ id: clipFiles.id })
    .from(clipFiles)
    .where(and(eq(clipFiles.project_id, projectId), due(now)))
    .limit(1);
  return row !== undefined;
}

/** Takes the next file, or null. One at a time for a business, so one can't keep every server busy. */
async function claim(now: Date, profileId?: string): Promise<FileRow | null> {
  const other = alias(clipFiles, "other");
  const dead = new Date(now.getTime() - STALE_READ_MS).toISOString();
  // A try that died with its function was a try: after the last one, it is failed here.
  const spent = await db
    .select()
    .from(clipFiles)
    .where(
      and(
        due(now),
        sql`${clipFiles.tries} >= ${READ_TRIES}`,
        profileId ? eq(clipFiles.profile_id, profileId) : undefined,
      ),
    );
  if (spent.length > 0) {
    await db.transaction((tx) => letGo(tx, spent, { status: "failed", note: "stopped" }, now));
  }
  const next = db
    .select({ id: clipFiles.id })
    .from(clipFiles)
    .where(
      and(
        due(now),
        profileId ? eq(clipFiles.profile_id, profileId) : undefined,
        notExists(
          db
            .select({ one: sql`1` })
            .from(other)
            .where(
              and(
                eq(other.profile_id, clipFiles.profile_id),
                eq(other.status, "reading"),
                sql`${other.reading_at} >= ${dead}`,
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(clipFiles.uploaded_at))
    .limit(1)
    .for("update", { skipLocked: true });
  const [row] = await db
    .update(clipFiles)
    .set({
      status: "reading",
      reading_at: now.toISOString(),
      tries: sql`${clipFiles.tries} + 1`,
      note: null,
    })
    .where(sql`${clipFiles.id} = (${next})`)
    .returning();
  return row ?? null;
}

/** Only the one who claimed it may write to it: a file taken out meanwhile stays out. */
const mine = (row: FileRow) =>
  and(
    eq(clipFiles.id, row.id),
    eq(clipFiles.status, "reading"),
    eq(clipFiles.reading_at, row.reading_at!),
  );

type Sent = { pathname: string; url: string; bytes: number };

/** How long a copy on its way may belong to no row. A function lives five minutes. */
const UNCLAIMED_MS = 60 * 60_000;

/**
 * A copy is on the list to go BEFORE it is sent, and off it once a row has it
 * (`claimed`). So a server that dies in between leaves nothing nobody knows of.
 */
async function onTheWay(pathname: string): Promise<void> {
  await db
    .insert(clipRemovals)
    .values({ pathname, purge_after: new Date(Date.now() + UNCLAIMED_MS).toISOString() });
}
const claimed = (tx: DbTx, paths: readonly string[]) =>
  tx.delete(clipRemovals).where(inArray(clipRemovals.pathname, [...paths]));

/** No row will have them: they may go at once. */
async function forget(paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return;
  await db
    .update(clipRemovals)
    .set({ purge_after: sql`now()` })
    .where(inArray(clipRemovals.pathname, [...paths]));
}

export interface ReadOutcome {
  file_id: string;
  status: "ready" | "more" | "retrying" | "failed" | "gone";
}

async function readOne(row: FileRow, store: ClipStore, until: number): Promise<ReadOutcome> {
  const started = Date.now();
  const facts = row.facts as Facts;
  const sent: Sent[] = [];
  const paths: string[] = [];
  const dir = await workFolder("clip");
  const send = async (what: string, ext: string, file: string, type: string): Promise<Sent> => {
    const pathname = clipPath(row, what, ext);
    await onTheWay(pathname);
    paths.push(pathname);
    const { url, bytes } = await store.save(pathname, file, type);
    const s = { pathname, url, bytes };
    sent.push(s);
    return s;
  };
  const finish = async (status: ReadOutcome["status"], note?: string): Promise<ReadOutcome> => {
    console.log(
      JSON.stringify({
        event: "clip_read",
        profile_id: row.profile_id,
        account_id: await accountOf(row.profile_id),
        file_id: row.id,
        kind: row.kind,
        status,
        ...(note ? { note } : {}),
        tries: row.tries,
        bytes_in: row.bytes,
        bytes_out: sent.reduce((n, s) => n + s.bytes, 0),
        duration_ms: Date.now() - started,
      }),
    );
    return { file_id: row.id, status };
  };

  try {
    const source = path.join(dir, "source");
    await store.fetchTo(row.url!, source, (row.bytes ?? 0) + MB);

    let full: Sent;
    let small: Sent;
    let poster: Sent | null = null;
    let strip: Sent | null = null;
    let found: Facts;
    if (row.kind === "image") {
      const p = await readPicture(source, row.content_type, dir);
      full = await send("full", p.ext, p.full, p.type);
      small = await send("small", p.ext, p.small, p.type);
      poster = await send("poster", "jpg", p.poster, "image/jpeg");
      found = { w: p.w, h: p.h, ai: p.ai };
    } else if (row.kind === "audio") {
      const a = await readAudio({ file: source, type: row.content_type, dir });
      full = await send("full", "m4a", a.file, "audio/mp4");
      small = full;
      found = { seconds: a.sound.seconds, has_sound: a.sound.wave !== null, wave: a.sound.wave };
    } else {
      const kept = facts.parts ?? [];
      const done = kept.length / 2;
      for (const k of kept) {
        await store.fetchTo(k.url, partFile(dir, k.size, k.part), 200 * MB);
      }
      try {
        const v = await readVideo({ file: source, type: row.content_type, dir, done, until });
        full = await send("full", "mp4", v.files.full, "video/mp4");
        small = await send("small", "mp4", v.files.small, "video/mp4");
        strip = await send("strip", "jpg", v.files.strip, "image/jpeg");
        poster = await send("poster", "jpg", v.files.poster, "image/jpeg");
        found = {
          w: v.w,
          h: v.h,
          seconds: v.seconds,
          has_sound: v.sound !== null,
          wave: v.sound?.wave ?? null,
          move: v.move,
          strip: v.strip,
          ai: v.ai,
        };
      } catch (error) {
        if (!(error instanceof CutShort) || error.done <= done) throw error;
        // Not done, but further: what is done is kept, and the try isn't counted.
        const more: Kept[] = [];
        for (let part = done; part < error.done; part += 1) {
          for (const size of ["full", "small"] as const) {
            const s = await send(`part-${size}`, "mp4", partFile(dir, size, part), "video/mp4");
            more.push({ size, part, pathname: s.pathname, url: s.url });
          }
        }
        const further = await db.transaction(async (tx) => {
          const [still] = await tx
            .update(clipFiles)
            .set({
              status: "uploaded",
              tries: sql`${clipFiles.tries} - 1`,
              facts: { ...facts, parts: [...kept, ...more] } as Record<string, unknown>,
            })
            .where(mine(row))
            .returning({ id: clipFiles.id });
          if (still) await claimed(tx, paths);
          return still !== undefined;
        });
        if (!further) await forget(paths);
        return await finish(further ? "more" : "gone");
      }
    }

    const ready = await db.transaction(async (tx) => {
      const [done] = await tx
        .update(clipFiles)
        .set({
          status: "ready",
          url: null,
          full_pathname: full.pathname,
          full_url: full.url,
          full_bytes: full.bytes,
          small_pathname: small.pathname,
          small_url: small.url,
          small_bytes: small.bytes,
          strip_pathname: strip?.pathname ?? null,
          strip_url: strip?.url ?? null,
          strip_bytes: strip?.bytes ?? null,
          poster_pathname: poster?.pathname ?? null,
          poster_url: poster?.url ?? null,
          poster_bytes: poster?.bytes ?? null,
          facts: found as Record<string, unknown>,
          note: null,
          ready_at: new Date().toISOString(),
        })
        .where(mine(row))
        .returning({ id: clipFiles.id });
      if (!done) return false;
      await claimed(tx, paths);
      // The upload and the pieces go. The upload's path is looked at again when its grant has run out.
      const later = new Date(Date.parse(row.created_at) + 2 * GRANT_MS).toISOString();
      await tx
        .insert(clipRemovals)
        .values([
          { pathname: row.pathname, url: row.url, purge_after: later },
          ...(facts.parts ?? []).map((p) => ({ pathname: p.pathname, url: p.url })),
        ])
        .onConflictDoNothing();
      return true;
    });
    if (!ready) {
      await forget(paths);
      return await finish("gone");
    }
    // Both copies are checked and safe: the upload goes now. If the store is away, the queue has it.
    await store.del(row.url!).catch(() => undefined);
    return await finish("ready");
  } catch (error) {
    await forget(paths);
    const last = row.tries >= READ_TRIES;
    // FFmpeg refusing the same file three times is the file; anything else was us.
    const note: FileNote | null =
      error instanceof UnreadableFile
        ? error.note
        : last
          ? error instanceof ToolError && !error.timedOut
            ? "unreadable"
            : "stopped"
          : null;
    console.error(
      JSON.stringify({
        event: "clip_read_failed",
        profile_id: row.profile_id,
        account_id: await accountOf(row.profile_id),
        file_id: row.id,
        tries: row.tries,
        ...(error instanceof ToolError ? { said: error.said.slice(-300) } : {}),
        ...logSafeError(error),
      }),
    );
    if (note) {
      await db.transaction(async (tx) => {
        const [still] = await tx.select().from(clipFiles).where(mine(row)).for("update");
        if (still) await letGo(tx, [still], { status: "failed", note }, new Date());
      });
      return await finish("failed", note);
    }
    await db.update(clipFiles).set({ status: "uploaded" }).where(mine(row));
    return await finish("retrying");
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function accountOf(profileId: string): Promise<string | null> {
  const [p] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  return p?.account_id ?? null;
}

/**
 * Reads what is due, one after another, until `budgetMs` has passed: for one
 * business (the route) or for all (the sweep). Never throws for one bad file.
 */
export async function readDueClips(
  opts: {
    profileId?: string;
    store?: ClipStore | null;
    budgetMs?: number;
    now?: () => Date;
  } = {},
): Promise<ReadOutcome[]> {
  const store = opts.store === undefined ? configuredClipStore() : opts.store;
  const budget = opts.budgetMs ?? READ_BUDGET_MS;
  if (!ffmpegAvailable()) {
    // No try is spent: the file says it waits, and the next server with FFmpeg takes it.
    await db
      .update(clipFiles)
      .set({ note: "waiting" })
      .where(
        and(
          eq(clipFiles.status, "uploaded"),
          opts.profileId ? eq(clipFiles.profile_id, opts.profileId) : undefined,
        ),
      );
    return [];
  }
  if (!store || busy || budget < 40_000) return [];
  busy = true;
  const out: ReadOutcome[] = [];
  try {
    const until = Date.now() + budget;
    // Each file is taken at most three times in one run, and a run has an end.
    for (let turn = 0; turn < 50; turn += 1) {
      if (turn > 0 && until - Date.now() < 30_000) break;
      const row = await claim(opts.now?.() ?? new Date(), opts.profileId);
      if (!row) break;
      const done = await readOne(row, store, until);
      out.push(done);
      // It stopped because the time was up, or the store or the disk is in trouble: not again at once.
      if (done.status === "more" || done.status === "retrying") break;
    }
  } finally {
    busy = false;
  }
  return out;
}

/* ── the sweep ── */

/** Deletes the bytes whose row has gone, or let go of them. A failure leaves the line for the next run. */
export async function purgeClips(
  opts: { store?: ClipStore | null; now?: Date; most?: number } = {},
): Promise<{ deleted: number; left: number }> {
  const store = opts.store === undefined ? configuredClipStore() : opts.store;
  // The database's own clock: it wrote these lines, perhaps this very moment.
  const now = opts.now ? sql`${opts.now.toISOString()}::timestamptz` : sql`clock_timestamp()`;
  if (!store) return { deleted: 0, left: 0 };
  const lines = await db
    .select()
    .from(clipRemovals)
    .where(sql`${clipRemovals.purge_after} <= ${now}`)
    .orderBy(asc(clipRemovals.purge_after))
    .limit(opts.most ?? 500);
  let deleted = 0;
  for (const line of lines) {
    try {
      await store.del(line.url ?? line.pathname);
      await db.delete(clipRemovals).where(eq(clipRemovals.pathname, line.pathname));
      deleted += 1;
    } catch (error) {
      console.error(JSON.stringify({ event: "clip_removal_failed", ...logSafeError(error) }));
    }
  }
  return { deleted, left: lines.length - deleted };
}

/** Clips of a project nobody opened for KEEP_DAYS leave storage. The project and its edit stay. */
export async function releaseOldClips(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ file: clipFiles })
      .from(clipFiles)
      .innerJoin(clipProjects, eq(clipProjects.id, clipFiles.project_id))
      .where(
        and(lt(clipProjects.opened_at, before), sql`${clipFiles.status} IN ('uploaded', 'ready')`),
      )
      .limit(500)
      // Opened at this very moment: that project is left alone.
      .for("update", { skipLocked: true });
    await letGo(
      tx,
      rows.map((r) => r.file),
      { status: "released" },
      now,
    );
    return rows.length;
  });
}

/**
 * Grants that ran out and were never confirmed: something may lie at their
 * paths all the same, so those are queued to go. A file's row stays, out of the
 * library: a saved edit may name it, and the day's count is counted from it.
 */
export async function dropUnused(now = new Date()): Promise<void> {
  const before = new Date(now.getTime() - 2 * GRANT_MS).toISOString();
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(clipFiles)
      .where(and(eq(clipFiles.status, "issued"), lt(clipFiles.created_at, before)))
      .limit(500)
      .for("update", { skipLocked: true });
    if (rows.length === 0) return;
    await letGo(tx, rows, { status: "released" }, now);
    await tx
      .update(clipFiles)
      .set({ extra: sql`${clipFiles.extra} || '{"removed":true}'::jsonb` })
      .where(
        inArray(
          clipFiles.id,
          rows.map((r) => r.id),
        ),
      );
  });
  // A finished video being checked this minute is left to its checker.
  const dead = new Date(now.getTime() - STALE_READ_MS).toISOString();
  await db
    .delete(clipFinishes)
    .where(
      and(
        eq(clipFinishes.status, "issued"),
        lt(clipFinishes.created_at, before),
        or(isNull(clipFinishes.started_at), lt(clipFinishes.started_at, dead)),
      ),
    );
}

/** After an answer: what ran out or was let go leaves the store now, not at tomorrow's round. */
export async function tidyClips(opts: { store?: ClipStore | null } = {}): Promise<void> {
  await dropUnused();
  await purgeClips({ ...opts, most: 50 });
}

/** The daily round (render-footage's cron): let go, delete, then read what was cut short. */
export async function sweepClips(
  opts: { store?: ClipStore | null; budgetMs?: number } = {},
): Promise<{ released: number; deleted: number; read: number; failed: number; left: number }> {
  const store = opts.store === undefined ? configuredClipStore() : opts.store;
  const started = Date.now();
  const released = await releaseOldClips();
  await dropUnused();
  const { deleted } = await purgeClips({ store });
  const ran = await readDueClips({
    store,
    budgetMs: Math.max(0, (opts.budgetMs ?? READ_BUDGET_MS) - (Date.now() - started)),
  });
  const [waiting] = await db
    .select({ n: sql<string>`count(*)` })
    .from(clipFiles)
    .where(due(new Date()));
  return {
    released,
    deleted,
    read: ran.filter((r) => r.status === "ready").length,
    failed: ran.filter((r) => r.status === "failed").length,
    left: Number(waiting?.n ?? 0),
  };
}
