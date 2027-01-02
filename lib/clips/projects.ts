// The projects of the clip editor: opened, kept, gone back to, removed.
//
// Nothing is ever written over: a save names the version it was made from, and
// if somebody else saved since, it is refused with the newer one's number.
// Each save is a version: the last 40 can be gone back to, and the ones a person
// asked to keep stay beside them. Going back to one makes a new version on top,
// so going back can itself be undone.

import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db } from "../../db";
import type { DbTx } from "../../db";
import {
  clipFiles,
  clipFinishes,
  clipProjects,
  clipVersions,
  contentItems,
} from "../../db/schema";
import { mediaOf, mediaTargetRefusal } from "../content/media-item";
import { itemTitle } from "../content/shown-words";
import type { Tr } from "../i18n/tr";
import type { ClipDoc } from "./document";
import { checkDocument, emptyDocument, mended } from "./document";
import { ClipError } from "./error";
import type { Extra, FileRow, FileView, ProjectRow } from "./files";
import { copyUrl, heldBytes, listFiles, projectOf } from "./files";
import { CLIP_LIMITS, COPY, KEEP_DAYS } from "./rules";

type ContentItemRow = typeof contentItems.$inferSelect;

const untilOf = (p: ProjectRow) =>
  new Date(Date.parse(p.opened_at) + KEEP_DAYS * 86_400_000).toISOString();

/** A name: one line, no control characters. */
function titleOf(v: unknown): string | null {
  if (typeof v !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  // Cut before an emoji, never through one.
  return t.slice(0, CLIP_LIMITS.title).replace(/[\ud800-\udbff]$/, "") || null;
}

/**
 * The item a project is for. A finished video leads back to the list or post it
 * was filmed for, so opening either opens the same project.
 */
async function itemFor(profileId: string, itemId: unknown): Promise<ContentItemRow> {
  const read = async (id: unknown) => {
    const [row] =
      typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)
        ? await db
            .select()
            .from(contentItems)
            .where(and(eq(contentItems.id, id), eq(contentItems.profile_id, profileId)))
        : [];
    return row;
  };
  const item = await read(itemId);
  if (!item) throw new ClipError("itemGone", 404);
  if (item.kind === "video") {
    const source = mediaOf(item.provenance)?.source_item_id;
    const from = source && source !== item.id ? await read(source) : undefined;
    if (from && mediaTargetRefusal(from) === null) return from;
    if (item.status === "drafted") return item;
    throw new ClipError("itemTaken", 409);
  }
  if (mediaTargetRefusal(item) !== null) throw new ClipError("itemTaken", 409);
  return item;
}

export const projectHref = (id: string) => `/studio/editor/${id}`;

/** A new project, or the one this item already has. */
export async function openProject(args: {
  profileId: string;
  userId: string | null;
  itemId?: unknown;
  title?: unknown;
  ratio?: unknown;
  /** The words of "content", for an item whose title is ours to say. */
  tr?: Tr;
}): Promise<{ id: string; href: string; created: boolean }> {
  const item =
    args.itemId === undefined || args.itemId === null
      ? null
      : await itemFor(args.profileId, args.itemId);
  const existing = async () => {
    if (!item) return null;
    const [row] = await db
      .select({ id: clipProjects.id })
      .from(clipProjects)
      .where(and(eq(clipProjects.item_id, item.id), eq(clipProjects.profile_id, args.profileId)));
    return row ? { id: row.id, href: projectHref(row.id), created: false } : null;
  };
  const open = await existing();
  if (open) return open;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`clips:${args.profileId}`}))`);
    const [count] = await tx
      .select({ n: sql<string>`count(*)` })
      .from(clipProjects)
      .where(eq(clipProjects.profile_id, args.profileId));
    if (Number(count?.n ?? 0) >= CLIP_LIMITS.projects) {
      throw new ClipError("projectLimit", 409, { count: CLIP_LIMITS.projects });
    }
    const doc = emptyDocument(args.ratio);
    const title = titleOf(args.title) ?? titleOf(item && itemTitle(item, args.tr)) ?? "";
    const [row] = await tx
      .insert(clipProjects)
      .values({
        profile_id: args.profileId,
        item_id: item?.id ?? null,
        title,
        doc,
        created_by: args.userId,
      })
      .onConflictDoNothing()
      .returning({ id: clipProjects.id });
    if (row) {
      await tx
        .insert(clipVersions)
        .values({ project_id: row.id, version: 1, by: "person", name: "", doc });
      return { id: row.id, href: projectHref(row.id), created: true };
    }
    // Pressed twice at once: the other press made it.
    const made = await existing();
    if (!made) throw new ClipError("itemGone", 404);
    return made;
  });
}

export interface ProjectLine {
  id: string;
  title: string;
  item_id: string | null;
  updated_at: string;
  seconds: number;
  poster: string | null;
  /** When its clips leave storage if nobody opens it. Null: it holds none. */
  clips_until: string | null;
  /** Clips that have left already: the edit is kept, they have to be added again. */
  clips_gone: boolean;
}

const gone = (r: Pick<FileRow, "status" | "extra">) =>
  r.status === "released" && !(r.extra as Extra).removed;
const held = (r: Pick<FileRow, "status">) =>
  r.status === "uploaded" || r.status === "reading" || r.status === "ready";

export async function listProjects(profileId: string): Promise<ProjectLine[]> {
  const rows = await db
    .select({
      // The document itself stays where it is: up to 100 of them would be a lot to carry.
      project: {
        id: clipProjects.id,
        title: clipProjects.title,
        item_id: clipProjects.item_id,
        updated_at: clipProjects.updated_at,
        opened_at: clipProjects.opened_at,
        frames: clipProjects.frames,
        poster_file_id: clipProjects.poster_file_id,
      },
    })
    .from(clipProjects)
    .where(eq(clipProjects.profile_id, profileId))
    .orderBy(desc(clipProjects.updated_at));
  const files = await db
    .select({
      id: clipFiles.id,
      project_id: clipFiles.project_id,
      status: clipFiles.status,
      extra: clipFiles.extra,
      store: clipFiles.store,
      poster_url: clipFiles.poster_url,
    })
    .from(clipFiles)
    .where(eq(clipFiles.profile_id, profileId));
  return rows.map(({ project: p }) => {
    const own = files.filter((f) => f.project_id === p.id);
    const first = own.find((f) => f.id === p.poster_file_id);
    return {
      id: p.id,
      title: p.title,
      item_id: p.item_id,
      updated_at: p.updated_at,
      seconds: p.frames / COPY.fps,
      poster: first ? copyUrl(first as FileRow, "poster") : null,
      clips_until: own.some(held) ? untilOf(p as ProjectRow) : null,
      clips_gone: own.some(gone),
    };
  });
}

export interface OpenProject {
  project: {
    id: string;
    title: string;
    item_id: string | null;
    version: number;
    updated_at: string;
    doc: ClipDoc;
    clips_until: string | null;
    clips_gone: boolean;
  };
  files: FileView[];
  held: number;
}

/** The project as it is now. Opening it starts its clips' thirty days again. */
export async function readProject(
  profileId: string,
  projectId: unknown,
  now = new Date(),
): Promise<OpenProject> {
  const found = await projectOf(profileId, projectId);
  const [p] = await db
    .update(clipProjects)
    .set({ opened_at: now.toISOString() })
    .where(eq(clipProjects.id, found.id))
    .returning();
  if (!p) throw new ClipError("projectGone", 404);
  const files = await listFiles(p.id);
  return {
    project: {
      id: p.id,
      title: p.title,
      item_id: p.item_id,
      version: p.version,
      updated_at: p.updated_at,
      doc: p.doc,
      clips_until: files.some(held) ? untilOf(p) : null,
      clips_gone: files.some((f) => f.status === "released"),
    },
    files,
    held: await heldBytes(profileId),
  };
}

/** Writes `doc` as the version after `from`, inside the caller's transaction. */
async function write(
  tx: DbTx,
  project: ProjectRow,
  from: number,
  args: {
    doc: ClipDoc;
    name: string;
    by: "person" | "lex";
    kept?: boolean;
    title?: string;
    now: Date;
  },
): Promise<number> {
  const files = await tx
    .select({ id: clipFiles.id })
    .from(clipFiles)
    .where(eq(clipFiles.project_id, project.id));
  const facts = checkDocument(args.doc, new Set(files.map((f) => f.id)));
  const at = args.now.toISOString();
  const doc = mended(args.doc);
  const [row] = await tx
    .update(clipProjects)
    .set({
      doc,
      version: sql`${clipProjects.version} + 1`,
      frames: facts.frames,
      poster_file_id: facts.poster,
      updated_at: at,
      opened_at: at,
      ...(args.title ? { title: args.title } : {}),
    })
    .where(and(eq(clipProjects.id, project.id), eq(clipProjects.version, from)))
    .returning({ version: clipProjects.version });
  if (!row) {
    const [now] = await tx
      .select({ version: clipProjects.version, updated_at: clipProjects.updated_at })
      .from(clipProjects)
      .where(eq(clipProjects.id, project.id));
    if (!now) throw new ClipError("projectGone", 404);
    throw new ClipError("changedMeanwhile", 409, {}, now);
  }
  await tx.insert(clipVersions).values({
    project_id: project.id,
    version: row.version,
    by: args.by,
    name: args.name,
    kept: args.kept ?? false,
    doc,
    created_at: at,
  });
  // Forty saves are a few minutes of work: what a person asked to keep has room of its own.
  for (const [kept, most] of [
    [false, CLIP_LIMITS.versions],
    [true, CLIP_LIMITS.kept_versions],
  ] as const) {
    const these = and(eq(clipVersions.project_id, project.id), eq(clipVersions.kept, kept));
    await tx.delete(clipVersions).where(
      and(
        these,
        notInArray(
          clipVersions.id,
          tx
            .select({ id: clipVersions.id })
            .from(clipVersions)
            .where(these)
            .orderBy(desc(clipVersions.version))
            .limit(most),
        ),
        // A finished video on its way is labelled by the version it was made of.
        notInArray(
          clipVersions.version,
          tx
            .select({ version: clipFinishes.version })
            .from(clipFinishes)
            .where(and(eq(clipFinishes.project_id, project.id), eq(clipFinishes.status, "issued"))),
        ),
      ),
    );
  }
  return row.version;
}

export async function saveProject(args: {
  profileId: string;
  projectId: unknown;
  version: unknown;
  doc: unknown;
  title?: unknown;
  name?: unknown;
  /** The person asked for this one to be kept. */
  keep?: unknown;
  by?: unknown;
  now?: Date;
}): Promise<{ version: number }> {
  const project = await projectOf(args.profileId, args.projectId);
  const by = args.by ?? "person";
  const keep = args.keep ?? false;
  if (
    !Number.isSafeInteger(args.version) ||
    (by !== "person" && by !== "lex") ||
    typeof keep !== "boolean"
  ) {
    throw new ClipError("request", 422);
  }
  const title = titleOf(args.title);
  const version = await db.transaction((tx) =>
    write(tx, project, args.version as number, {
      // checkDocument refuses whatever isn't a document.
      doc: args.doc as ClipDoc,
      name: titleOf(args.name) ?? "",
      by,
      kept: keep,
      ...(title ? { title } : {}),
      now: args.now ?? new Date(),
    }),
  );
  return { version };
}

export interface VersionLine {
  version: number;
  by: string;
  name: string;
  /** Asked for by a person: it stays when the last forty have moved on. */
  kept: boolean;
  created_at: string;
}

export async function listVersions(profileId: string, projectId: unknown): Promise<VersionLine[]> {
  const project = await projectOf(profileId, projectId);
  return db
    .select({
      version: clipVersions.version,
      by: clipVersions.by,
      name: clipVersions.name,
      kept: clipVersions.kept,
      created_at: clipVersions.created_at,
    })
    .from(clipVersions)
    .where(eq(clipVersions.project_id, project.id))
    .orderBy(desc(clipVersions.version));
}

/** An earlier version, put on top as a new one. */
export async function restoreVersion(args: {
  profileId: string;
  projectId: unknown;
  version: unknown;
  now?: Date;
}): Promise<{ version: number; doc: ClipDoc }> {
  const project = await projectOf(args.profileId, args.projectId);
  if (!Number.isSafeInteger(args.version)) throw new ClipError("request", 422);
  const [old] = await db
    .select()
    .from(clipVersions)
    .where(
      and(
        eq(clipVersions.project_id, project.id),
        eq(clipVersions.version, args.version as number),
      ),
    );
  if (!old) throw new ClipError("versionGone", 404);
  const version = await db.transaction((tx) =>
    write(tx, project, project.version, {
      doc: old.doc,
      name: old.name,
      by: "person",
      now: args.now ?? new Date(),
    }),
  );
  return { version, doc: old.doc };
}

/** The project, its versions and its files. The triggers of 0151 queue every byte for deletion. */
export async function removeProject(profileId: string, projectId: unknown): Promise<void> {
  const project = await projectOf(profileId, projectId);
  await db
    .delete(clipProjects)
    .where(and(inArray(clipProjects.id, [project.id]), eq(clipProjects.profile_id, profileId)));
}
