// What a person tells ScaleX on their own (TASKS-TEDI 173 to 175): kept as a
// fact of its own, changed and taken back without losing what it said.

import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { fieldRecords } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { bootstrapIntake } from "../intake/service";
import { addNote, changeNote, notesOf, removeNote } from "./store";

describe("a note in the facts", () => {
  let profileId: string;
  beforeAll(async () => {
    await loadBank("specs/question-bank-v1.json");
    profileId = (await bootstrapIntake()).profile_id;
  });

  it("is a fact with its source, and remembers what it was said about", async () => {
    const note = await addNote({
      profileId,
      words: "We tried this last summer",
      kind: "note",
      about: "Nobody sees your work",
    });
    expect(await notesOf(profileId)).toMatchObject([
      { key: note.key, words: "We tried this last summer", about: "Nobody sees your work" },
    ]);
    const [row] = await db
      .select()
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), eq(fieldRecords.field_key, note.key)));
    expect(row).toMatchObject({ status: "answered", source: { kind: "owner_input" } });
  });

  it("said twice is one", async () => {
    await addNote({ profileId, words: " We tried this last summer ", kind: "note" });
    expect(await notesOf(profileId)).toHaveLength(1);
  });

  it("keeps its earlier words when it is changed or taken back (rule 3)", async () => {
    const [note] = await notesOf(profileId);
    await changeNote(profileId, note!.key, "We tried it in spring");
    expect((await notesOf(profileId))[0]!.words).toBe("We tried it in spring");
    await removeNote(profileId, note!.key);
    expect(await notesOf(profileId)).toEqual([]);
    const rows = await db
      .select({ value: fieldRecords.value })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), eq(fieldRecords.field_key, note!.key)));
    expect(rows.map((r) => r.value)).toContain("We tried this last summer");
    await expect(removeNote(profileId, note!.key)).rejects.toMatchObject({ code: "gone" });
  });

  it("changes nothing that isn't a note", async () => {
    await expect(changeNote(profileId, "identity.trading_name", "x")).rejects.toMatchObject({
      code: "gone",
    });
  });
});
