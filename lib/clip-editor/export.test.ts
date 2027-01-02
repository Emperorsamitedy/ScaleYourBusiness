// What the export says and does before it makes a file, and what a project file
// from elsewhere may bring in.

import { beforeEach, describe, expect, it } from "vitest";
import type { Stage } from "./stage";
import { TEST_FILES, openStage, openTestProject } from "./stage";

const [VIDEO, PHOTO] = TEST_FILES.map((f) => f.id) as [string, string];
let stage: Stage;
const json = <T>(code: string): T => JSON.parse(stage.run<string>(`JSON.stringify(${code})`)) as T;

beforeEach(async () => {
  stage = openStage();
  await openTestProject(stage);
  stage.run(`run("item.add", { src: "${VIDEO}", at: 0, in: 0, dur: 4 })`);
  stage.run(`run("item.add", { src: "${PHOTO}", at: 4, dur: 2 })`);
});

describe("clips that aren't here", () => {
  const set = (id: string, more: string) => stage.run(`Object.assign(src("${id}"), ${more})`);
  const checks = () =>
    json<{ id: string; level: string; text: string }[]>(
      "expChecks(expView()).map(({ id, level, text }) => ({ id, level, text }))",
    );
  const left = () => json<{ lost: string[]; soon: string[] }>("expLost(JSON.parse(snap()))");

  it("are told apart in the same way by the checks and by the export", () => {
    set(VIDEO, `{ url: "blob:v", el: null, lost: false }`);
    set(PHOTO, `{ url: "blob:p", lost: false }`);
    expect(left()).toEqual({ lost: [], soon: [] });
    expect(checks().find((c) => c.id === "lost")?.level).toBe("ok");

    set(VIDEO, `{ url: null, el: null }`);
    expect(left()).toEqual({ lost: [], soon: [TEST_FILES[0]!.name] });
    stage.run("EX.view = null");
    expect(checks().filter((c) => ["lost", "soon"].includes(c.id))).toEqual([
      { id: "soon", level: "look", text: expect.stringContaining(TEST_FILES[0]!.name) as string },
    ]);

    set(PHOTO, `{ lost: true }`);
    stage.run("EX.view = null");
    expect(left()).toEqual({ lost: [TEST_FILES[1]!.name], soon: [TEST_FILES[0]!.name] });
    expect(checks().find((c) => c.id === "lost")?.level).toBe("bad");
  });

  it("are waited for while they are being prepared, until the person leaves them out", async () => {
    set(VIDEO, `{ url: null, el: null, lost: false }`);
    const job = `{ was: snap(), stop: false, without: false }`;
    const stages = await stage.run<Promise<string>>(`(async () => {
      const job = ${job}, said = [];
      globalThis.note = () => undefined;
      globalThis.setTimeout = (fn, ms) => { if (ms !== 700) return 0; said.push(job.stage); if (said.length > 2) job.without = true; queueMicrotask(fn); return 1; };
      await expWaitFor(job);
      return said.length + "|" + said[0] + "|" + (job.waits === null);
    })()`);
    expect(stages).toMatch(/^3\|.*being prepared.*\|true$/);
    await expect(
      stage.run<Promise<unknown>>(`expWaitFor({ ...${job}, stop: true })`),
    ).rejects.toThrow();
  });
});

describe("the question whether AI made a clip", () => {
  const ASKS = "Did AI make one of your clips?";
  const queue = (job = "") => {
    stage.run(
      `EX.jobs = [{ id: "j", name: "a video", state: "done", o: { ...EXP_BASE }, plan: { total: 6 }, files: [{ video: true, ext: "mp4" }], was: snap(), size: 1, took: 1, ${job} }]`,
    );
    return stage.run<string>("PANELS.export.html()");
  };
  const ai = (id: string, on: boolean) => stage.run(`src("${id}").ai = ${on}`);

  it("stands above a finished video until a clip in it is marked", () => {
    expect(queue()).toContain(ASKS);
    ai(PHOTO, true);
    expect(queue()).not.toContain(ASKS);
    ai(PHOTO, false);
    expect(queue(`used: { href: "/content" }`)).not.toContain(ASKS);
  });

  it("looks at the clips in that video, not at the others", () => {
    stage.run(`run("item.remove", { ids: [S.items.find((i) => i.src === "${PHOTO}").id] })`);
    ai(PHOTO, true);
    expect(queue()).toContain(ASKS);
    ai(VIDEO, true);
    expect(queue()).not.toContain(ASKS);
  });
});

describe("large copies", () => {
  it("leave the page when no file needs them", () => {
    stage.run(`src("${VIDEO}").fullUrl = "blob:full"; src("${PHOTO}").fullEl = {}; freeFull()`);
    expect(stage.run(`src("${VIDEO}").fullUrl || src("${PHOTO}").fullEl`)).toBeNull();
  });
});

describe("a project file from elsewhere", () => {
  const BAD = `"><img src=x onerror=alert(1)>`;
  const file = (change: string) =>
    stage.run<string>(`(() => {
      const P = JSON.parse(snap());
      (${change})(P);
      return JSON.stringify({ app: "ScaleX clip editor", project: P, library: [], settings: { mine: [] } });
    })()`);
  const openIt = (text: string) => stage.run<Promise<unknown>>(`expOpen(${JSON.stringify(text)})`);

  it("opens, with its colours as colours", async () => {
    await openIt(file(`(P) => { P.items[0].c = ${JSON.stringify(BAD)}; P.back = "#112233"; }`));
    expect(stage.run("S.items.length")).toBe(2);
    expect(stage.run("S.items[0].c")).toBe("#ffffff");
    expect(stage.run("S.back")).toBe("#112233");
  });

  it("is refused with an id that isn't one", async () => {
    await expect(
      openIt(file(`(P) => { P.items[0].id = ${JSON.stringify(BAD)}; }`)),
    ).rejects.toThrow();
  });

  it("puts nothing of its own into the page, wherever a value ends up", () => {
    stage.run(`S.sel = [S.items[0].id]; S.back = ${JSON.stringify(BAD)};
      EX.o.cardC = EX.o.cardInk = EX.o.fadeC = EX.o.markText = EX.o.startText = ${JSON.stringify(BAD)};
      Object.assign(EX.o, { startOn: true, endOn: true, fadeIn: 1, mark: "text" })`);
    for (const p of stage.run<string>("Object.keys(PANELS).join()").split(","))
      expect(stage.run<string>(`PANELS["${p}"].html()`), p).not.toContain("<img src=x");
  });
});

describe("what a person keeps", () => {
  it("is refused when the project is full, and not dropped without a word", () => {
    stage.run(
      `S.presets = Array.from({ length: MOST_KEPT }, (_, n) => ({ name: "k" + n, fx: [] })); S.sel = [S.items[0].id]`,
    );
    stage.run(`call("fx.add", { type: Object.keys(FX)[0] })`);
    for (const c of [
      `call("fx.save", { name: "one more" })`,
      `call("export.keep", { name: "one more" })`,
      `call("media.part", { src: "${VIDEO}", in: 0, out: 2 })`,
      `(() => { const a = call("text.add", { text: "hello" }); return call("text.keep", { id: a.id, name: "one more" }); })()`,
    ])
      expect(() => stage.run(c), c).toThrow(/200/);
    // The same name again takes no more room.
    expect(() =>
      stage.run(`S.sel = [S.items[0].id]; call("fx.save", { name: "k1" })`),
    ).not.toThrow();
  });
});
