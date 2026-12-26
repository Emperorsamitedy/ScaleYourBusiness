// The person's own files, question 14.1 (TASKS-TEDI 49).
//
// Two ways in, by environment (./store):
//   - production: the browser sends the file STRAIGHT to private storage (a
//     function takes no body over 4.5 MB). ScaleX grants each file first: the
//     signed-in person, their own business, a type it takes, that exact size,
//     a path it chose, for 30 minutes. Then it looks at what arrived: the size
//     and type the store reports, and the file's own first bytes. What isn't
//     what was granted is deleted
//   - development without the token: through the route to this machine's disk
//   - production without the token: refused, and the question says so
//
// A file is reached only through its row, and the row names one business. No
// address is ever handed out: a download is streamed through ScaleX after the
// same check. Nothing here reads a file for its figures. The answer to the
// question is the list of files, recorded like any other answer.

import { randomBytes } from "node:crypto";
import { and, asc, eq, isNotNull, isNull, like, lt, lte, or, sql } from "drizzle-orm";
import type { DbTx } from "../../db";
import { db } from "../../db";
import { fieldRecords, uploadedFileRemovals, uploadedFiles } from "../../db/schema";
import { mapBalanceHeader } from "../balance/import";
import { parseDelimited } from "../bookings/parse";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { logSafeError } from "../core/log-safe";
import { env } from "../env";
import { GAP_CONFIDENCE, ownerConfidence } from "../intake/basis";
import { runFieldValidation, writeField } from "../profile/field-store";
import { mapStockHeader } from "../stock/import";
import type { FileReader, SavedFile, UploadMode, UploadRefusal } from "./kinds";
import {
  UPLOAD_LIMITS,
  cleanFileName,
  contentMatches,
  extensionOf,
  fileIdsOf,
  refusalFor,
  uploadType,
} from "./kinds";
import type { PrivateFileStore } from "./store";
import { configuredFileStore } from "./store";

/** The field question 14.1 writes: { file_ids: [...] }. */
export const UPLOADS_KEY = "assets.uploads";
/** How long a grant to upload lives. */
export const UPLOAD_GRANT_MS = 30 * 60_000;
/** Paths deleted in one upkeep run. */
const PURGE_BATCH = 200;
/**
 * What one business may send and take back before the day's upkeep has seen
 * its files gone, over what it may keep: a grant taken back can still be used,
 * so it has to count somewhere, or there is no limit at all.
 */
export const REMOVED_LIMITS = {
  files: 3 * UPLOAD_LIMITS.files,
  bytes: 3 * UPLOAD_LIMITS.total_bytes,
} as const;

const STATUS: Readonly<Record<UploadRefusal, number>> = {
  type: 415,
  empty: 422,
  too_big: 413,
  content: 415,
  too_many: 409,
  no_room: 413,
  not_arrived: 409,
  expired: 410,
  wait: 429,
  off: 503,
  failed: 500,
};

/** A file that isn't taken: its code is worded on the screen (intake.files.why). */
export class UploadError extends Error {
  readonly code: UploadRefusal;
  readonly status: number;
  constructor(code: UploadRefusal) {
    super(`file refused: ${code}`);
    this.name = "UploadError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export function uploadMode(signedIn: boolean, store = configuredFileStore()): UploadMode {
  if (store === null) return "off";
  if (!signedIn) return "sign_in";
  return store.kind === "vercel_blob_private" ? "blob" : "direct";
}

type FileRow = typeof uploadedFiles.$inferSelect;

const view = (r: FileRow): SavedFile => ({
  id: r.id,
  name: r.name,
  bytes: r.bytes,
  reader: r.reader as FileReader | null,
});

/** The business's saved files, oldest first. */
export async function savedFiles(profileId: string): Promise<SavedFile[]> {
  const rows = await db
    .select()
    .from(uploadedFiles)
    .where(and(eq(uploadedFiles.profile_id, profileId), isNotNull(uploadedFiles.saved_at)))
    .orderBy(asc(uploadedFiles.created_at));
  return rows.map(view);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One file of this business; another business's is the same as none. */
async function ownFile(profileId: string, id: unknown): Promise<FileRow | null> {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const [row] = await db
    .select()
    .from(uploadedFiles)
    .where(and(eq(uploadedFiles.id, id), eq(uploadedFiles.profile_id, profileId)));
  return row ?? null;
}

/** One business's files change one at a time, until the transaction ends. */
const lockFiles = (tx: DbTx, profileId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`uploads:${profileId}`}))`);

/**
 * A row for a file about to come, once the name, the size and the room are
 * right. Counted under a lock on the business, so ten files sent at once
 * can't each find the same free place.
 */
async function reserve(profileId: string, name: unknown, bytes: unknown, now: Date) {
  const clean = cleanFileName(name);
  const size = typeof bytes === "number" && Number.isSafeInteger(bytes) ? bytes : 0;
  const refusal = refusalFor(clean, size);
  if (refusal !== null) throw new UploadError(refusal);
  const contentType = uploadType(clean) as string;
  return db.transaction(async (tx: DbTx) => {
    await lockFiles(tx, profileId);
    const since = new Date(now.getTime() - UPLOAD_GRANT_MS).toISOString();
    const held = await tx
      .select({ bytes: uploadedFiles.bytes })
      .from(uploadedFiles)
      .where(
        and(
          eq(uploadedFiles.profile_id, profileId),
          // One granted and never sent stops counting when its grant ends.
          or(isNotNull(uploadedFiles.saved_at), sql`${uploadedFiles.created_at} > ${since}`),
        ),
      );
    if (held.length >= UPLOAD_LIMITS.files) throw new UploadError("too_many");
    if (held.reduce((n, f) => n + f.bytes, size) > UPLOAD_LIMITS.total_bytes) {
      throw new UploadError("no_room");
    }
    const [removed] = await tx
      .select({
        files: sql<number>`count(*)::int`,
        bytes: sql<number>`coalesce(sum(${uploadedFileRemovals.bytes}), 0)::float8`,
      })
      .from(uploadedFileRemovals)
      .where(like(uploadedFileRemovals.pathname, `uploads/${profileId}/%`));
    if (
      (removed?.files ?? 0) >= REMOVED_LIMITS.files ||
      (removed?.bytes ?? 0) + size > REMOVED_LIMITS.bytes
    ) {
      throw new UploadError("wait");
    }
    const [row] = await tx
      .insert(uploadedFiles)
      .values({
        profile_id: profileId,
        pathname: `uploads/${profileId}/${randomBytes(16).toString("hex")}.${extensionOf(contentType)}`,
        name: clean,
        content_type: contentType,
        bytes: size,
        created_at: now.toISOString(),
      })
      .returning();
    return row!;
  });
}

export type MintUploadToken = (args: {
  pathname: string;
  contentType: string;
  bytes: number;
  validUntil: number;
}) => Promise<string>;

/** A client token good for one path, one type and one size in the private store. */
const mintUploadToken: MintUploadToken = async (a) => {
  const { generateClientTokenFromReadWriteToken } = await import("@vercel/blob/client");
  return generateClientTokenFromReadWriteToken({
    token: env.PRIVATE_BLOB_READ_WRITE_TOKEN,
    pathname: a.pathname,
    allowedContentTypes: [a.contentType],
    maximumSizeInBytes: a.bytes,
    validUntil: a.validUntil,
    addRandomSuffix: false,
    allowOverwrite: false,
  });
};

export interface UploadGrant {
  id: string;
  pathname: string;
  content_type: string;
  token: string;
}

/** Production, step one: may this file be sent? */
export async function grantUpload(args: {
  profileId: string;
  name: unknown;
  bytes: unknown;
  mint?: MintUploadToken;
  now?: Date;
}): Promise<UploadGrant> {
  const now = args.now ?? new Date();
  const row = await reserve(args.profileId, args.name, args.bytes, now);
  const token = await (args.mint ?? mintUploadToken)({
    pathname: row.pathname,
    contentType: row.content_type,
    bytes: row.bytes,
    validUntil: now.getTime() + UPLOAD_GRANT_MS,
  });
  return { id: row.id, pathname: row.pathname, content_type: row.content_type, token };
}

/** The start of a stored file, at most `max` bytes; the rest is not read. */
async function headOf(body: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const reader = body.getReader();
  const out = new Uint8Array(max);
  let n = 0;
  while (n < max) {
    const { done, value } = await reader.read();
    if (done) break;
    const part = value.subarray(0, max - n);
    out.set(part, n);
    n += part.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  return out.subarray(0, n);
}

/**
 * Pure: which screen already reads a spreadsheet like this one, from its
 * header row and those screens' own column maps. They ask for what a file
 * can't say (its currency, the day it was counted), so the file is not read
 * from here: the person is told where it can be.
 */
export function readerFor(contentType: string, head: Uint8Array): FileReader | null {
  if (contentType !== "text/csv") return null;
  const header = parseDelimited(new TextDecoder().decode(head).replace(/^\ufeff/, ""))[0] ?? [];
  const balance = mapBalanceHeader(header);
  if (balance.date !== -1 && balance.balance !== -1) return "bank_statement";
  const stock = mapStockHeader(header);
  return stock.on_hand !== -1 && (stock.item !== -1 || stock.sku !== -1) ? "stock" : null;
}

/** Keep the file its bytes prove to be what it says; anything else goes, bytes and row. */
async function settle(row: FileRow, store: PrivateFileStore, now: Date): Promise<SavedFile> {
  const stored = await store.open(row.pathname);
  if (stored === null) throw new UploadError("not_arrived");
  const head = await headOf(stored.body, UPLOAD_LIMITS.head_bytes);
  const asGranted =
    stored.bytes === row.bytes &&
    (stored.content_type === null || stored.content_type === row.content_type);
  if (!asGranted || !contentMatches(row.content_type, head)) {
    await removeFile(row.profile_id, row.id, store, now);
    throw new UploadError("content");
  }
  const [saved] = await db
    .update(uploadedFiles)
    .set({ saved_at: now.toISOString(), reader: readerFor(row.content_type, head) })
    .where(and(eq(uploadedFiles.id, row.id), isNull(uploadedFiles.saved_at)))
    .returning();
  if (saved) return view(saved);
  const again = await ownFile(row.profile_id, row.id);
  if (!again) throw new UploadError("not_arrived"); // removed meanwhile
  return view(again);
}

/** Production, step two: the browser says it was sent; the store and the bytes decide. */
export async function confirmUpload(args: {
  profileId: string;
  id: unknown;
  store: PrivateFileStore;
  now?: Date;
}): Promise<SavedFile> {
  const now = args.now ?? new Date();
  const row = await ownFile(args.profileId, args.id);
  if (!row) throw new UploadError("not_arrived");
  if (row.saved_at !== null) return view(row);
  if (Date.parse(row.created_at) + UPLOAD_GRANT_MS < now.getTime()) {
    throw new UploadError("expired");
  }
  return settle(row, args.store, now);
}

/** Development: the whole file through the route, held to the same rules. */
export async function saveDirect(args: {
  profileId: string;
  name: unknown;
  body: Uint8Array;
  store: PrivateFileStore;
  now?: Date;
}): Promise<SavedFile> {
  if (!args.store.put) throw new UploadError("failed");
  const now = args.now ?? new Date();
  const row = await reserve(args.profileId, args.name, args.body.byteLength, now);
  await args.store.put(row.pathname, args.body);
  return settle(row, args.store, now);
}

/** One of this business's files, to be handed to one of its own people. */
export async function openFile(profileId: string, id: unknown, store: PrivateFileStore) {
  const row = await ownFile(profileId, id);
  if (!row || row.saved_at === null) return null;
  const stored = await store.open(row.pathname);
  // Its type is the one checked when it was saved, not the one storage repeats.
  return stored && { ...stored, name: row.name, content_type: row.content_type };
}

/* ── the answer ── */

/** The question's answer: the files saved now, or null with none (that is a skip, not an answer). */
export async function filesAnswer(profileId: string): Promise<{ file_ids: string[] } | null> {
  const files = await savedFiles(profileId);
  return files.length === 0 ? null : { file_ids: files.map((f) => f.id) };
}

/**
 * The recorded answer follows its files: what is no longer saved leaves it,
 * and with none left the question is open again. True when it was written.
 */
async function answerFollows(tx: DbTx, profileId: string): Promise<boolean> {
  const [current] = await tx
    .select({ value: fieldRecords.value, status: fieldRecords.status })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, UPLOADS_KEY),
        isNull(fieldRecords.superseded_at),
      ),
    );
  const ids = current?.status === "answered" ? fileIdsOf(current.value) : null;
  if (ids === null) return false;
  const saved = await tx
    .select({ id: uploadedFiles.id })
    .from(uploadedFiles)
    .where(and(eq(uploadedFiles.profile_id, profileId), isNotNull(uploadedFiles.saved_at)));
  const there = new Set(saved.map((f) => f.id));
  const left = ids.filter((id) => typeof id === "string" && there.has(id));
  if (left.length === ids.length) return false;
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(UPLOADS_KEY),
      value: left.length > 0 ? { file_ids: left } : null,
      status: left.length > 0 ? "answered" : "unasked",
      confidence: left.length > 0 ? ownerConfidence("answered", "stated") : GAP_CONFIDENCE,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: "a file was removed",
    }),
    { tx },
  );
  return true;
}

/* ── going away ── */

/**
 * Delete these paths' bytes, and the line of each whose grant has run out.
 * The rest keep theirs: something could still be sent there. Bytes that
 * can't be deleted now stay queued for the upkeep.
 */
async function purge(
  paths: readonly { pathname: string }[],
  store: PrivateFileStore,
  now: Date,
): Promise<{ deleted: number; left: number }> {
  let deleted = 0;
  for (const { pathname } of paths) {
    try {
      await store.del(pathname);
      await db
        .delete(uploadedFileRemovals)
        .where(
          and(
            eq(uploadedFileRemovals.pathname, pathname),
            lte(uploadedFileRemovals.purge_after, now.toISOString()),
          ),
        );
      deleted += 1;
    } catch (error) {
      console.error(JSON.stringify({ event: "file_delete_failed", ...logSafeError(error) }));
    }
  }
  return { deleted, left: paths.length - deleted };
}

/**
 * The person takes a file back, saved or still on its way: its row and its
 * place in the answer go together, then its bytes. False: not theirs, or none.
 */
export async function removeFile(
  profileId: string,
  id: unknown,
  store: PrivateFileStore | null,
  now = new Date(),
): Promise<boolean> {
  const row = await ownFile(profileId, id);
  if (!row) return false;
  const gone = await db.transaction(async (tx: DbTx) => {
    await lockFiles(tx, profileId);
    const deleted = await tx
      .delete(uploadedFiles)
      .where(eq(uploadedFiles.id, row.id))
      .returning({ pathname: uploadedFiles.pathname });
    return { deleted, answered: await answerFollows(tx, profileId) };
  });
  if (gone.answered) await runFieldValidation(profileId, UPLOADS_KEY);
  if (store) await purge(gone.deleted, store, now);
  return gone.deleted.length > 0;
}

/**
 * The daily upkeep: files granted and never confirmed go, then every path
 * whose row is gone (a removed file, a deleted business) leaves storage, and
 * is looked at again the next day when something could still be sent there.
 */
export async function purgeFiles(
  store = configuredFileStore(),
  now = new Date(),
): Promise<{ deleted: number; left: number }> {
  await db.delete(uploadedFiles).where(
    and(
      isNull(uploadedFiles.saved_at),
      // Twice the grant: an upload that began at its last minute may still be landing.
      lt(uploadedFiles.created_at, new Date(now.getTime() - 2 * UPLOAD_GRANT_MS).toISOString()),
    ),
  );
  const queued = await db
    .select({ pathname: uploadedFileRemovals.pathname })
    .from(uploadedFileRemovals)
    .orderBy(asc(uploadedFileRemovals.queued_at))
    .limit(PURGE_BATCH);
  return store ? purge(queued, store, now) : { deleted: 0, left: queued.length };
}
