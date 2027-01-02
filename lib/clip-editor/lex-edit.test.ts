// Lex's edits in the page, without a browser and without a model: a list of
// changes is made whole or not at all, one request is one step back, what the
// person does in between is theirs, and a wrong id or a broken rule says so.

import { beforeEach, describe, expect, it } from "vitest";
import { checkDocument } from "../clips/document";
import { READY } from "../clips/lex/prompt";
import words from "../../public/clip-editor/words/en.json";
import { LEX_NAMED, lexWords } from "./lex-words";
import { LEX_SCRIPTS, editorPage } from "./page";
import type { Stage } from "./stage";
import { TEST_FILES, openStage, openTestProject } from "./stage";

const [VIDEO, PHOTO, SONG] = TEST_FILES.map((f) => f.id) as [string, string, string];
let stage: Stage;

interface Gave {
  text: string;
  picture?: string;
  error?: boolean;
}
type Said = Record<string, unknown> & { refused?: string | string[]; done?: { id?: string }[] };
const TURN = `({ key: "lex-1", name: "Lex: a request", seen: lexMark(), steps: [], undo: [], redo: [], changes: 0, stop: false })`;
/** One tool call, as the tab runs it. */
const tool = async (name: string, input: object = {}): Promise<Said & { error: boolean }> => {
  const r = await stage.run<Promise<Gave>>(`lexTool(turn, "${name}", ${JSON.stringify(input)})`);
  return { ...(JSON.parse(r.text) as Said), error: r.error === true };
};
const change = (
  name: string,
  id: string,
  args: Record<string, unknown> = {},
  more: object = {},
) => ({
  do: name,
  id,
  args: Object.entries(args).map(([k, v]) => ({ k, v })),
  points: [],
  say: `${name} on ${id}`,
  ...more,
});
const clips = () =>
  JSON.parse(
    stage.run<string>(
      `JSON.stringify(S.items.filter((a) => a.kind === "clip").sort((a, b) => a.at - b.at).map((a) => ({ id: a.id, src: a.src, at: +a.at.toFixed(2), dur: +a.dur.toFixed(2) })))`,
    ),
  ) as { id: string; src: string; at: number; dur: number }[];
const snap = () => stage.run<string>("snap()");
const steps = () => stage.run<number>("past.length");
const why = (r: Said) => [r.refused].flat().join(" ");

beforeEach(async () => {
  stage = openStage({ lex: true });
  await openTestProject(stage);
  stage.run(`run("item.add", { src: "${VIDEO}", at: 0, in: 1, dur: 6 })`);
  stage.run(`run("item.add", { src: "${PHOTO}", at: 6, dur: 3 })`);
  stage.run(`globalThis.turn = ${TURN}`);
});

describe("a list of changes", () => {
  it("is made, in order, and gives back the ids and the numbers", async () => {
    const [a] = clips();
    const r = await tool("edit_clips", {
      changes: [
        change("item.trim", a!.id, { side: "end", to: 2.5 }),
        change("item.add", "", { src: VIDEO, in: 8, dur: 2 }),
      ],
    });
    expect(r.error).toBe(false);
    expect(r.done).toHaveLength(2);
    expect(clips().map((c) => c.dur)).toEqual([2.5, 3, 2]);
    expect(r.numbers).toMatchObject({ length: 7.5, shots: 3 });
    expect(
      checkDocument(JSON.parse(stage.run<string>("docNow().text")), new Set([VIDEO, PHOTO, SONG])),
    ).toBeTruthy();
  });

  it("is not made at all when one of them is wrong, and says which", async () => {
    const was = snap();
    const [a] = clips();
    const r = await tool("edit_clips", {
      changes: [
        change("item.trim", a!.id, { side: "end", to: 2.5 }),
        change("item.remove", "nobody"),
      ],
    });
    expect(r).toMatchObject({ error: true, nothing_changed: true, change: 2 });
    expect(why(r)).toMatch(/no item "nobody"/);
    expect(snap()).toBe(was);
    expect(steps()).toBe(2);
  });

  it.each([
    ["a command of another tool", "edit_text", "item.remove", {}, /no change called/],
    ["a command that is the person's", "edit_clips", "export.start", {}, /no change called/],
    ["deleting a file", "edit_clips", "media.remove", { src: VIDEO }, /no change called/],
    ["a setting there isn't", "edit_clips", "item.set", { "set.evil": 1 }, /no "evil"/],
    [
      "a setting of every object",
      "edit_clips",
      "item.set",
      { "set.__proto__": 1 },
      /no such setting/,
    ],
    ["a number out of range", "edit_clips", "item.set", { "set.speed": 90 }, /speed goes from/],
    ["words for a number", "edit_clips", "item.set", { "set.speed": "fast" }, /takes a number/],
    ["an effect there isn't", "edit_look", "fx.add", { type: "sparkle-rain" }, /no effect called/],
    ["a file there isn't", "edit_clips", "item.replace", { src: "nofile" }, /no file "nofile"/],
  ])("refuses %s", async (_, name, command, args, said) => {
    const was = snap();
    const r = await tool(name, { changes: [change(command, clips()[0]!.id, args)] });
    expect(r.error).toBe(true);
    expect(why(r)).toMatch(said);
    expect(snap()).toBe(was);
  });

  it("leaves a track alone that the person locked", async () => {
    stage.run(`track(mainTrack().id).lock = true`);
    const r = await tool("edit_clips", { changes: [change("item.remove", clips()[0]!.id)] });
    expect(why(r)).toMatch(/locked/);
  });

  it.each([
    [
      "taken away with others",
      "edit_clips",
      () => change("item.remove", "", { ids: clips()[0]!.id }),
    ],
    ["with a new shot on it", "edit_clips", () => change("item.add", "", { src: VIDEO, dur: 2 })],
    [
      "through every shot at once",
      "edit_look",
      () => change("fx.everywhere", "", { type: "grain" }),
    ],
    [
      "by its own settings",
      "edit_clips",
      () => change("track.set", "", { tr: "v1", "set.mute": true }),
    ],
    [
      "by being unlocked",
      "edit_clips",
      () => change("track.set", "", { tr: "v1", "set.lock": false }),
    ],
  ])("nor is anything on it changed %s", async (_, name, one) => {
    stage.run(`track(mainTrack().id).lock = true; turn.seen = lexMark()`);
    const was = snap();
    const r = await tool(name, { changes: [one()] });
    expect(r).toMatchObject({ error: true, nothing_changed: true });
    expect(why(r)).toMatch(/lock/);
    expect(snap()).toBe(was);
  });

  it("nor is a locked track removed, and the others still can be changed", async () => {
    stage.run(`run("track.add", { kind: "audio" }); S.tracks.at(-1).lock = true`);
    stage.run(`turn.seen = lexMark()`);
    const id = stage.run<string>("S.tracks.find((t) => t.lock).id");
    const r = await tool("edit_clips", { changes: [change("track.remove", "", { tr: id })] });
    expect(why(r)).toMatch(new RegExp(`track ${id}, which the person has locked`));
    const ok = await tool("edit_clips", { changes: [change("item.remove", clips()[0]!.id)] });
    expect(ok.error).toBe(false);
  });

  it.each([
    ["longer than a video may be", { src: PHOTO, dur: 5000 }],
    ["of no length", { src: PHOTO, dur: 0 }],
    ["of less than no length", { src: PHOTO, dur: -3 }],
  ])("isn't made when the project couldn't be saved after it: a shot %s", async (_, args) => {
    const was = snap();
    const r = await tool("edit_clips", { changes: [change("item.add", "", args)] });
    expect(r).toMatchObject({ error: true, nothing_changed: true });
    expect(snap()).toBe(was);
  });

  it("leaves a project the server keeps, whatever the numbers were", async () => {
    const files = new Set([VIDEO, PHOTO, SONG]);
    const odd = [-2000, -1, 0, 0.001, 3.3333, 1799.9, 1e5];
    for (const n of odd) {
      const [a] = clips();
      for (const [name, c] of [
        ["edit_clips", change("item.freeze", a!.id, { dur: n })],
        ["edit_clips", change("item.insert", "", { src: VIDEO, in: 1, dur: n, at: 1 })],
        ["edit_clips", change("item.stretch", a!.id, { dur: n })],
        ["edit_clips", change("item.nudge", a!.id, { by: n })],
        ["edit_clips", change("mark.in", "", { at: n })],
        ["edit_clips", change("marker.add", "", { at: n })],
        ["edit_look", change("item.adjust", "", { at: n, dur: n })],
        ["edit_text", change("text.add", "", { text: "Hi", at: n, dur: 2 })],
        ["edit_look", change("shape.add", "", { shape: "star", at: n, dur: 2 })],
      ] as const) {
        await tool(name, { changes: [c] });
        expect(
          () => checkDocument(JSON.parse(snap()), files),
          `${c.do} with ${n} left a project nobody can save`,
        ).not.toThrow();
      }
    }
  });
});

describe("the rules of the craft", () => {
  it("refuse a shot of two frames, and say what would work", async () => {
    const was = snap();
    const r = await tool("edit_clips", {
      changes: [change("item.trim", clips()[1]!.id, { side: "end", to: 6.06 })],
    });
    expect(why(r)).toMatch(/2 frames long .* 0\.1 s or longer/);
    expect(snap()).toBe(was);
  });

  it("refuse words nobody can read in the time", async () => {
    const r = await tool("edit_text", {
      changes: [
        change("text.add", "", {
          ...{ text: "A long line that takes a good while to read through", at: 0, dur: 0.5 },
        }),
      ],
    });
    expect(why(r)).toMatch(/take .* s to read/);
  });

  it("don't hold what was wrong before against a later edit", async () => {
    stage.run(
      `run("text.add", { text: "A long line that takes a good while to read", at: 0, dur: 0.4 })`,
    );
    await tool("read_timeline");
    const r = await tool("edit_clips", {
      changes: [change("item.trim", clips()[0]!.id, { side: "end", to: 3 })],
    });
    expect(r.error).toBe(false);
  });
});

describe("one request and the person", () => {
  it("is one step back, however many edits it took", async () => {
    const was = snap();
    const [a, b] = clips();
    await tool("edit_clips", { changes: [change("item.trim", a!.id, { side: "end", to: 3 })] });
    await tool("edit_clips", { changes: [change("item.remove", b!.id)] });
    expect(steps()).toBe(3);
    stage.run("undo()");
    expect(snap()).toBe(was);
  });

  it("says where each change was made, with its time", async () => {
    await tool("edit_clips", {
      changes: [change("item.trim", clips()[1]!.id, { side: "end", to: 8 })],
    });
    expect(stage.run<string>("JSON.stringify(turn.steps)")).toBe(
      JSON.stringify([{ what: `item.trim on ${clips()[1]!.id}`, id: clips()[1]!.id, t: 6 }]),
    );
  });

  it("refuses an edit made on an older video, and shows the new one", async () => {
    const [a, b] = clips();
    stage.run(`run("item.remove", { id: "${b!.id}" })`);
    const was = snap();
    const r = await tool("edit_clips", {
      changes: [change("item.trim", a!.id, { side: "end", to: 3 })],
    });
    expect(why(r)).toMatch(/person changed the video/);
    expect(r.timeline).toBeTruthy();
    expect(snap()).toBe(was);
    // It has been told now, so the next one goes.
    const again = await tool("edit_clips", {
      changes: [change("item.trim", a!.id, { side: "end", to: 3 })],
    });
    expect(again.error).toBe(false);
  });

  it("never takes back what the person did", async () => {
    const [a, b] = clips();
    await tool("edit_clips", { changes: [change("item.trim", a!.id, { side: "end", to: 3 })] });
    stage.run(`run("item.remove", { id: "${b!.id}" })`);
    await tool("read_timeline");
    const was = snap();
    const r = await tool("history", { changes: [{ do: "edit.undo", args: [], say: "" }] });
    expect(r.error).toBe(true);
    expect(snap()).toBe(was);
  });

  it("takes its own last edit back, and puts it there again", async () => {
    const was = snap();
    await tool("edit_clips", {
      changes: [change("item.trim", clips()[0]!.id, { side: "end", to: 3 })],
    });
    const done = snap();
    await tool("history", { changes: [{ do: "edit.undo", args: [], say: "" }] });
    expect(snap()).toBe(was);
    await tool("history", { changes: [{ do: "edit.redo", args: [], say: "" }] });
    expect(snap()).toBe(done);
  });

  it("does nothing once Stop is pressed, and keeps what is done", async () => {
    await tool("edit_clips", {
      changes: [change("item.trim", clips()[0]!.id, { side: "end", to: 3 })],
    });
    const was = snap();
    stage.run("turn.stop = true");
    const r = await tool("edit_clips", { changes: [change("item.remove", clips()[1]!.id)] });
    expect(why(r)).toBe("stopped");
    expect(snap()).toBe(was);
  });

  it("changes nothing for somebody who may only look", async () => {
    stage.run("Store.can.edit = false");
    const r = await tool("edit_clips", { changes: [change("item.remove", clips()[0]!.id)] });
    expect(why(r)).toMatch(/may look at the project, not change it/);
  });
});

describe("what Lex reads", () => {
  it("has the items, the ids and the numbers, and the files when asked", async () => {
    const t = (await tool("read_timeline")) as unknown as Said & { items: { id: string }[] };
    expect(t.items.map((i) => i.id).sort()).toEqual(
      clips()
        .map((c) => c.id)
        .sort(),
    );
    expect(t.numbers).toMatchObject({ shots: 2, length: 9 });
    const m = (await tool("read_media", { what: "files", search: "" })) as unknown as Said & {
      files: { id: string; card?: unknown }[];
    };
    expect(m.files.map((f) => f.id)).toEqual([VIDEO, PHOTO, SONG]);
  });

  it("names nothing the person named, until they use the name themselves", async () => {
    stage.run(`Object.assign(src("${VIDEO}"), {
      name: "Anna Kovacs kitchen.mov", note: "wants a refund", tags: ["product", "Anna"] })`);
    stage.run(`S.tracks.find((t) => t.kind === "text").name = "For Anna"`);
    stage.run(`run("marker.add", { at: 1, name: "Anna laughs" }); turn.seen = lexMark()`);
    const read = async () =>
      JSON.stringify([
        await tool("read_timeline"),
        await tool("read_media", { what: "files", search: "" }),
      ]);
    const before = await read();
    expect(before).not.toMatch(/anna|refund/i);
    expect(before).toContain('"clip 1"');
    expect(before).toContain('"picture 1"');
    expect(before).toContain('"product":true');
    stage.run(`lexLog.push({ who: "you", text: "Open with anna kovacs kitchen" })`);
    const after = await read();
    expect(after).toContain("Anna Kovacs kitchen.mov");
    expect(after).not.toMatch(/refund|Anna laughs/);
  });

  it("finds effects by a word and gives their settings", async () => {
    const m = (await tool("read_media", {
      what: "effects",
      search: "grain",
    })) as unknown as Said & {
      found: number;
    };
    expect(m.found).toBeGreaterThan(0);
  });

  it("is refused a view and a second that aren't there", async () => {
    expect(why(await tool("look", { view: "sky", at: 0, id: "", from: 0, to: 0 }))).toMatch(
      /view is one of/,
    );
    expect(why(await tool("look", { view: "frame", at: 99, id: "", from: 0, to: 0 }))).toMatch(
      /second between/,
    );
    expect(why(await tool("fly", {}))).toMatch(/no tool called fly/);
  });
});

/* ── The tab, with the server played by the test ── */

/** An answer of the server: its lines, as they come down the wire. */
const lines = (...L: object[]) => ({
  ok: true,
  status: 200,
  body: new Response(L.map((l) => JSON.stringify(l) + "\n").join("")).body,
  json: async () => ({}),
});
const TALK = "99999999-9999-4999-8999-999999999999";
/** Plays the server: one entry a post to /lex that asks Lex something, in order. Gives back what was posted. */
function server(answers: (object | (() => object))[]): Record<string, unknown>[] {
  const posts: Record<string, unknown>[] = [];
  const play = async (url: string, o: { method?: string; body?: string } = {}) => {
    const json = (data: unknown, status = 200) => ({
      ok: status < 300,
      status,
      json: async () => data,
    });
    if (!url.endsWith("/lex")) {
      if (o.method === "PUT") {
        return json({ version: (JSON.parse(o.body!) as { version: number }).version + 1 });
      }
      return json({ files: [], versions: [] });
    }
    if (o.method !== "POST") return json({ cards: {}, talks: [] });
    const body = JSON.parse(o.body!) as Record<string, unknown>;
    posts.push(body);
    if (body.cards || body.stop) return json({ cards: {}, stopped: true });
    const a = answers.shift();
    if (!a) throw new Error("asked once too often");
    return typeof a === "function" ? (a as () => object)() : a;
  };
  stage.run<(f: unknown) => void>("(f) => { fetch = f; }")(play);
  return posts;
}
const say = (text: string, ready?: string) =>
  stage.run<Promise<void>>(`lexSay(${JSON.stringify(text)}, ${JSON.stringify(ready ?? null)})`);
const last = () => stage.run<string>("lexLog.at(-1).text");

describe("the Lex tab", () => {
  beforeEach(() => {
    // Every file has its card already: there is no video to take stills from in here.
    for (const f of TEST_FILES) {
      stage.run(`lexCards["${f.id}"] = { speech: false, shots: [] }`);
    }
    // restFor is a constant of the page: the waiting is taken out in its timers instead.
    stage.run("setTimeout = (f, ms) => (ms === 1200 || ms === 3000 ? (queueMicrotask(f), 1) : 0)");
  });

  it("asks, runs what comes back, answers, and says what was done", async () => {
    const [a] = clips();
    const posts = server([
      lines(
        { t: "talk", id: TALK },
        { t: "tool", id: "t1", name: "edit_clips" },
        {
          t: "calls",
          calls: [
            {
              id: "t1",
              name: "edit_clips",
              input: { changes: [change("item.trim", a!.id, { side: "end", to: 2 })] },
            },
          ],
        },
      ),
      lines(
        { t: "talk", id: TALK },
        { t: "text", s: "I cut " },
        { t: "text", s: "it." },
        { t: "done", text: "I cut it." },
      ),
    ]);
    await say("Make it shorter", "short");
    const asked = posts.filter((p) => !p.cards);
    expect(asked[0]).toMatchObject({ say: "Make it shorter", ready: "short" });
    expect(asked[1]).toMatchObject({ talk_id: TALK, results: [{ id: "t1" }] });
    expect(asked[1]!.say).toBeUndefined();
    expect(clips()[0]!.dur).toBe(2);
    expect(last()).toBe("I cut it.");
    const html = stage.run<string>("PANELS.lex.html()");
    expect(html).toContain("I cut it.");
    expect(html).toContain(`item.trim on ${a!.id}`);
  });

  it("saves before every question, and sends the version it has then", async () => {
    const [a] = clips();
    const posts = server([
      lines(
        { t: "talk", id: TALK },
        {
          t: "calls",
          calls: [
            {
              id: "t1",
              name: "edit_clips",
              input: { changes: [change("item.trim", a!.id, { side: "end", to: 2 })] },
            },
          ],
        },
      ),
      lines({ t: "done", text: "ok" }),
    ]);
    await say("x");
    const v = posts.filter((p) => !p.cards).map((p) => p.version as number);
    expect(v[1]).toBe(v[0]! + 1);
  });

  it("says a limit as it is, and keeps what was done", async () => {
    server([
      lines(
        { t: "talk", id: TALK },
        { t: "fail", code: "lexMonth", error: "Enough for this month." },
      ),
    ]);
    await say("x");
    expect(last()).toBe("Enough for this month.");
    expect(stage.run("lexNow")).toBeNull();
  });

  it("asks once more when the line breaks, from where the talk stands", async () => {
    const posts = server([
      lines({ t: "talk", id: TALK }, { t: "text", s: "I was sa" }),
      lines({ t: "talk", id: TALK }, { t: "done", text: "Done after all." }),
    ]);
    await say("x");
    const asked = posts.filter((p) => !p.cards);
    expect(asked[1]).toMatchObject({ talk_id: TALK, again: true });
    expect(asked[1]!.say).toBeUndefined();
    expect(last()).toBe("Done after all.");
  });

  it("is done without the second look when that can't be had", async () => {
    stage.run("lexFinal = async () => ({ pictures: [], facts: '' })");
    const no = { ok: false, status: 413, json: async () => ({ error: "Too large" }) };
    server([lines({ t: "talk", id: TALK }, { t: "check" }), no]);
    await say("x");
    expect(last()).toBe("Done");
  });

  it("gives up after two broken lines, and says so", async () => {
    const broken = () =>
      lines(
        { t: "talk", id: TALK },
        { t: "fail", code: "lexBroke", error: "The line broke.", again: true },
      );
    const posts = server([broken, broken, broken, broken, broken]);
    await say("x");
    expect(posts.filter((p) => !p.cards)).toHaveLength(3);
    expect(last()).toBe("The line broke.");
  });

  it("Stop runs nothing more, and tells the server", async () => {
    const was = snap();
    const posts = server([
      () => {
        stage.run(`lexNow.talk = "${TALK}"; lexStop()`);
        return lines(
          { t: "talk", id: TALK },
          {
            t: "calls",
            calls: [
              {
                id: "t1",
                name: "edit_clips",
                input: { changes: [change("item.remove", clips()[0]!.id)] },
              },
            ],
          },
        );
      },
    ]);
    await say("x");
    expect(snap()).toBe(was);
    expect(posts.at(-1)).toEqual({ talk_id: TALK, stop: true });
    expect(last()).toMatch(/^Stopped/);
  });

  it("sends what the person says meanwhile with the next answers", async () => {
    const posts = server([
      () => {
        stage.run(`lexSay("and slower please")`);
        return lines(
          { t: "talk", id: TALK },
          { t: "calls", calls: [{ id: "t1", name: "read_timeline", input: {} }] },
        );
      },
      lines({ t: "done", text: "ok" }),
    ]);
    await say("x");
    expect(posts.filter((p) => !p.cards)[1]).toMatchObject({ say: "and slower please" });
  });

  it("shows words of the model and of the project as words, never as code", async () => {
    server([lines({ t: "done", text: "<img src=x onerror=alert(1)>" })]);
    await say("<b>x</b>");
    const html = stage.run<string>("PANELS.lex.html()");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>x</b>");
  });

  it("goes by the name the business gave it", () => {
    expect(
      Object.keys(words)
        .filter((k) => /\bLex\b/.test(k))
        .sort(),
    ).toEqual([...LEX_NAMED].sort());
    expect(lexWords({}, "Anna", "en")).toMatchObject({
      Lex: "Anna",
      "Tell Lex what to change": "Tell Anna what to change",
    });
    expect(lexWords({ Undo: "x" }, "Lex", "en")).toEqual({ Undo: "x" });
  });

  it("its ready requests are the ones the server has a brief for", () => {
    const asks = stage.run<string>("LEX_ASKS.map((a) => a[0]).sort().join()");
    expect(asks).toBe(Object.keys(READY).sort().join());
  });

  it("gives a person the same rule as a hint, and leaves their edit alone", () => {
    stage.run("lexNow = null; lexFine = null; lexCheck()");
    stage.run(`run("item.trim", { id: "${clips()[1]!.id}", side: "end", to: 6.06 })`);
    stage.run("lexCheck()");
    expect(stage.run<string>("PANELS.lex.html()")).toContain("only 2 frames long");
    expect(clips()[1]!.dur).toBeLessThan(0.1);
  });
});

describe("without the setting", () => {
  it("the page loads none of its files, and with it all of them, before the start", () => {
    const page = (lex?: boolean) =>
      editorPage({
        projectId: "p",
        locale: "en",
        words: {},
        ...(lex === undefined ? {} : { lex }),
      });
    expect(page()).not.toContain("/lex-");
    expect(page(false)).not.toContain("/lex-");
    const at = (f: string) => page(true).indexOf(`/clip-editor/${f}.js`);
    for (const f of LEX_SCRIPTS) {
      expect(at(f)).toBeGreaterThan(at("store"));
      expect(at(f)).toBeLessThan(at("boot"));
    }
  });

  it("there is no Lex in the editor", () => {
    const plain = openStage();
    expect(plain.run<string>("Object.keys(PANELS).join()").split(",")).not.toContain("lex");
    expect(plain.run<string>("typeof lexSay")).toBe("undefined");
  });
});
