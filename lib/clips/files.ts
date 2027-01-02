// The files of a project: granted, confirmed by asking the store what landed,
// shown to the editor, marked, and let go. Reading them is ./reader's work.
//
// Nothing is taken from the browser but a file's name, type and size, and those
// are checked again against what arrived. The path, and so the address, is
// ScaleX's own. Every question names the business: a file of another one is a
// file that isn't there.

import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { db } from "../../db";
import type { DbTx } from "../../db";
import { clipFiles, clipFinishes, clipProjects, clipRemovals } from "../../db/schema";
import { clipLabel } from "../content/footage";
import { RENDER_PREFIX } from "../content/media";
import { wellFormed } from "./document";
import { ClipError } from "./error";
import type { FileNote } from "./error";
import { assertMonth, countMonth } from "./month";
import { CLIP_LIMITS, GRANT_MS, SENT_TYPES, browserUploads, sentTypeOf, storeBytes } from "./rules";
import type { FileKind } from "./rules";
import type { ClipStore } from "./storage";
import { BLOB_URL } from "./storage";

export type FileRow = typeof clipFiles.$inferSelect;
export type ProjectRow = typeof clipProjects.$inferSelect;

/** One size of a piece of the picture that is already read, waiting in the store for the rest. */
export interface Kept {
  size: "full" | "small";
  part: number;
  pathname: string;
  url: string;
}

/** clip_files.facts: what was measured. */
export interface Facts {
  w?: number;
  h?: number;
  seconds?: number;
  has_sound?: boolean;
  wave?: number[] | null;
  move?: number[] | null;
  strip?: { n: number; step: number; tw: number; th: number };
  /** The file itself says a machine made it. Nobody can unset that. */
  ai?: boolean;
  parts?: Kept[];
}

/** clip_files.extra: what the person said about it. */
export interface Extra {
  bin?: string | null;
  tags?: string[];
  rating?: number;
  colour?: string | null;
  remark?: string | null;
  ai?: boolean;
  /** Taken out of the library: hidden, unless the document still names it after a step back. */
  removed?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** The project, if it is this business's. Anything else: there is no such project. */
export async function projectOf(
  profileId: string,
  projectId: unknown,
  tx: DbTx | typeof db = db,
): Promise<ProjectRow> {
  const [row] = isId(projectId)
    ? await tx
        .select()
        .from(clipProjects)
        .where(and(eq(clipProjects.id, projectId), eq(clipProjects.profile_id, profileId)))
    : [];
  if (!row) throw new ClipError("projectGone", 404);
  return row;
}

async function fileOf(project: ProjectRow, fileId: unknown): Promise<FileRow> {
  const [row] = isId(fileId)
    ? await db
        .select()
        .from(clipFiles)
        .where(and(eq(clipFiles.id, fileId), eq(clipFiles.project_id, project.id)))
    : [];
  if (!row || (row.extra as Extra).removed) throw new ClipError("fileGone", 404);
  return row;
}

/** renders/<business>/<project>/<what>-<32 hex>.<ext>: chosen here, unguessable. */
export function clipPath(
  p: { profile_id: string; project_id: string },
  what: string,
  ext: string,
): string {
  return `${RENDER_PREFIX}${p.profile_id}/${p.project_id}/${what}-${randomBytes(16).toString("hex")}.${ext}`;
}

/* ── what is held ── */

/**
 * A grant nobody confirmed still holds its room: its bytes may have landed. Twice
 * its life, then ./reader dropUnused lets it go.
 */
const MAY_LAND = sql`now() - make_interval(secs => ${(2 * GRANT_MS) / 1000})`;

/** What a file takes up: its copies, and its upload until that is deleted. */
const HELD = sql<string>`coalesce(sum(
  coalesce(${clipFiles.small_bytes}, 0)
  + CASE WHEN ${clipFiles.full_pathname} IS DISTINCT FROM ${clipFiles.small_pathname} THEN coalesce(${clipFiles.full_bytes}, 0) ELSE 0 END
  + coalesce(${clipFiles.strip_bytes}, 0) + coalesce(${clipFiles.poster_bytes}, 0)
  + CASE WHEN ${clipFiles.url} IS NOT NULL THEN coalesce(${clipFiles.bytes}, 0)
         WHEN ${clipFiles.status} = 'issued' AND ${clipFiles.created_at} > ${MAY_LAND} THEN ${clipFiles.declared_bytes}
         ELSE 0 END
), 0)`;

/** Bytes the editor holds: for one business, or for all of ScaleX. */
export async function heldBytes(
  profileId: string | null,
  tx: DbTx | typeof db = db,
): Promise<number> {
  const [files] = await tx
    .select({ n: HELD })
    .from(clipFiles)
    .where(profileId ? eq(clipFiles.profile_id, profileId) : undefined);
  const [made] = await tx
    .select({ n: sql<string>`coalesce(sum(${clipFinishes.bytes}), 0)` })
    .from(clipFinishes)
    .where(
      and(
        profileId ? eq(clipFinishes.profile_id, profileId) : undefined,
        or(
          isNotNull(clipFinishes.url),
          and(eq(clipFinishes.status, "issued"), gt(clipFinishes.created_at, MAY_LAND)),
        ),
      ),
    );
  return Number(files?.n ?? 0) + Number(made?.n ?? 0);
}

/** One count at a time for a business, and one for the whole store: two uploads at once can't both take the last room. */
export async function lockRoom(tx: DbTx, profileId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('clips:store'))`);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`clips:${profileId}`}))`);
}

/** Room for `bytes` more, for this business and in the whole store. Call it under lockRoom. */
export async function assertRoom(tx: DbTx, profileId: string, bytes: number): Promise<void> {
  const mine = await heldBytes(profileId, tx);
  if (mine + bytes > CLIP_LIMITS.business_bytes) {
    throw new ClipError("business", 409, { gb: CLIP_LIMITS.business_bytes / 1024 ** 3 });
  }
  const all = await heldBytes(null, tx);
  if (all + bytes > storeBytes()) {
    // For the team: every business is stopped until something is let go, or the room is raised.
    console.error(JSON.stringify({ event: "clips_store_full", held: all, max: storeBytes() }));
    throw new ClipError("storeFull", 503);
  }
}

/* ── in ── */

const MB = 1024 * 1024;

function wanted(args: { name: unknown; contentType: unknown; bytes: unknown }) {
  const type = sentTypeOf(args.contentType, args.name);
  const sent = type ? SENT_TYPES[type] : undefined;
  if (!type || !sent) throw new ClipError("type", 415);
  if (!Number.isSafeInteger(args.bytes) || (args.bytes as number) <= 0) {
    throw new ClipError("request", 422);
  }
  const bytes = args.bytes as number;
  const most = CLIP_LIMITS[sent.kind].bytes;
  if (bytes > most) throw new ClipError("fileSize", 413, { mb: most / MB });
  return { type, sent, bytes, most };
}

async function addRow(
  project: ProjectRow,
  w: ReturnType<typeof wanted>,
  args: { name: unknown; bin?: unknown; store: ClipStore; now: Date },
): Promise<FileRow> {
  const extra = args.bin === undefined ? {} : checkExtra({ bin: args.bin });
  return db.transaction(async (tx) => {
    await lockRoom(tx, project.profile_id);
    const since = new Date(args.now.getTime() - 86_400_000).toISOString();
    const grantedAfter = new Date(args.now.getTime() - GRANT_MS).toISOString();
    const [count] = await tx
      .select({
        here: sql<string>`count(*) FILTER (WHERE ${clipFiles.project_id} = ${project.id} AND
          (${clipFiles.status} IN ('uploaded', 'reading', 'ready') OR (${clipFiles.status} = 'issued' AND ${clipFiles.created_at} > ${grantedAfter})))`,
        today: sql<string>`count(*) FILTER (WHERE ${clipFiles.created_at} > ${since})`,
      })
      .from(clipFiles)
      .where(eq(clipFiles.profile_id, project.profile_id));
    if (Number(count?.here ?? 0) >= CLIP_LIMITS.files_per_project) {
      throw new ClipError("fileLimit", 409, { count: CLIP_LIMITS.files_per_project });
    }
    if (Number(count?.today ?? 0) >= CLIP_LIMITS.files_per_day) {
      throw new ClipError("daily", 429, { count: CLIP_LIMITS.files_per_day });
    }
    await assertRoom(tx, project.profile_id, w.bytes);
    await assertMonth(tx, args.now);
    if (args.store.mint) await countMonth({ uploads: browserUploads(w.bytes) }, args.now, tx);
    const [row] = await tx
      .insert(clipFiles)
      .values({
        project_id: project.id,
        profile_id: project.profile_id,
        kind: w.sent.kind,
        store: args.store.media.kind,
        pathname: clipPath(
          { profile_id: project.profile_id, project_id: project.id },
          "sent",
          w.sent.ext,
        ),
        content_type: w.type,
        declared_bytes: w.bytes,
        label: clipLabel(args.name),
        extra: extra as Record<string, unknown>,
        created_at: args.now.toISOString(),
      })
      .returning();
    return row!;
  });
}

export interface ClipGrant {
  file_id: string;
  pathname: string;
  token: string;
  content_type: string;
  max_bytes: number;
  valid_until: string;
}

/** Leave to send one file, straight to the store: one path, one type, one size, thirty minutes. */
export async function grantFile(args: {
  profileId: string;
  projectId: unknown;
  name: unknown;
  contentType: unknown;
  bytes: unknown;
  bin?: unknown;
  store: ClipStore;
  now?: Date;
}): Promise<ClipGrant> {
  const now = args.now ?? new Date();
  const project = await projectOf(args.profileId, args.projectId);
  if (!args.store.mint) throw new ClipError("throughScaleX", 409, {}, { direct: true });
  const w = wanted(args);
  const row = await addRow(project, w, { ...args, now });
  const validUntil = now.getTime() + GRANT_MS;
  const token = await args.store.mint({
    pathname: row.pathname,
    contentType: w.type,
    // No more than was counted against the room.
    maxBytes: w.bytes,
    validUntil,
  });
  return {
    file_id: row.id,
    pathname: row.pathname,
    token,
    content_type: w.type,
    max_bytes: w.bytes,
    valid_until: new Date(validUntil).toISOString(),
  };
}

/** What the store says landed, held against what was granted. Null: nothing has. */
export async function landedAt(
  store: ClipStore,
  want: { pathname: string; bytes: number; type: string },
): Promise<{ url: string; size: number } | null> {
  const landed = await store.head(want.pathname);
  if (!landed) return null;
  const ours = store.media.kind !== "vercel_blob" || BLOB_URL.test(landed.url);
  if (
    !ours ||
    !landed.url.endsWith(`/${want.pathname}`) ||
    // To the byte: a part of a file is not the file.
    landed.size !== want.bytes ||
    (landed.contentType !== "" && landed.contentType !== want.type)
  ) {
    throw new ClipError("notGranted", 422);
  }
  return { url: landed.url, size: landed.size };
}

/** The browser says it landed; the store is asked. Said twice, the same file comes back. */
export async function confirmFile(args: {
  profileId: string;
  projectId: unknown;
  fileId: unknown;
  store: ClipStore;
  now?: Date;
}): Promise<FileRow> {
  const now = args.now ?? new Date();
  const project = await projectOf(args.profileId, args.projectId);
  const row = await fileOf(project, args.fileId);
  if (row.status !== "issued") return row;
  if (Date.parse(row.created_at) + 2 * GRANT_MS < now.getTime())
    throw new ClipError("expired", 410);
  const landed = await landedAt(args.store, {
    pathname: row.pathname,
    bytes: row.declared_bytes,
    type: row.content_type,
  });
  if (!landed) throw new ClipError("notArrived", 409);
  const [done] = await db
    .update(clipFiles)
    .set({
      status: "uploaded",
      url: landed.url,
      bytes: landed.size,
      uploaded_at: now.toISOString(),
    })
    .where(and(eq(clipFiles.id, row.id), eq(clipFiles.status, "issued")))
    .returning();
  return done ?? fileOf(project, row.id);
}

/** A developer's machine, with no store to send to: through the route, onto the disk. */
export async function saveFile(args: {
  profileId: string;
  projectId: unknown;
  name: unknown;
  contentType: unknown;
  body: Uint8Array;
  bin?: unknown;
  store: ClipStore;
  now?: Date;
}): Promise<FileRow> {
  const now = args.now ?? new Date();
  const project = await projectOf(args.profileId, args.projectId);
  if (args.store.mint) throw new ClipError("throughScaleX", 409);
  const w = wanted({ ...args, bytes: args.body.byteLength });
  const row = await addRow(project, w, { ...args, now });
  await args.store.put(row.pathname, args.body, w.type);
  return confirmFile({ ...args, fileId: row.id, now });
}

/* ── marked ── */

const words = (v: unknown, most: number): string | null => {
  if (v === null) return null;
  // eslint-disable-next-line no-control-regex
  if (typeof v !== "string" || v.length > most || /[\u0000-\u0008\u000b-\u001f]/.test(v)) {
    throw new ClipError("request", 422);
  }
  return wellFormed(v).trim() || null;
};

/** Pure: what a person may say about a file, and nothing else. */
export function checkExtra(raw: unknown): Extra {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ClipError("request", 422);
  const out: Extra = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === "bin") out.bin = words(v, 60);
    else if (k === "note" || k === "remark") out.remark = words(v, 500);
    else if (k === "colour") out.colour = words(v, 20);
    else if (k === "tags") {
      if (!Array.isArray(v) || v.length > 30) throw new ClipError("request", 422);
      out.tags = v.map((t) => words(t, 40)).filter((t): t is string => t !== null);
    } else if (k === "rating") {
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 5) {
        throw new ClipError("request", 422);
      }
      out.rating = v as number;
    } else if (k === "ai") {
      if (typeof v !== "boolean") throw new ClipError("request", 422);
      out.ai = v;
    } else throw new ClipError("request", 422);
  }
  return out;
}

export async function setFile(args: {
  profileId: string;
  projectId: unknown;
  fileId: unknown;
  set: unknown;
}): Promise<FileRow> {
  const project = await projectOf(args.profileId, args.projectId);
  const row = await fileOf(project, args.fileId);
  if (!args.set || typeof args.set !== "object") throw new ClipError("request", 422);
  const { name, ...rest } = args.set as Record<string, unknown>;
  const extra = checkExtra(rest);
  if (name !== undefined && !words(name, 200)) throw new ClipError("request", 422);
  const [done] = await db
    .update(clipFiles)
    .set({
      extra: sql`${clipFiles.extra} || ${JSON.stringify(extra)}::jsonb`,
      ...(name !== undefined ? { label: clipLabel(name) } : {}),
    })
    .where(eq(clipFiles.id, row.id))
    .returning();
  return done!;
}

/* ── out ── */

/** Every path a row still holds, and when its bytes may go. */
function pathsOf(row: FileRow): (typeof clipRemovals.$inferInsert)[] {
  const out: (typeof clipRemovals.$inferInsert)[] = [];
  // A grant can't be taken back: the upload's path is looked at again once it has run out.
  const later = new Date(Date.parse(row.created_at) + 2 * GRANT_MS).toISOString();
  if (row.url || row.status === "issued") {
    out.push({ pathname: row.pathname, url: row.url, purge_after: later });
  }
  const copies: [string | null, string | null][] = [
    [row.small_pathname, row.small_url],
    [row.full_pathname, row.full_url],
    [row.strip_pathname, row.strip_url],
    [row.poster_pathname, row.poster_url],
  ];
  for (const [pathname, url] of copies) if (pathname) out.push({ pathname, url });
  for (const p of (row.facts as Facts).parts ?? []) out.push({ pathname: p.pathname, url: p.url });
  return [...new Map(out.map((o) => [o.pathname, o])).values()];
}

export const NO_COPIES = {
  url: null,
  small_pathname: null,
  small_url: null,
  small_bytes: null,
  full_pathname: null,
  full_url: null,
  full_bytes: null,
  strip_pathname: null,
  strip_url: null,
  strip_bytes: null,
  poster_pathname: null,
  poster_url: null,
  poster_bytes: null,
};

/** Lets the bytes of these rows go: queued for deletion and off the row, which stays as the record. */
export async function letGo(
  tx: DbTx,
  rows: readonly FileRow[],
  to: { status: "released" } | { status: "failed"; note: FileNote },
  now: Date,
): Promise<void> {
  for (const row of rows) {
    const paths = pathsOf(row);
    if (paths.length > 0) await tx.insert(clipRemovals).values(paths).onConflictDoNothing();
    await tx
      .update(clipFiles)
      .set({
        ...NO_COPIES,
        ...to,
        facts: sql`${clipFiles.facts} - 'parts'`,
        released_at: now.toISOString(),
      })
      .where(eq(clipFiles.id, row.id));
  }
}

/** The files a document names, asked of the database: `src` anywhere in it. */
export async function usedFiles(
  tx: DbTx | typeof db,
  projectId: string,
): Promise<ReadonlySet<string>> {
  const res = await tx.execute<{ src: string }>(
    sql`select distinct q #>> '{}' as src
        from ${clipProjects}, jsonb_path_query(${clipProjects.doc}, 'strict $.**.src') as q
        where ${clipProjects.id} = ${projectId}`,
  );
  return new Set(res.rows.map((r) => r.src));
}

/** Out of the library, if the timeline doesn't use it. Its bytes go; an older version may still name it. */
export async function removeFile(args: {
  profileId: string;
  projectId: unknown;
  fileId: unknown;
  now?: Date;
}): Promise<void> {
  const project = await projectOf(args.profileId, args.projectId);
  const { id } = await fileOf(project, args.fileId);
  await db.transaction(async (tx) => {
    // The project's row is held, so a save can't put the clip on the timeline in between.
    await tx.select().from(clipProjects).where(eq(clipProjects.id, project.id)).for("update");
    if ((await usedFiles(tx, project.id)).has(id)) throw new ClipError("fileInUse", 409);
    const [row] = await tx.select().from(clipFiles).where(eq(clipFiles.id, id)).for("update");
    if (!row) return;
    await letGo(tx, [row], { status: "released" }, args.now ?? new Date());
    await tx
      .update(clipFiles)
      .set({ extra: sql`${clipFiles.extra} || '{"removed":true}'::jsonb` })
      .where(eq(clipFiles.id, id));
  });
}

/* ── shown ── */

export interface FileView {
  id: string;
  kind: FileKind;
  status: FileRow["status"];
  name: string;
  /** Of the file as it was sent. */
  bytes: number;
  created_at: string;
  /** Why it failed or waits, as a code: the route says it in the reader's language. */
  note: FileNote | null;
  /** The person's own words about it. */
  remark: string | null;
  w: number | null;
  h: number | null;
  dur: number | null;
  fps: number | null;
  has_sound: boolean;
  small: string | null;
  full: string | null;
  strip: { url: string; n: number; step: number; tw: number; th: number } | null;
  wave: number[] | null;
  move: number[] | null;
  bin: string | null;
  tags: string[];
  rating: number;
  colour: string | null;
  /** What can be seen in it, once it has been looked at: nobody looks in this release. */
  shows: null;
  /** Made by AI: the file says so, or the person did. */
  ai: boolean;
  /** The file itself says so, so nobody can take it back. */
  ai_marked: boolean;
}

export type Copy = "small" | "full" | "strip" | "poster";

/** The address a browser reads a copy at. A local disk has none of its own, so ScaleX serves it. */
export function copyUrl(row: FileRow, copy: Copy): string | null {
  const url = row[`${copy}_url`];
  if (!url) return null;
  return row.store === "vercel_blob"
    ? url
    : `/api/clips/${row.project_id}/files/${row.id}?copy=${copy}`;
}

export function fileView(row: FileRow): FileView {
  const f = row.facts as Facts;
  const e = row.extra as Extra;
  const strip = copyUrl(row, "strip");
  return {
    id: row.id,
    kind: row.kind as FileKind,
    status: row.status,
    name: row.label,
    bytes: row.bytes ?? row.declared_bytes,
    created_at: row.created_at,
    note: (row.note as FileNote | null) ?? null,
    remark: e.remark ?? null,
    w: f.w ?? null,
    h: f.h ?? null,
    dur: f.seconds ?? null,
    fps: row.kind === "video" && f.seconds !== undefined ? 30 : null,
    has_sound: f.has_sound ?? false,
    small: copyUrl(row, "small"),
    full: copyUrl(row, "full"),
    strip: strip && f.strip ? { url: strip, ...f.strip } : null,
    wave: f.wave ?? null,
    move: f.move ?? null,
    bin: e.bin ?? null,
    tags: e.tags ?? [],
    rating: e.rating ?? 0,
    colour: e.colour ?? null,
    shows: null,
    ai: isMachineMade(row),
    ai_marked: f.ai === true,
  };
}

export const isMachineMade = (row: FileRow): boolean =>
  (row.facts as Facts).ai === true || (row.extra as Extra).ai === true;

/** An answer may weigh 4.5 MB, and the document beside the files up to 2: past this many peaks, the rest go without. */
const PEAKS_AN_ANSWER = 300_000;

/** A project's files, oldest first. One taken out is shown only while the document still names it. */
export async function listFiles(projectId: string, ids?: readonly string[]): Promise<FileView[]> {
  const rows = await db
    .select()
    .from(clipFiles)
    .where(
      and(
        eq(clipFiles.project_id, projectId),
        ids ? inArray(clipFiles.id, ids.filter(isId)) : undefined,
        // A grant nobody used isn't a file.
        or(ne(clipFiles.status, "issued"), gt(clipFiles.created_at, MAY_LAND)),
      ),
    )
    .orderBy(clipFiles.created_at, clipFiles.id);
  const used = rows.some((r) => (r.extra as Extra).removed)
    ? await usedFiles(db, projectId)
    : new Set<string>();
  let peaks = 0;
  return rows
    .filter((r) => !(r.extra as Extra).removed || used.has(r.id))
    .map((r) => {
      const v = fileView(r);
      peaks += v.wave?.length ?? 0;
      return peaks > PEAKS_AN_ANSWER ? { ...v, wave: null } : v;
    });
}

/** One copy's address in the store, for the route that serves a local disk. */
export async function storedCopy(
  profileId: string,
  projectId: unknown,
  fileId: unknown,
  copy: unknown,
): Promise<string> {
  const project = await projectOf(profileId, projectId);
  const row = await fileOf(project, fileId);
  const url =
    copy === "small" || copy === "full" || copy === "strip" || copy === "poster"
      ? row[`${copy}_url`]
      : null;
  if (!url) throw new ClipError("fileGone", 404);
  return url;
}

export type { FileKind };

/**
 * The editor says which copies it has just fetched. Only which: their sizes are
 * the ones on our own rows, and a file of another project counts for nothing.
 */
export async function countFetched(args: {
  profileId: string;
  projectId: unknown;
  got: unknown;
  now?: Date;
}): Promise<number> {
  const project = await projectOf(args.profileId, args.projectId);
  if (!Array.isArray(args.got) || args.got.length > 200) throw new ClipError("request", 422);
  const rows = await db.select().from(clipFiles).where(eq(clipFiles.project_id, project.id));
  const byId = new Map(rows.map((r) => [r.id, r]));
  let bytes = 0;
  for (const one of args.got as unknown[]) {
    const { file, copy } = (one ?? {}) as Record<string, unknown>;
    const row = typeof file === "string" ? byId.get(file) : undefined;
    if (!row) continue;
    bytes +=
      copy === "full"
        ? (row.full_bytes ?? 0)
        : (row.small_bytes ?? row.full_bytes ?? 0) +
          (row.strip_bytes ?? 0) +
          (row.poster_bytes ?? 0);
  }
  await countMonth({ bytes_out: bytes }, args.now);
  return bytes;
}
