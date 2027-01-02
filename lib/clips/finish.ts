// The finished video, made in the person's browser, taken into ScaleX.
//
// It is granted and confirmed like a clip, then opened here: an MP4 that isn't
// one, or that no platform would post, goes no further. Its tags are wiped, our
// label is written in, and it lands where every other video does
// (../content/media-item placeMedia): on the filming list or post the project
// was opened from, or on a new draft. Nothing is approved and nothing is
// posted: the publish proposal, if one can be made, is the next yes.

import { promises as fs } from "node:fs";
import path from "node:path";
import { and, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  clipFiles,
  clipFinishes,
  clipProjects,
  clipRemovals,
  clipVersions,
  contentItems,
  labellingRecords,
} from "../../db/schema";
import { mediaDisclosureLabel } from "../content/disclosure";
import { ffmpegAvailable } from "../content/edit";
import type { MediaSource } from "../content/media-item";
import { mediaOf, mediaTargetRefusal, originOf, placeMedia } from "../content/media-item";
import { ContentError, listChannels, videoChannelOf } from "../content/plan";
import { recordLabelling } from "../growth/library";
import { logSafeError } from "../core/log-safe";
import type { LimitLlm } from "../proposals/hard-limits";
import { approveProposal, createProposal, recordExecution } from "../proposals/service";
import type { ClipErrorCode } from "./error";
import { ClipError, UnreadableFile } from "./error";
import type { ClipGrant, ProjectRow } from "./files";
import { assertRoom, clipPath, isId, isMachineMade, landedAt, lockRoom, projectOf } from "./files";
import { countMonth } from "./month";
import { FINISH_LIMITS, GRANT_MS, STALE_READ_MS, browserUploads } from "./rules";
import type { ClipStore } from "./storage";
import {
  NO_TAGS,
  ToolError,
  ffmpeg,
  openedAs,
  pictureStream,
  probeFile,
  turnOf,
  workFolder,
} from "./tools";

type FinishRow = typeof clipFinishes.$inferSelect;
type ContentItemRow = typeof contentItems.$inferSelect;
const MB = 1024 * 1024;
const TYPE = "video/mp4";

/* ── in ── */

async function addFinish(
  project: ProjectRow,
  args: { bytes: unknown; contentType: unknown; version: unknown; store: ClipStore; now: Date },
): Promise<FinishRow> {
  const type = typeof args.contentType === "string" ? args.contentType.split(";")[0]!.trim() : "";
  if (type !== TYPE) throw new ClipError("finishNotVideo", 415);
  const bytes = args.bytes;
  const version = args.version;
  if (!Number.isSafeInteger(bytes) || (bytes as number) <= 0) throw new ClipError("request", 422);
  if ((bytes as number) > FINISH_LIMITS.bytes) {
    throw new ClipError("finishSize", 413, { mb: FINISH_LIMITS.bytes / MB });
  }
  // The video is of a version that was kept: what is in it decides its label.
  if (!Number.isSafeInteger(version) || (version as number) < 1)
    throw new ClipError("request", 422);
  if ((version as number) > project.version) throw new ClipError("versionGone", 409);
  return db.transaction(async (tx) => {
    await lockRoom(tx, project.profile_id);
    await assertRoom(tx, project.profile_id, bytes as number);
    // Counted, never stopped: what somebody made may always leave the editor.
    if (args.store.mint)
      await countMonth({ uploads: browserUploads(bytes as number) }, args.now, tx);
    const [row] = await tx
      .insert(clipFinishes)
      .values({
        project_id: project.id,
        profile_id: project.profile_id,
        version: version as number,
        pathname: clipPath(
          { profile_id: project.profile_id, project_id: project.id },
          "finished",
          "mp4",
        ),
        bytes: bytes as number,
        created_at: args.now.toISOString(),
      })
      .returning();
    return row!;
  });
}

export async function grantFinish(args: {
  profileId: string;
  projectId: unknown;
  bytes: unknown;
  contentType: unknown;
  version: unknown;
  store: ClipStore;
  now?: Date;
}): Promise<Omit<ClipGrant, "file_id"> & { finish_id: string }> {
  const now = args.now ?? new Date();
  const project = await projectOf(args.profileId, args.projectId);
  if (!args.store.mint) throw new ClipError("throughScaleX", 409, {}, { direct: true });
  const row = await addFinish(project, { ...args, now });
  const validUntil = now.getTime() + GRANT_MS;
  const token = await args.store.mint({
    pathname: row.pathname,
    contentType: TYPE,
    maxBytes: row.bytes,
    validUntil,
  });
  return {
    finish_id: row.id,
    pathname: row.pathname,
    token,
    content_type: TYPE,
    max_bytes: row.bytes,
    valid_until: new Date(validUntil).toISOString(),
  };
}

/** A developer's machine: the finished video through the route, then the same checks. */
export async function saveFinish(args: {
  profileId: string;
  projectId: unknown;
  userId: string;
  body: Uint8Array;
  contentType: unknown;
  version: unknown;
  store: ClipStore;
}): Promise<Finished> {
  const project = await projectOf(args.profileId, args.projectId);
  if (args.store.mint) throw new ClipError("throughScaleX", 409);
  const row = await addFinish(project, { ...args, bytes: args.body.byteLength, now: new Date() });
  await args.store.put(row.pathname, args.body, TYPE);
  return confirmFinish({ ...args, finishId: row.id });
}

/* ── checked ── */

export interface FinishFacts {
  seconds: number;
  w: number;
  h: number;
  /** Null: no sound. Anything but AAC is written again as AAC, which every platform plays. */
  sound: string | null;
}

const refuse = (code: ClipErrorCode, params: Record<string, number> = {}): never => {
  throw new ClipError(code, 422, params);
};

/** Is it a video every platform takes? Opened as an MP4 and nothing else, and its key pictures decoded. */
export async function checkFinished(file: string): Promise<FinishFacts> {
  const p = await probeFile(file, TYPE).catch((error: unknown) => {
    if (error instanceof UnreadableFile) return refuse("finishNotVideo");
    throw error;
  });
  const v = pictureStream(p);
  // yuvj420p is the same picture with its darks and lights at full range: some computers' own encoders write it.
  const plain = v?.pix_fmt === "yuv420p" || v?.pix_fmt === "yuvj420p";
  if (!v?.width || !v.height || v.codec_name !== "h264" || !plain) {
    return refuse("finishNotVideo");
  }
  if (turnOf(v) !== 0) return refuse("finishNotVideo");
  const sides = [v.width, v.height];
  if (Math.max(...sides) > FINISH_LIMITS.max_side || Math.min(...sides) < FINISH_LIMITS.min_side) {
    return refuse("finishSide", { min: FINISH_LIMITS.min_side, max: FINISH_LIMITS.max_side });
  }
  const seconds = Number.parseFloat(v.duration ?? "") || p.duration;
  if (seconds < FINISH_LIMITS.min_seconds - 0.05 || seconds > FINISH_LIMITS.max_seconds + 0.5) {
    return refuse("finishLength", {
      min: FINISH_LIMITS.min_seconds,
      max: FINISH_LIMITS.max_seconds,
    });
  }
  try {
    await ffmpeg(
      [
        ...["-xerror", "-skip_frame", "nokey", ...openedAs(TYPE), "-i", file],
        ...["-map", "0:v:0", "-f", "null", "-"],
      ],
      90_000,
    );
  } catch (error) {
    if (error instanceof ToolError && !error.timedOut) return refuse("finishNotVideo");
    throw error;
  }
  const sound = p.streams.find((s) => s.codec_type === "audio");
  return { seconds, w: v.width, h: v.height, sound: sound ? (sound.codec_name ?? "?") : null };
}

/** The same pictures in a clean file: no tag but our label, the index in front. */
export async function cleanFinished(
  file: string,
  facts: FinishFacts,
  label: string,
  out: string,
): Promise<void> {
  await ffmpeg(
    [
      ...[...openedAs(TYPE), "-i", file, "-map", "0:v:0", "-c:v", "copy"],
      ...(facts.sound
        ? [
            "-map",
            "0:a:0",
            ...(facts.sound === "aac" ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "192k"]),
          ]
        : []),
      ...[...NO_TAGS, "-metadata", `comment=${label}`, "-metadata", `description=${label}`],
      ...["-movflags", "+faststart", out],
    ],
    120_000,
  );
}

/* ── placed ── */

export interface Finished {
  item_id: string;
  href: string;
}

/** The post itself, open on /content (components/content/content-view pieceHref says the same). */
const placedAt = (itemId: string): Finished => ({
  item_id: itemId,
  href: `/content?item=${itemId}&focus=ct-open`,
});

/** The files the version of this video names: its label is decided by them. */
async function filesIn(row: FinishRow): Promise<{ clips: number; ai: boolean }> {
  const files = await db.select().from(clipFiles).where(eq(clipFiles.project_id, row.project_id));
  const [version] = await db
    .select({ id: clipVersions.id })
    .from(clipVersions)
    .where(and(eq(clipVersions.project_id, row.project_id), eq(clipVersions.version, row.version)));
  const named = await db.execute<{ src: string }>(
    sql`select distinct q #>> '{}' as src
        from ${clipVersions}, jsonb_path_query(${clipVersions.doc}, 'strict $.**.src') as q
        where ${clipVersions.project_id} = ${row.project_id} and ${clipVersions.version} = ${row.version}`,
  );
  const used = new Set(named.rows.map((r) => r.src));
  // That version has made room for newer ones, so nobody can say what was in it:
  // it is judged by every clip the project has. A label too many, never one too few.
  const own = version ? files.filter((f) => used.has(f.id)) : files;
  return {
    clips: own.filter((f) => f.kind !== "audio").length,
    ai: own.some((f) => f.kind !== "audio" && isMachineMade(f)),
  };
}

/**
 * The item it lands on. The project's own, while that can still take media;
 * once its video is approved or out, a new draft. Null: there is none yet.
 */
async function targetOf(project: ProjectRow): Promise<ContentItemRow | null> {
  if (!project.item_id) return null;
  const [item] = await db
    .select()
    .from(contentItems)
    .where(
      and(eq(contentItems.id, project.item_id), eq(contentItems.profile_id, project.profile_id)),
    );
  if (!item) return null;
  if (item.kind === "video") return item.status === "drafted" ? item : null;
  if (mediaTargetRefusal(item) !== null) throw new ClipError("itemTaken", 409);
  return item;
}

/**
 * A draft for a video nobody had planned. Every item comes from an approved
 * proposal: this one is the person's own press of "Use in ScaleX", recorded as
 * theirs. It approves a draft, never a post.
 */
async function newDraft(
  project: ProjectRow,
  userId: string,
  label: string,
  now: Date,
): Promise<ContentItemRow> {
  const title = project.title || "Video";
  const channel = videoChannelOf(await listChannels(project.profile_id));
  const proposal = await createProposal({
    profile_id: project.profile_id,
    module: "content",
    originating_finding: `clip_project:${project.id}`,
    action: {
      kind: "content_publishing",
      summary: `Keep the edited video "${title}" as a draft`,
      detail: { clip_project_id: project.id },
    },
    scenario: {
      assumptions: [],
      base_case: {
        case: "base",
        statement: `"${title}" is kept as a draft, labelled "${label}".`,
        profit_delta_monthly: null,
        formula: null,
      },
      downside_case: {
        case: "downside",
        statement: "It is never posted. Nothing goes out without its own yes.",
        profit_delta_monthly: null,
        formula: null,
      },
      upside_case: {
        case: "upside",
        statement: "It can be given a day and offered for posting.",
        profit_delta_monthly: null,
        formula: null,
      },
      breakeven_condition: "costs nothing",
    } as never,
    reversibility: {
      level: "easy",
      if_you_change_your_mind: "A draft is a draft: nothing has been posted.",
    },
    expires_at: new Date(now.getTime() + 86_400_000).toISOString(),
  });
  await approveProposal({ proposalId: proposal.id, userId, profileId: project.profile_id });
  const item = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(contentItems)
      .values({
        profile_id: project.profile_id,
        proposal_id: proposal.id,
        kind: "video",
        channel_label: channel?.label ?? "video",
        scheduled_for: null,
        title,
        body: `${title}\n\n${label}`,
        disclosure: label,
        provenance: {
          ...(channel
            ? { item: { channel_id: channel.channel_id, channel_label: channel.label } }
            : {}),
          clip_project_id: project.id,
        },
      })
      .returning();
    await recordExecution({ proposalId: proposal.id, result: { item_id: row!.id } }, tx);
    return row!;
  });
  return item;
}

/**
 * What an earlier answer to this same finish got done before its server died.
 * `placed`: the video is on its item, and only the saying so is missing.
 * `draft`: the draft is there, without its video.
 */
async function leftBy(
  project: ProjectRow,
  row: FinishRow,
): Promise<{
  placed: { item: ContentItemRow; isNew: boolean } | null;
  draft: ContentItemRow | null;
}> {
  const own = eq(contentItems.profile_id, project.profile_id);
  const [placed] = await db
    .select({
      item: contentItems,
      // A draft of the editor's own making, not one of a filming list.
      isNew: sql<boolean>`coalesce(${contentItems.provenance}->>'clip_project_id' = ${project.id}, false)`,
    })
    .from(contentItems)
    .where(
      and(
        own,
        isNotNull(contentItems.media_path),
        sql`${contentItems.provenance}->'media'->'detail'->>'finish_id' = ${row.id}`,
      ),
    );
  const [draft] = await db
    .select()
    .from(contentItems)
    .where(
      and(
        own,
        eq(contentItems.kind, "video"),
        eq(contentItems.status, "drafted"),
        sql`${contentItems.provenance}->>'clip_project_id' = ${project.id}`,
        sql`${contentItems.provenance}->'media' IS NULL`,
      ),
    )
    .limit(1);
  return { placed: placed ?? null, draft: draft ?? null };
}

/** A video with something made by AI in it has its label on record, once for each video. */
async function recordLabel(item: ContentItemRow, at: Date): Promise<void> {
  const media = mediaOf(item.provenance);
  if (!media?.is_ai_generated || !item.media_path) return;
  const [has] = await db
    .select({ id: labellingRecords.id })
    .from(labellingRecords)
    .where(
      and(
        eq(labellingRecords.content_item_id, item.id),
        eq(labellingRecords.media_url, item.media_path),
      ),
    );
  if (has) return;
  await recordLabelling({
    profileId: item.profile_id,
    mediaUrl: item.media_path,
    label: media.label,
    media: "video",
    contentItemId: item.id,
    at,
  });
}

/** The finish is done and says where; its upload goes. */
async function markPlaced(
  project: ProjectRow,
  row: FinishRow,
  itemId: string,
  args: { url: string | null; isNew: boolean },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(clipFinishes)
      .set({ status: "placed", item_id: itemId, url: null, note: null })
      .where(eq(clipFinishes.id, row.id));
    // The next video of this project replaces this one on the same draft.
    if (args.isNew) {
      await tx.update(clipProjects).set({ item_id: itemId }).where(eq(clipProjects.id, project.id));
    }
    await queue(tx, row, args.url);
  });
}

/** What went wrong with the video itself: said again if asked again. */
const FINAL = new Set<ClipErrorCode>([
  "finishNotVideo",
  "finishLength",
  "finishSide",
  "notGranted",
]);

/**
 * The browser says the finished video landed. Checked, cleaned and placed in
 * this one answer. Said twice, the same item comes back; while one answer is at
 * work, a second is told so.
 */
export async function confirmFinish(args: {
  profileId: string;
  projectId: unknown;
  userId: string;
  finishId: unknown;
  store: ClipStore;
  limitLlm?: LimitLlm;
  now?: Date;
}): Promise<Finished> {
  const now = args.now ?? new Date();
  const project = await projectOf(args.profileId, args.projectId);
  const scope = and(
    eq(clipFinishes.id, isId(args.finishId) ? args.finishId : project.id),
    eq(clipFinishes.project_id, project.id),
  );
  const dead = new Date(Date.now() - STALE_READ_MS).toISOString();
  const [row] = await db
    .update(clipFinishes)
    .set({ started_at: new Date().toISOString() })
    .where(
      and(
        scope,
        eq(clipFinishes.status, "issued"),
        or(isNull(clipFinishes.started_at), lt(clipFinishes.started_at, dead)),
      ),
    )
    .returning();
  if (!row) {
    const [was] = await db.select().from(clipFinishes).where(scope);
    if (!was) throw new ClipError("fileGone", 404);
    if (was.status === "placed" && was.item_id) return placedAt(was.item_id);
    if (was.status === "placed") throw new ClipError("itemGone", 410);
    if (was.status === "failed") return again(was.note as ClipErrorCode);
    // Still at work: the page asks again, and doesn't count it as a refusal.
    throw new ClipError("finishBusy", 409, {}, { wait: true });
  }

  const started = Date.now();
  const dir = await workFolder("finish");
  try {
    const left = await leftBy(project, row);
    if (left.placed) {
      const { item, isNew } = left.placed;
      await recordLabel(item, now);
      await markPlaced(project, row, item.id, { url: row.url, isNew });
      await args.store.del(row.url ?? row.pathname).catch(() => undefined);
      return placedAt(item.id);
    }
    if (!ffmpegAvailable()) throw new ClipError("notReady", 503);
    if (Date.parse(row.created_at) + 2 * GRANT_MS < now.getTime()) {
      throw new ClipError("expired", 410);
    }
    const landed = await landedAt(args.store, {
      pathname: row.pathname,
      bytes: row.bytes,
      type: TYPE,
    });
    if (!landed) throw new ClipError("notArrived", 409);
    await db
      .update(clipFinishes)
      .set({ url: landed.url, bytes: landed.size })
      .where(eq(clipFinishes.id, row.id));
    const sent = path.join(dir, "sent.mp4");
    await args.store.fetchTo(landed.url, sent, FINISH_LIMITS.bytes);
    const facts = await checkFinished(sent);

    const made = await filesIn(row);
    const first = await targetOf(project);
    const source: MediaSource = {
      kind: "edited",
      project_id: project.id,
      finish_id: row.id,
      clips: made.clips,
      ai: made.ai,
      metrics: { duration_ms: 0, bytes: landed.size, output_s: facts.seconds },
    };
    const label = mediaDisclosureLabel(first?.kind === "post" ? "post" : "video", originOf(source));
    const file = path.join(dir, "finished.mp4");
    await cleanFinished(sent, facts, label, file);

    // Looked at again: while the video was cleaned, somebody may have approved that item.
    const target = await targetOf(await projectOf(args.profileId, project.id));
    const draft = target
      ? null
      : (left.draft ?? (await newDraft(project, args.userId, label, now)));
    let item: ContentItemRow;
    try {
      const placed = await placeMedia({
        target: (target ?? draft)!,
        file,
        source: {
          ...source,
          metrics: { ...source.metrics, duration_ms: Date.now() - started },
        },
        store: args.store.media,
        ...(args.limitLlm ? { limitLlm: args.limitLlm } : {}),
        now,
      });
      item = placed.item;
    } catch (error) {
      // A draft with no video in it would be a lie: it goes with the failure.
      if (draft) await db.delete(contentItems).where(eq(contentItems.id, draft.id));
      // Approved in the very moment between: said in the reader's language, like the look before.
      if (error instanceof ContentError && error.status === 409) {
        throw new ClipError("itemTaken", 409);
      }
      throw error;
    }

    await recordLabel(item, now);
    await markPlaced(project, row, item.id, { url: landed.url, isNew: !target });
    // The post has its own copy: this one goes now, and the queue has it if the store is away.
    await args.store.del(landed.url).catch(() => undefined);
    console.log(
      JSON.stringify({
        event: "clip_finish_placed",
        profile_id: project.profile_id,
        project_id: project.id,
        item_id: item.id,
        new_draft: draft !== null,
        ai: made.ai,
        seconds: facts.seconds,
        bytes: landed.size,
        duration_ms: Date.now() - started,
      }),
    );
    return placedAt(item.id);
  } catch (error) {
    if (error instanceof ClipError && FINAL.has(error.code)) {
      await db.transaction(async (tx) => {
        const [was] = await tx
          .update(clipFinishes)
          .set({ status: "failed", note: error.code, url: null })
          .where(eq(clipFinishes.id, row.id))
          .returning();
        if (was) await queue(tx, was, null);
      });
      await args.store.del(row.pathname).catch(() => undefined);
    } else {
      // Not the video's fault: it may be confirmed again.
      await db
        .update(clipFinishes)
        .set({ started_at: null })
        .where(and(eq(clipFinishes.id, row.id), eq(clipFinishes.status, "issued")));
      if (!(error instanceof ClipError)) {
        console.error(
          JSON.stringify({
            event: "clip_finish_failed",
            profile_id: project.profile_id,
            project_id: project.id,
            ...logSafeError(error),
          }),
        );
      }
    }
    throw error;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Its path is looked at again once the grant has run out: a grant can't be taken back. */
async function queue(tx: Tx, row: FinishRow, url: string | null): Promise<void> {
  await tx
    .insert(clipRemovals)
    .values({
      pathname: row.pathname,
      url,
      purge_after: new Date(Date.parse(row.created_at) + 2 * GRANT_MS).toISOString(),
    })
    .onConflictDoNothing();
}

/** A refusal said before, with the same numbers. */
const again = (code: ClipErrorCode): never =>
  refuse(
    code,
    code === "finishSide"
      ? { min: FINISH_LIMITS.min_side, max: FINISH_LIMITS.max_side }
      : { min: FINISH_LIMITS.min_seconds, max: FINISH_LIMITS.max_seconds },
  );
