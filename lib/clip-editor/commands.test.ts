// The editor's list of commands, run without a browser: what a button, a key
// and a menu all call. Each does what it says, one step back undoes it, and a
// project saved and opened again is the same project.

import { beforeEach, describe, expect, it } from "vitest";
import { checkDocument } from "../clips/document";
import type { Stage } from "./stage";
import { TEST_FILES, openStage, openTestProject } from "./stage";

const [VIDEO, PHOTO, SONG] = TEST_FILES.map((f) => f.id) as [string, string, string];
const FILES = new Set([VIDEO, PHOTO, SONG]);

let stage: Stage;
/** The items on the timeline, in order, each as [kind, start, length, start in the file]. */
const timeline = () =>
  JSON.parse(
    stage.run<string>(
      `JSON.stringify(S.items.filter((a) => a.kind === "clip").sort((a, b) => a.at - b.at).map((a) => [a.src, +a.at.toFixed(3), +a.dur.toFixed(3), +a.in.toFixed(3)]))`,
    ),
  ) as [string, number, number, number][];
const ids = () =>
  stage
    .run<string>(
      `S.items.filter((a) => a.kind === "clip").sort((a, b) => a.at - b.at).map((a) => a.id).join()`,
    )
    .split(",");
/** As a person does it: with its step in History. */
const press = (name: string, args: object = {}) =>
  stage.run(`run(${JSON.stringify(name)}, ${JSON.stringify(args)})`);
const doc = () => stage.run<string>("docNow().text");

beforeEach(async () => {
  stage = openStage();
  await openTestProject(stage);
  press("item.add", { src: VIDEO, at: 0, in: 1, dur: 6 });
  press("item.add", { src: PHOTO, at: 6, dur: 3 });
});

describe("the list of commands", () => {
  it("adds clips one after the other", () => {
    expect(timeline()).toEqual([
      [VIDEO, 0, 6, 1],
      [PHOTO, 6, 3, 0],
    ]);
  });

  it("splits a clip where it is told, and the halves go on from each other", () => {
    press("item.split", { id: ids()[0], at: 2 });
    expect(timeline()).toEqual([
      [VIDEO, 0, 2, 1],
      [VIDEO, 2, 4, 3],
      [PHOTO, 6, 3, 0],
    ]);
  });

  it("trims an end, and the main track closes up", () => {
    press("item.trim", { id: ids()[0], side: "end", to: 4 });
    expect(timeline()).toEqual([
      [VIDEO, 0, 4, 1],
      [PHOTO, 4, 3, 0],
    ]);
  });

  it("never trims past the end of the file", () => {
    press("item.trim", { id: ids()[0], side: "end", to: 60 });
    const [, , dur, from] = timeline()[0]!;
    expect(from + dur).toBeLessThanOrEqual(12.001);
  });

  it("puts the middle of a transition on the cut, and keeps it inside short shots", () => {
    press("join.put", { id: ids()[1], type: "fade", dur: 0.5 });
    const span = () =>
      JSON.parse(
        stage.run<string>(`JSON.stringify(joinSpan(item(${JSON.stringify(ids()[1])})))`),
      ) as {
        dur: number;
        lead: number;
      };
    expect(span()).toMatchObject({ dur: 0.5, lead: 0.25 });
    press("item.trim", { id: ids()[0], side: "end", to: 0.3 });
    expect(span().dur).toBeCloseTo(0.3, 3);
    // The first shot has nothing before it, so its transition begins where it does.
    press("join.set", { id: ids()[0], type: "fade", dur: 0.2 });
    expect(stage.run(`joinSpan(item(${JSON.stringify(ids()[0])})).lead`)).toBe(0);
  });

  it("cuts in closer, and the next time back out", () => {
    press("item.closer", { at: 2 });
    press("item.closer", { at: 4 });
    const sizes = stage.run<string>(
      `JSON.stringify(S.items.filter((a) => a.kind === "clip").sort((a, b) => a.at - b.at).map((a) => +(a.scale ?? 1).toFixed(3)))`,
    );
    expect(JSON.parse(sizes)).toEqual([1, 1.15, 1, 1]);
    expect(timeline().map((a) => a[1])).toEqual([0, 2, 4, 6]);
  });

  it("moves a clip to another track and leaves the rest", () => {
    press("item.move", { id: ids()[1], at: 1, tr: "v2" });
    const moved = JSON.parse(
      stage.run<string>(
        `JSON.stringify(S.items.filter((a) => a.tr === "v2").map((a) => [a.src, a.at, a.dur]))`,
      ),
    ) as unknown;
    expect(moved).toEqual([[PHOTO, 1, 3]]);
    expect(timeline()[0]).toEqual([VIDEO, 0, 6, 1]);
  });

  it("makes captions from a text, in its words and its order", () => {
    press("caption.make", { text: "Fresh bread\nevery morning", over: "video" });
    const text = stage.run<string>(
      `S.items.filter((a) => a.kind === "text").sort((a, b) => a.at - b.at).map((a) => a.text).join(" ")`,
    );
    expect(text.replace(/\s+/g, " ").toLowerCase()).toBe("fresh bread every morning");
  });

  it("reads the times of an .srt file", () => {
    press("caption.make", {
      text: "1\n00:00:01,000 --> 00:00:02,500\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nthere\n",
    });
    const at = JSON.parse(
      stage.run<string>(
        `JSON.stringify(S.items.filter((a) => a.kind === "text").sort((a, b) => a.at - b.at).map((a) => [+a.at.toFixed(2), a.text]))`,
      ),
    ) as [number, string][];
    expect(at.map(([t]) => t)).toEqual([1, 3]);
  });
});

describe("the beat of a song", () => {
  /** Drums on every beat and a bass note between them, 100 to the minute, beginning at 0.3 s. */
  const song = `(() => {
    const rate = 16000, c = new Float32Array(rate * 24);
    const put = (t, long, f) => {
      for (let i = 0, n = Math.round(t * rate); i < long * rate && n + i < c.length; i++) c[n + i] += f(i / rate);
    };
    for (let t = 0.3; t < 24; t += 0.6) {
      put(t, 0.25, (u) => 0.7 * Math.sin(6.283 * (50 * u + 5 * (1 - Math.exp(-u * 30)))) * Math.exp(-u * 12));
      put(t + 0.3, 0.25, (u) => 0.35 * Math.sin(6.283 * 110 * u) * Math.exp(-u * 6));
    }
    return c;
  })()`;

  it("is on the drums and not on the bass between them", () => {
    const found = JSON.parse(
      stage.run<string>(`JSON.stringify(beats(${song}, 16000))`),
    ) as number[];
    expect(found.length).toBeGreaterThan(36);
    for (const t of found) {
      const off = (t - 0.3) / 0.6;
      expect(Math.abs(off - Math.round(off)) * 0.6, String(t)).toBeLessThan(0.03);
    }
    expect(stage.run(`tempo(beats(${song}, 16000))`)).toBe(100);
  });

  it("is not found where there is none", () => {
    expect(stage.run("beats(new Float32Array(16000 * 20), 16000).length")).toBe(0);
  });
});

describe("undo", () => {
  it("takes back each step, and puts it on again", () => {
    const seen = [doc()];
    const first = ids()[0];
    for (const [name, args] of [
      ["item.split", { id: first, at: 2 }],
      ["item.trim", { id: first, side: "end", to: 1 }],
      ["caption.make", { text: "One line" }],
      ["fx.add", { id: first, type: "blur" }],
      ["project.shape", { ratio: "1:1" }],
    ] as const) {
      press(name, args);
      expect(doc(), name).not.toBe(seen.at(-1));
      seen.push(doc());
    }
    for (let i = seen.length - 2; i >= 0; i--) {
      press("edit.undo");
      expect(JSON.parse(doc()), `back to ${i}`).toEqual(JSON.parse(seen[i]!));
    }
    for (let i = 1; i < seen.length; i++) {
      press("edit.redo");
      expect(JSON.parse(doc()), `on to ${i}`).toEqual(JSON.parse(seen[i]!));
    }
  });
});

describe("saving and opening again", () => {
  /** One of nearly everything, so nothing is lost on the way. */
  const fill = () => {
    const first = ids()[0];
    press("item.split", { id: first, at: 2 });
    press("join.put", { id: ids()[1], type: "fade", dur: 0.5 });
    press("fx.add", { id: first, type: "glow" });
    press("grade.set", { id: first, set: { exp: 0.2 } });
    press("mask.add", { id: first, shape: "ellipse" });
    press("graph.set", {
      id: first,
      path: "scale",
      points: [
        { t: 0, v: 1 },
        { t: 1, v: 1.4, h: 0.5 },
      ],
    });
    press("item.add", { src: SONG, at: 0 });
    press("caption.make", { text: "Fresh bread every morning" });
    press("text.add", { text: "Now open" });
    press("shape.add", { shape: "arrow" });
    press("desk.add", { on: "master", type: "reverb" });
    press("marker.add", { at: 3, name: "here" });
    press("project.shape", { ratio: "4:5" });
    press("fx.save", { name: "Mine" });
  };

  it("gives the same project, and the server takes it", async () => {
    fill();
    const saved = JSON.parse(doc()) as { items: unknown[] };
    expect(saved.items.length).toBeGreaterThan(6);
    expect(() => checkDocument(saved, FILES)).not.toThrow();

    const other = openStage();
    await openTestProject(other, saved);
    expect(JSON.parse(other.run<string>("docNow().text"))).toEqual(saved);
    // And a new thing there takes no name that is in use.
    other.run(`run("text.add", { text: "Another" })`);
    const names = other.run<string>("S.items.map((a) => a.id).join()").split(",");
    expect(new Set(names).size).toBe(names.length);
  });

  it("names a picture inside letters like any other file, so it is kept and counted", async () => {
    press("text.add", { text: "Inside", at: 0 });
    stage.run(
      `S.items.find((a) => a.text === "Inside").style.pic = media.find((m) => m.kind === "image").id`,
    );
    const saved = JSON.parse(doc()) as { items: { text?: string; style?: { src?: string } }[] };
    const style = saved.items.find((i) => i.text === "Inside")!.style!;
    expect(FILES.has(style.src!)).toBe(true);
    expect(style).not.toHaveProperty("pic");
    const other = openStage();
    await openTestProject(other, saved);
    expect(other.run(`S.items.find((a) => a.text === "Inside").style.pic`)).toBe(style.src);
  });

  it("sends the change with the version it was made from, and says Saved", async () => {
    stage.answer((_, method) =>
      method === "PUT" ? { status: 200, data: { version: 2 } } : { status: 200 },
    );
    expect(await stage.run<Promise<boolean>>("saveNow()")).toBe(true);
    const put = [...stage.sent].reverse().find((q) => q.method === "PUT");
    expect(put?.body).toMatchObject({ version: 1, by: "person", title: "A test" });
    expect(stage.run("Store.version")).toBe(2);
    expect(stage.run("Store.state")).toBe("saved");
  });

  it("asks for a version to be kept only when the person does", async () => {
    stage.answer(() => ({ status: 200, data: { version: 2 } }));
    await stage.run<Promise<boolean>>("saveNow()");
    press("marker.add", { at: 4, name: "later" });
    await stage.run<Promise<boolean>>(`saveNow("Before the music")`);
    const puts = stage.sent.filter((q) => q.method === "PUT").map((q) => q.body);
    expect(puts[0]).not.toHaveProperty("keep");
    expect(puts[1]).toMatchObject({ keep: true, name: "Before the music" });
  });

  it("keeps working without a line and says so; nothing is dropped", async () => {
    stage.answer(() => ({ status: 0 }));
    const before = doc();
    expect(await stage.run<Promise<boolean>>("saveNow()")).toBe(false);
    expect(stage.run("Store.state")).toBe("offline");
    expect(doc()).toBe(before);
    expect(stage.run("Store.version")).toBe(1);
  });

  it("never writes over another device's save: it asks", async () => {
    stage.answer((_, method) =>
      method === "PUT"
        ? { status: 409, data: { version: 7, updated_at: "2026-12-31T10:00:00Z" } }
        : { status: 200, data: { project: { doc: {}, version: 7 }, files: [] } },
    );
    await stage.run<Promise<unknown>>("saveNow()");
    expect(stage.run("Store.state")).toBe("conflict");
    stage.sent.length = 0;
    await stage.run<Promise<unknown>>("saveNow()");
    expect(stage.sent).toEqual([]);
  });
});
