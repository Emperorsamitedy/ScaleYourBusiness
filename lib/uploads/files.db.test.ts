// The person's own files against the database (TASKS-TEDI 49): granted and
// confirmed by what arrived, one business's alone, answered like any other
// question, and gone from storage when removed or when the business is.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  fieldRecords,
  uploadedFileRemovals,
  uploadedFiles,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { bootstrapIntake, getIntakeState, submitAnswer } from "../intake/service";
import { readCurrentField } from "../profile/field-store";
import {
  REMOVED_LIMITS,
  UPLOADS_KEY,
  UPLOAD_GRANT_MS,
  confirmUpload,
  grantUpload,
  openFile,
  purgeFiles,
  readerFor,
  removeFile,
  saveDirect,
  savedFiles,
  uploadMode,
} from "./files";
import { UPLOAD_LIMITS } from "./kinds";
import type { PrivateFileStore } from "./store";
import { configuredFileStore, localDiskFileStore, memoryFileStore } from "./store";

const text = (s: string) => new TextEncoder().encode(s);
const PDF = text("%PDF-1.7 menu");
const made: { account_id: string; profile_id: string }[] = [];
let mine: { account_id: string; profile_id: string };
let theirs: { account_id: string; profile_id: string };
let store: ReturnType<typeof memoryFileStore>;

const business = async () => {
  const s = await bootstrapIntake({ currency: "EUR" });
  const b = { account_id: s.account_id, profile_id: s.profile_id };
  made.push(b);
  return b;
};
const mint = async () => "client-token";
const save = (profileId: string, name = "menu.pdf", body = PDF) =>
  saveDirect({ profileId, name, body, store });
const refusal = async (run: Promise<unknown>) =>
  run.then(
    () => "taken",
    (e: { code?: string }) => e.code,
  );

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  mine = await business();
  theirs = await business();
});
beforeEach(() => {
  store = memoryFileStore();
});
afterEach(async () => {
  await db.delete(uploadedFiles).where(
    inArray(
      uploadedFiles.profile_id,
      made.map((m) => m.profile_id),
    ),
  );
  await db.delete(uploadedFileRemovals);
});
afterAll(async () => {
  for (const b of made) {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, b.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, b.profile_id));
    await db.delete(accounts).where(eq(accounts.id, b.account_id));
  }
});

describe("sending a file", () => {
  it("grants a path ScaleX chose, and saves the file once what arrived is right", async () => {
    let asked: unknown;
    const grant = await grantUpload({
      profileId: mine.profile_id,
      name: "../menu.pdf",
      bytes: PDF.byteLength,
      mint: async (a) => {
        asked = a;
        return "client-token";
      },
    });
    expect(grant.pathname).toMatch(new RegExp(`^uploads/${mine.profile_id}/[0-9a-f]{32}\\.pdf$`));
    expect(asked).toMatchObject({ bytes: PDF.byteLength, contentType: "application/pdf" });
    expect(await savedFiles(mine.profile_id)).toEqual([]);

    store.objects.set(grant.pathname, { body: PDF, content_type: "application/pdf" });
    const saved = await confirmUpload({ profileId: mine.profile_id, id: grant.id, store });
    expect(saved).toEqual({ id: grant.id, name: "menu.pdf", bytes: PDF.byteLength, reader: null });
    // Saying it twice changes nothing.
    expect(await confirmUpload({ profileId: mine.profile_id, id: grant.id, store })).toEqual(saved);
    expect(await savedFiles(mine.profile_id)).toHaveLength(1);
  });

  it("deletes what arrived when its bytes, its size or its type are not what was granted", async () => {
    const arrived = [
      { body: text("<html>1234"), content_type: "application/pdf" },
      { body: text("%PDF-1.7 menu and much more"), content_type: "application/pdf" },
      { body: PDF, content_type: "text/html" },
    ];
    for (const object of arrived) {
      const grant = await grantUpload({
        profileId: mine.profile_id,
        name: "menu.pdf",
        bytes: object.content_type === "text/html" ? PDF.byteLength : 10,
        mint,
      });
      store.objects.set(grant.pathname, object);
      expect(
        await refusal(confirmUpload({ profileId: mine.profile_id, id: grant.id, store })),
      ).toBe("content");
      expect(store.objects.size).toBe(0);
    }
    expect(await savedFiles(mine.profile_id)).toEqual([]);
  });

  it("refuses a kind it doesn't take, one that never arrived, and a grant that ran out", async () => {
    const ask = (name: string, bytes: unknown, now?: Date) =>
      grantUpload({ profileId: mine.profile_id, name, bytes, mint, ...(now ? { now } : {}) });
    expect(await refusal(ask("run.exe", 5))).toBe("type");
    expect(await refusal(ask("menu.pdf", "5"))).toBe("empty");
    expect(await refusal(ask("menu.pdf", 1e12))).toBe("too_big");
    const grant = await ask("menu.pdf", PDF.byteLength);
    const confirm = (id: string) => confirmUpload({ profileId: mine.profile_id, id, store });
    expect(await refusal(confirm(grant.id))).toBe("not_arrived");
    const old = await ask(
      "menu.pdf",
      PDF.byteLength,
      new Date(Date.now() - UPLOAD_GRANT_MS - 1000),
    );
    store.objects.set(old.pathname, { body: PDF, content_type: "application/pdf" });
    expect(await refusal(confirm(old.id))).toBe("expired");
  });

  it("holds the number of files and their size together, even sent all at once", async () => {
    const asks = Array.from({ length: UPLOAD_LIMITS.files + 3 }, (_, i) =>
      refusal(grantUpload({ profileId: mine.profile_id, name: `${i}.csv`, bytes: 5, mint })),
    );
    const out = await Promise.all(asks);
    expect(out.filter((o) => o === "taken")).toHaveLength(UPLOAD_LIMITS.files);
    expect(out.filter((o) => o === "too_many")).toHaveLength(3);

    const video = UPLOAD_LIMITS.video_bytes;
    const one = () =>
      refusal(grantUpload({ profileId: theirs.profile_id, name: "a.mp4", bytes: video, mint }));
    expect([await one(), await one(), await one()]).toEqual(["taken", "taken", "no_room"]);
  });

  it("a grant taken back gives its place back, and still counts towards the day's own limit", async () => {
    const b = await business();
    const video = UPLOAD_LIMITS.video_bytes;
    const again = async () => {
      const grant = await grantUpload({
        profileId: b.profile_id,
        name: "a.mp4",
        bytes: video,
        mint,
      });
      expect(await removeFile(b.profile_id, grant.id, store)).toBe(true);
    };
    // Three tries at one large video, none of them kept: no "remove one first".
    for (let i = 0; i < 3; i += 1) await again();
    let refused: string | undefined;
    let taken = 3;
    while (refused === undefined && taken < 60) {
      refused = await again().then(
        () => undefined,
        (e: { code?: string }) => e.code,
      );
      if (refused === undefined) taken += 1;
    }
    expect(refused).toBe("wait");
    expect(taken * video).toBeLessThanOrEqual(REMOVED_LIMITS.bytes);
  });

  it("names the screen that reads a statement or a stock list, and none for the rest", () => {
    expect(readerFor("text/csv", text("Date;Description;Balance\n"))).toBe("bank_statement");
    expect(readerFor("text/csv", text("item,on hand\nMug,4"))).toBe("stock");
    expect(readerFor("text/csv", text("colour,size\nred,M"))).toBeNull();
    expect(readerFor("text/plain", text("Date;Balance\n"))).toBeNull();
  });
});

describe("whose file it is", () => {
  it("another business can't open, confirm or remove it", async () => {
    const file = await save(mine.profile_id);
    expect(await openFile(theirs.profile_id, file.id, store)).toBeNull();
    expect(await removeFile(theirs.profile_id, file.id, store)).toBe(false);
    expect(await refusal(confirmUpload({ profileId: theirs.profile_id, id: file.id, store }))).toBe(
      "not_arrived",
    );
    expect(await savedFiles(theirs.profile_id)).toEqual([]);
    const opened = await openFile(mine.profile_id, file.id, store);
    expect(opened?.name).toBe("menu.pdf");
    expect(await new Response(opened!.body).text()).toBe("%PDF-1.7 menu");
    expect(await openFile(mine.profile_id, "not-an-id", store)).toBeNull();
  });
});

describe("the answer", () => {
  const answer = (action: Parameters<typeof submitAnswer>[3]) =>
    submitAnswer(mine.account_id, mine.profile_id, "14.1", action);
  const recorded = () => readCurrentField<{ file_ids: string[] }>(mine.profile_id, UPLOADS_KEY);

  it("is refused with no file saved, records the saved ones, and follows what is removed", async () => {
    await expect(answer({ kind: "value", wire: { file_ids: ["made-up"] } })).rejects.toMatchObject({
      status: 422,
    });
    const a = await save(mine.profile_id, "a.pdf");
    const b = await save(mine.profile_id, "b.pdf");
    const res = await answer({ kind: "value", wire: { file_ids: ["made-up"] } });
    expect(res.chip.display).toBe("2 files");
    expect((await recorded())?.value).toEqual({ file_ids: [a.id, b.id] });

    await removeFile(mine.profile_id, a.id, store);
    expect((await recorded())?.value).toEqual({ file_ids: [b.id] });
    expect(store.objects.size).toBe(1);
    // The last one gone: the question is open again, not answered with nothing.
    await removeFile(mine.profile_id, b.id, store);
    expect((await recorded())?.status).toBe("unasked");
    expect(store.objects.size).toBe(0);
  });

  it("follows files removed at the same moment, and none of them fails", async () => {
    for (let round = 0; round < 4; round += 1) {
      const [a, b, c] = [
        await save(mine.profile_id),
        await save(mine.profile_id),
        await save(mine.profile_id),
      ];
      await answer({ kind: "value", wire: null });
      const both = [a, b].map((f) => removeFile(mine.profile_id, f.id, store));
      expect(await Promise.all(both)).toEqual([true, true]);
      expect((await recorded())?.value).toEqual({ file_ids: [c.id] });
      await removeFile(mine.profile_id, c.id, store);
    }
  });

  it("opens again once answered, takes more files, and is never skipped over them (TASKS-TEDI 104)", async () => {
    const opened = async (id: string) =>
      (await getIntakeState(mine.account_id, mine.profile_id, id)).question?.id;
    const a = await save(mine.profile_id, "a.pdf");
    await answer({ kind: "value", wire: null });
    expect(await opened("14.1")).toBe("14.1");
    const b = await save(mine.profile_id, "b.pdf");
    await answer({ kind: "value", wire: null });
    expect((await recorded())?.value).toEqual({ file_ids: [a.id, b.id] });
    await expect(answer({ kind: "skip" })).rejects.toMatchObject({ status: 409 });
    expect((await recorded())?.status).toBe("answered");
    for (const f of [a, b]) await removeFile(mine.profile_id, f.id, store);
  });

  it("a skip stays a skip when a file is removed later", async () => {
    const f = await save(mine.profile_id);
    await answer({ kind: "skip" });
    await removeFile(mine.profile_id, f.id, store);
    expect((await recorded())?.status).toBe("skipped");
  });
});

describe("nothing is left behind", () => {
  it("a deleted business's files leave storage with the upkeep", async () => {
    const gone = await business();
    await save(gone.profile_id);
    await save(mine.profile_id);
    expect(store.objects.size).toBe(2);
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, gone.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, gone.profile_id));
    expect(await purgeFiles(store)).toEqual({ deleted: 1, left: 0 });
    expect([...store.objects.keys()].every((k) => k.includes(mine.profile_id))).toBe(true);
    expect(await savedFiles(mine.profile_id)).toHaveLength(1);
  });

  it("bytes that land after their row is gone leave storage too, once their grant has run out", async () => {
    const gone = await business();
    const grant = (profileId: string) =>
      grantUpload({ profileId, name: "a.pdf", bytes: PDF.byteLength, mint });
    const removed = await grant(mine.profile_id);
    const orphan = await grant(gone.profile_id);
    await removeFile(mine.profile_id, removed.id, store);
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, gone.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, gone.profile_id));
    await purgeFiles(store);
    for (const { pathname } of [removed, orphan]) {
      store.objects.set(pathname, { body: PDF, content_type: "application/pdf" });
    }
    const after = new Date(Date.now() + 2 * UPLOAD_GRANT_MS + 1000);
    expect(await purgeFiles(store, after)).toEqual({ deleted: 2, left: 0 });
    expect(store.objects.size).toBe(0);
    // Nothing more can come: the lines are gone as well.
    expect(await db.select().from(uploadedFileRemovals)).toEqual([]);
  });

  it("a delete the store refused is tried again, and an abandoned upload is cleared", async () => {
    const f = await save(mine.profile_id);
    const down: PrivateFileStore = {
      ...store,
      del: async () => {
        throw new Error("down");
      },
    };
    expect(await removeFile(mine.profile_id, f.id, down)).toBe(true);
    expect(store.objects.size).toBe(1);
    const old = await grantUpload({
      profileId: mine.profile_id,
      name: "b.pdf",
      bytes: PDF.byteLength,
      mint,
      now: new Date(Date.now() - 3 * UPLOAD_GRANT_MS),
    });
    store.objects.set(old.pathname, { body: PDF, content_type: "application/pdf" });
    const fresh = await grantUpload({
      profileId: mine.profile_id,
      name: "c.pdf",
      bytes: PDF.byteLength,
      mint,
    });
    store.objects.set(fresh.pathname, { body: PDF, content_type: "application/pdf" });
    expect(await purgeFiles(store)).toEqual({ deleted: 2, left: 0 });
    expect([...store.objects.keys()]).toEqual([fresh.pathname]);
  });
});

describe("where files are kept", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("is the private store or this machine, never the public one, and nothing in production without it", () => {
    const at = (env: Record<string, string>) => {
      process.env = { ...saved, PRIVATE_BLOB_READ_WRITE_TOKEN: "", ...env } as NodeJS.ProcessEnv;
      return configuredFileStore();
    };
    expect(at({ NODE_ENV: "test" })?.kind).toBe("local_disk");
    expect(at({ NODE_ENV: "production", BLOB_READ_WRITE_TOKEN: "public" })).toBeNull();
    const prod = at({ NODE_ENV: "production", PRIVATE_BLOB_READ_WRITE_TOKEN: "x" });
    expect(prod?.kind).toBe("vercel_blob_private");
    expect(uploadMode(true, prod)).toBe("blob");
    expect(uploadMode(false, prod)).toBe("sign_in");
    expect(uploadMode(true, null)).toBe("off");
  });

  it("the machine's own store takes only the paths ScaleX makes", async () => {
    const disk = localDiskFileStore();
    await expect(disk.open("uploads/../../package.json")).rejects.toThrow();
    await expect(disk.put!("/etc/passwd", PDF)).rejects.toThrow();
  });
});
