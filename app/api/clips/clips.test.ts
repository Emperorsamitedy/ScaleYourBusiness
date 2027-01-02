// The clip editor's routes with real requests: who may, from where, and what a
// refusal says. What the library does is lib/clips' tests.

import "dotenv/config";
import type * as NextServer from "next/server";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import { clipFiles, clipRemovals } from "../../../db/schema";
import { readFileSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../lib/auth/access";
import { openSession } from "../../../lib/auth/service";
import { emptyDocument } from "../../../lib/clips/document";
import { readDueClips, sweepClips } from "../../../lib/clips/reader";
import { CLIP_LIMITS } from "../../../lib/clips/rules";
import type { TestBusiness } from "../../../lib/clips/test-business";
import { removeBusiness, testBusiness } from "../../../lib/clips/test-business";
import { makeClip, readyForClips } from "../../../lib/clips/test-clips";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) as string } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => jar.has(name),
    set: () => undefined,
    delete: () => undefined,
  }),
  headers: async () => new Headers(),
}));
// What runs after the answer isn't part of it: a clip's reading is tested on its own.
vi.mock("next/server", async (real) => ({
  ...(await real<typeof NextServer>()),
  after: () => undefined,
}));

const projects = await import("./route");
const one = await import("./[id]/route");
const versions = await import("./[id]/versions/route");
const files = await import("./[id]/files/route");
const finish = await import("./[id]/finish/route");
const copy = await import("./[id]/files/[file]/route");

let mine: TestBusiness;
let theirs: TestBusiness;
const tokens = new Map<string, string>();

const as = (b: TestBusiness, who: "owner" | "viewer" | null) => {
  jar.clear();
  jar.set(INTAKE_COOKIE, signProfileCookie(b.profile_id));
  if (who) jar.set(AUTH_COOKIE, tokens.get(b[who].id)!);
};
const ask = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest("http://localhost:3000/api/clips", {
    method,
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const said = async (res: Response): Promise<Record<string, unknown>> => ({
  status: res.status,
  ...((await res.json()) as Record<string, unknown>),
});

beforeAll(async () => {
  mine = await testBusiness();
  theirs = await testBusiness();
  for (const b of [mine, theirs]) {
    for (const u of [b.owner, b.viewer]) tokens.set(u.id, (await openSession(u)).session_token);
  }
});
afterAll(async () => {
  await removeBusiness(mine);
  await removeBusiness(theirs);
  await db.delete(clipRemovals);
});

/** Every request that changes something, on project `id`. */
const writes = (id: string, headers: Record<string, string> = {}) => [
  projects.POST(ask("POST", {}, headers)),
  one.PUT(ask("PUT", { version: 1, doc: emptyDocument(), by: "person" }, headers), on(id)),
  one.DELETE(ask("DELETE", undefined, headers), on(id)),
  versions.POST(ask("POST", { version: 1 }, headers), on(id)),
  files.POST(ask("POST", { action: "remove", file_id: id }, headers), on(id)),
  files.POST(ask("POST", { action: "grant", name: "a.mp4", bytes: 1 }, headers), on(id)),
  finish.POST(ask("POST", { action: "confirm", finish_id: id }, headers), on(id)),
];
const reads = (id: string) => [
  one.GET(ask("GET"), on(id)),
  versions.GET(ask("GET"), on(id)),
  files.GET(ask("GET"), on(id)),
];

describe("the clip editor's routes", () => {
  it("open, save and read back a project for the person who may", async () => {
    as(mine, "owner");
    const made = await said(await projects.POST(ask("POST", { title: "Soup", ratio: "1:1" })));
    expect(made).toMatchObject({ status: 201, href: `/studio/editor/${made.id as string}` });
    const id = made.id as string;
    const open = await said(await one.GET(ask("GET"), on(id)));
    expect(open).toMatchObject({
      status: 200,
      project: { id, title: "Soup", version: 1, item_id: null },
      files: [],
      can: { edit: true, use: true },
      limits: { files: CLIP_LIMITS.files_per_project, storage: { held: 0 } },
    });
    const doc = { ...emptyDocument("1:1"), back: "#123456" };
    const save = (version: number) =>
      one.PUT(ask("PUT", { version, doc, name: "Background", by: "person" }), on(id));
    expect(await said(await save(1))).toEqual({ status: 200, version: 2 });
    expect(await said(await save(1))).toMatchObject({
      status: 409,
      version: 2,
      updated_at: expect.any(String),
      error: expect.stringContaining("Nothing was overwritten"),
    });
    expect(await said(await versions.GET(ask("GET"), on(id)))).toMatchObject({
      versions: [{ version: 2, name: "Background", by: "person" }, { version: 1 }],
    });
    expect(await said(await projects.GET())).toMatchObject({ projects: [{ id, title: "Soup" }] });
    expect(await said(await one.DELETE(ask("DELETE"), on(id)))).toEqual({
      status: 200,
      removed: true,
    });
    expect((await one.GET(ask("GET"), on(id))).status).toBe(404);
  });

  it("let a viewer look and nothing else", async () => {
    as(mine, "owner");
    const { id } = (await said(await projects.POST(ask("POST", {})))) as unknown as { id: string };
    as(mine, "viewer");
    for (const res of await Promise.all(writes(id))) expect(res.status).toBe(403);
    for (const res of await Promise.all(reads(id))) expect(res.status).toBe(200);
    expect(await said(await one.GET(ask("GET"), on(id)))).toMatchObject({
      can: { edit: false, use: false },
    });
  });

  it("don't know another business's project", async () => {
    as(theirs, "owner");
    const { id } = (await said(await projects.POST(ask("POST", {})))) as unknown as { id: string };
    as(mine, "owner");
    for (const res of await Promise.all(reads(id))) expect(res.status).toBe(404);
    for (const run of writes(id).slice(1)) expect((await run).status).toBe(404);
    as(theirs, "owner");
    expect((await one.GET(ask("GET"), on(id))).status).toBe(200);
  });

  it("answer nobody who isn't signed in, and nothing sent from another site", async () => {
    as(mine, "owner");
    const { id } = (await said(await projects.POST(ask("POST", {})))) as unknown as { id: string };
    for (const site of ["cross-site", "same-site", "none"]) {
      for (const res of await Promise.all(writes(id, { "sec-fetch-site": site }))) {
        expect(res.status).toBe(403);
      }
    }
    as(mine, null);
    for (const res of await Promise.all([...reads(id), ...writes(id), projects.GET()])) {
      expect(res.status).toBe(401);
    }
  });

  it.skipIf(!readyForClips())(
    "carry a clip through on a developer's own disk: sent, read, fetched in pieces, finished",
    async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), "clips-route-"));
      const film = path.join(dir, "a.mp4");
      makeClip(film, { w: 360, h: 640, seconds: 4 });
      const form = (more: Record<string, string>) => {
        const f = new FormData();
        f.set("file", new File([readFileSync(film)], "a.mp4", { type: "video/mp4" }));
        for (const [k, v] of Object.entries(more)) f.set(k, v);
        return new NextRequest("http://localhost:3000/api/clips", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin", "content-length": "500000" },
          body: f,
        });
      };
      as(mine, "owner");
      const made = await said(await projects.POST(ask("POST", { title: "Disk" })));
      const id = made.id as string;
      const grant = { action: "grant", name: "a.mp4", content_type: "video/mp4", bytes: 10 };
      const told = await said(await files.POST(ask("POST", grant), on(id)));
      expect(told).toMatchObject({ status: 409, direct: true });

      const sent = await said(await files.POST(form({ bin: "Best" }), on(id)));
      expect(sent).toMatchObject({
        status: "uploaded",
        kind: "video",
        bin: "Best",
        small: null,
      });
      await readDueClips({ profileId: mine.profile_id });
      const list = await said(await files.GET(ask("GET"), on(id)));
      const [file] = list.files as { id: string; status: string; small: string }[];
      expect(file).toMatchObject({ id: sent.id, status: "ready" });

      const fetchCopy = (which: string, range?: string, project = id) =>
        copy.GET(
          new NextRequest(
            `http://localhost:3000/api/clips/${project}/files/${file!.id}?copy=${which}`,
            { headers: range ? { range } : {} },
          ),
          { params: Promise.resolve({ id: project, file: file!.id }) },
        );
      const whole = await fetchCopy("small");
      expect(whole.status).toBe(200);
      expect(whole.headers.get("content-type")).toBe("video/mp4");
      const size = (await whole.arrayBuffer()).byteLength;
      const piece = await fetchCopy("small", "bytes=0-99");
      expect(piece.status).toBe(206);
      expect(piece.headers.get("content-range")).toBe(`bytes 0-99/${size}`);
      expect((await fetchCopy("small", `bytes=${size}-`)).status).toBe(416);
      expect((await fetchCopy("upload")).status).toBe(404);
      as(theirs, "owner");
      expect((await fetchCopy("small")).status).toBe(404);
      as(mine, null);
      expect((await fetchCopy("small")).status).toBe(401);

      as(mine, "owner");
      const done = await said(await finish.POST(form({ version: "1" }), on(id)));
      expect(done).toMatchObject({
        href: `/content?item=${done.item_id as string}&focus=ct-open`,
        item_id: expect.any(String),
      });
      await one.DELETE(ask("DELETE"), on(id));
      await sweepClips({});
      as(mine, "owner");
      expect((await fetchCopy("small")).status).toBe(404);
      rmSync(dir, { recursive: true, force: true });
    },
    120_000,
  );

  it("say why a clip can't be used with its limit, and which version the project is at", async () => {
    as(mine, "owner");
    const { id } = (await said(await projects.POST(ask("POST", {})))) as unknown as { id: string };
    const long = (kind: "video" | "audio") => ({
      ...{ project_id: id, profile_id: mine.profile_id, kind, status: "failed", note: "tooLong" },
      ...{ store: "memory", pathname: `renders/${crypto.randomUUID()}`, label: kind },
      ...{ content_type: `${kind}/mp4`, declared_bytes: 1 },
    });
    await db.insert(clipFiles).values([long("video"), long("audio")]);
    const keep = { version: 1, doc: emptyDocument(), name: "Mine", keep: true, by: "person" };
    await one.PUT(ask("PUT", keep), on(id));
    const told = await said(await files.GET(ask("GET"), on(id)));
    expect(told.version).toBe(2);
    const notes = Object.fromEntries(
      (told.files as { name: string; note: string }[]).map((f) => [f.name, f.note]),
    );
    expect(notes.video).toContain("longer than 3 minutes");
    expect(notes.audio).toContain("longer than 10 minutes");
    expect(await said(await versions.GET(ask("GET"), on(id)))).toMatchObject({
      versions: [
        { version: 2, name: "Mine", kept: true },
        { version: 1, kept: false },
      ],
    });
  });

  it("refuse a body that isn't one, or is too big, before it is used", async () => {
    as(mine, "owner");
    const { id } = (await said(await projects.POST(ask("POST", {})))) as unknown as { id: string };
    expect((await one.PUT(ask("PUT", "{"), on(id))).status).toBe(422);
    expect((await one.PUT(ask("PUT", "[]"), on(id))).status).toBe(422);
    const big = JSON.stringify({ version: 1, doc: "x".repeat(CLIP_LIMITS.doc_bytes + 20_000) });
    expect((await one.PUT(ask("PUT", big), on(id))).status).toBe(413);
    expect((await files.POST(ask("POST", { action: "explode" }), on(id))).status).toBe(422);
  });
});
