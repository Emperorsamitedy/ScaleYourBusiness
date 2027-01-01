// Dated marks: the newest time wins, one name never reads another's, and a
// mark set again since it was read is not taken away.

import "dotenv/config";
import { afterAll, describe, expect, it } from "vitest";
import { clearMark, marksUnder, readMark, setMark } from "./marks";

const start = `test-${crypto.randomUUID()}:`;
const at = (iso: string) => new Date(iso);

afterAll(async () => {
  for (const mark of await marksUnder(start)) await clearMark(mark.name);
});

describe("a dated mark", () => {
  it("says when it last happened, and null when it never has", async () => {
    expect(await readMark(`${start}run`)).toBeNull();
    await setMark(`${start}run`, at("2026-12-30T10:00:00Z"));
    await setMark(`${start}run`, at("2026-12-30T11:00:00Z"));
    expect(await readMark(`${start}run`)).toEqual(at("2026-12-30T11:00:00Z"));
    expect(await readMark(`${start}ru`)).toBeNull();
  });

  it("lists those under a name, newest first, and reads an underscore as itself", async () => {
    await setMark(`${start}a_1`, at("2026-12-29T10:00:00Z"));
    await setMark(`${start}a_2`, at("2026-12-30T10:00:00Z"));
    await setMark(`${start}ax3`, at("2026-12-31T10:00:00Z"));
    expect((await marksUnder(`${start}a_`)).map((m) => m.name)).toEqual([
      `${start}a_2`,
      `${start}a_1`,
    ]);
  });

  it("is taken away only while it still says the time that was read", async () => {
    const read = at("2026-12-30T10:00:00Z");
    await setMark(`${start}kept`, read);
    await setMark(`${start}kept`, at("2026-12-30T12:00:00Z"));
    await clearMark(`${start}kept`, read);
    expect(await readMark(`${start}kept`)).not.toBeNull();
    await clearMark(`${start}kept`, at("2026-12-30T12:00:00Z"));
    expect(await readMark(`${start}kept`)).toBeNull();
  });
});
