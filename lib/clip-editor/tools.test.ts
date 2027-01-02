// Every tool of the editor, one by one, from the list in tools.ts: it does what
// its name says, one step back gives exactly what was, the server takes what it
// made, and it is all there when the project is opened again. Then everything
// that stands on a shelf, and every key.

import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { checkDocument } from "../clips/document";
import type { Stage } from "./stage";
import { openStage, openTestProject } from "./stage";
import type { Tool } from "./tools";
import {
  AGAIN,
  BROWSER_KEYS,
  IN_A_BROWSER,
  STAGE_FILES,
  START,
  TOOLS,
  trying,
  type Tried,
} from "./tools";

let stage: Stage;
/** A second page, where what was saved is opened again. */
let later: Stage;

beforeAll(async () => {
  [stage, later] = [openStage({ computer: true }), openStage({ computer: true })];
  for (const s of [stage, later]) {
    await openTestProject(s);
    s.run(START(STAGE_FILES));
  }
});

const list = (code: string) => stage.run<string>(`Object.keys(${code}).join("\\n")`).split("\n");

/** What is wrong with one tool, in words; nothing when it is fine. */
function look(name: string, tool: Tool): string {
  stage.run(AGAIN);
  const tried = JSON.parse(stage.run<string>(trying(name, tool))) as Tried;
  const { wrong } = tried;
  // A made sound gets its lasting name when it has been sent; here it gets one at once.
  const sent = new Map(
    stage
      .run<string>("media.filter((m) => m.local).map((m) => m.id).join()")
      .split(",")
      .filter(Boolean)
      .map((id) => [id, randomUUID() as string]),
  );
  let saved = tried.saved;
  for (const [id, uuid] of sent) saved = saved.replaceAll(`"${id}"`, `"${uuid}"`);
  const all = wrong ? [wrong] : [];
  if (saved) {
    const files = new Set([...Object.values(STAGE_FILES), ...sent.values()]);
    try {
      checkDocument(JSON.parse(saved), files);
    } catch (e) {
      all.push(`the server doesn't take it: ${(e as Error).message}`);
    }
    later.run(AGAIN);
    later.run(`docIn(${saved})`);
    const back = JSON.parse(later.run<string>("docNow().text")) as unknown;
    try {
      expect(back).toEqual(JSON.parse(saved));
    } catch (e) {
      all.push(`it isn't the same when it is opened again: ${(e as Error).message.slice(0, 300)}`);
    }
  }
  return all.join("; ");
}

describe("every command", () => {
  it("is in the list of tools, or in the one for a real browser", () => {
    const here = new Set([...Object.keys(TOOLS), ...IN_A_BROWSER]);
    expect(list("CMD").filter((n) => !here.has(n))).toEqual([]);
    expect([...here].filter((n) => !list("CMD").includes(n))).toEqual([]);
  });

  it.each(Object.entries(TOOLS))("%s", (name, tool) => {
    expect(look(name, tool)).toBe("");
  });
});

describe("everything on the shelves goes on, comes off and is kept", () => {
  const shelf = (names: string[], tool: (id: string) => [string, Tool]) => {
    expect(names.length).toBeGreaterThan(1);
    const bad = names.map((id) => [id, look(...tool(id))]).filter(([, why]) => why);
    expect(bad).toEqual([]);
  };
  const q = JSON.stringify;

  it("effects, each of their settings at both ends, and a graph on each that can have one", () => {
    shelf(list("FX"), (id) => [
      "fx.put",
      {
        args: `do: (() => {
          hold("An effect");
          const i = call("fx.put", { type: ${q(id)}, id: $id.v }), e = i.fx.at(-1);
          for (const [k, d] of Object.entries(FX[${q(id)}].params || {})) {
            if (d.options) e.p[k] = d.options.at(-1)[0];
            else if (typeof d.base === "number") {
              e.p[k] = d.max;
              if (!d.still) call("graph.set", { id: i.id, path: "fx." + e.id + "." + k, points: [{ t: 0, v: d.min }, { t: 2, v: d.max }] });
            }
          }
          keep();
          return e;
        })()`,
        see: `$v.fx.length === 1 && Object.entries(FX[${q(id)}].params || {}).every(([k, d]) => d.still || d.options || typeof d.base !== "number" || (near(val($v, "fx." + R.id + "." + k, 0), d.min, 1e-6) && near(val($v, "fx." + R.id + "." + k, 2), d.max, 1e-6)))`,
      },
    ]);
  });
  it("transitions", () => {
    shelf(list("JOINS"), (id) => [
      "join.put",
      {
        args: `{ type: ${q(id)}, id: $id.p }`,
        see: `$p.join.type === ${q(id)} && Object.keys(JOINS[${q(id)}].params || {}).every((k) => $p.join.p[k] !== undefined)`,
      },
    ]);
  });
  it("looks", () => {
    shelf(list("LOOKS"), (id) => [
      "look.set",
      {
        args: `{ look: ${q(id)}, id: $id.v }`,
        see: `$v.grade.nodes.some((n) => n.look === ${q(id)})`,
      },
    ]);
  });
  it("ready stacks of effects, and ways of laying a picture over another", () => {
    shelf(list("fxSets"), (name) => [
      "fx.preset",
      {
        args: `{ id: $id.v, name: ${q(name)} }`,
        see: `$v.fx.length === fxSets[${q(name)}].length`,
      },
    ]);
    shelf(
      list("Object.fromEntries(BLENDS.map((b) => [Array.isArray(b) ? b[0] : b, 1]))").filter(
        (b) => b !== "normal",
      ),
      (id) => [
        "item.set",
        { args: `{ id: $id.v, set: { blend: ${q(id)} } }`, see: `$v.blend === ${q(id)}` },
      ],
    );
  });
  it("titles, shapes, movements and captions", () => {
    shelf(list("TEXTS"), (id) => [
      "text.add",
      {
        args: `{ preset: ${q(id)}, at: 4.5 }`,
        see: `S.sel.length > 0 && S.sel.every((i) => near(item(i).at + item(i).dur, R.at + R.dur, 0.01) || item(i).at >= 4.5)`,
      },
    ]);
    shelf(list("TXT_SHAPES"), (id) => [
      "shape.add",
      { args: `{ shape: ${q(id)} }`, see: `R.shape === ${q(id)} && R.sw > 0 && R.sh > 0` },
    ]);
    shelf(list("ANIMS"), (id) => [
      "anim.set",
      {
        args: `{ id: $id.w, when: ANIMS[${q(id)}].cat.toLowerCase(), type: ${q(id)} }`,
        see: `$w.anim[ANIMS[${q(id)}].cat.toLowerCase()].type === ${q(id)}`,
      },
    ]);
    shelf(list("TXT_CAPS"), (id) => [
      "caption.make",
      {
        args: `{ text: "Fresh bread every morning, and coffee", style: ${q(id)} }`,
        see: `txtCapsNow().every((i) => i.capStyle === ${q(id)}) && caps().map((c) => c[0]).join(" ") === "Fresh bread every morning, and coffee"`,
      },
    ]);
  });
  it("masks, speed curves, shapes of a graph and shapes of the video", () => {
    shelf(list("MASKS"), (id) => [
      "mask.add",
      { args: `{ id: $id.v, shape: ${q(id)} }`, see: `$v.masks[0].shape === ${q(id)}` },
    ]);
    shelf(
      list("RAMPS").filter((k) => k !== "Even"),
      (kind) => [
        "speed.ramp",
        {
          args: `{ id: $id.v, kind: ${q(kind)} }`,
          see: `$v.keys.speed.length === RAMPS[${q(kind)}].length && $v.in + used($v) <= 12 && !shots().some((s, i, L) => i && Math.abs(s[1] - L[i - 1][1] - L[i - 1][2]) > 0.02)`,
        },
      ],
    );
    shelf([...list("EASES"), "linear", "hold"], (kind) => [
      "graph.ease",
      {
        before: `call("graph.set", { id: $id.v, path: "scale", points: [{ t: 0, v: 1, h: 0.01 }, { t: 2, v: 2, h: 0.01 }] });`,
        args: `{ id: $id.v, path: "scale", kind: ${q(kind)} }`,
        see: `near(val($v, "scale", 0), 1) && near(val($v, "scale", 2), 2) && ${
          {
            hold: `val($v, "scale", 1.9) === 1`,
            linear: `near(val($v, "scale", 0.5), 1.25, 0.001)`,
            out: `val($v, "scale", 1) > 1.55`,
            in: `val($v, "scale", 1) < 1.45`,
            over: `[1.2, 1.5, 1.8].some((t) => val($v, "scale", t) > 2.01)`,
          }[kind] ?? `near(val($v, "scale", 1), 1.5, 0.02) && val($v, "scale", 0.4) < 1.2`
        }`,
      },
    ]);
    shelf(["4:5", "1:1", "16:9", "4:3", "21:9"], (ratio) => [
      "project.shape",
      {
        args: `{ ratio: ${q(ratio)} }`,
        see: `near(S.w / S.h, ${ratio.replace(":", " / ")}, 0.06) && S.ratio === ${q(ratio)}`,
      },
    ]);
  });
  it("sound effects, on the whole video and on one sound", () => {
    shelf(list("SFX"), (type) => [
      "desk.add",
      {
        args: `{ on: "master", type: ${q(type)} }`,
        see: `S.master.fx[0].type === ${q(type)} && Object.keys(SFX[${q(type)}].params).every((k) => S.master.fx[0].p[k] !== undefined)`,
      },
    ]);
    shelf(list("SFX"), (type) => [
      "fx.add",
      { args: `{ id: $id.m, type: ${q(type)} }`, see: `$m.fx[0].type === ${q(type)}` },
    ]);
  });
  it("the rooms of the reverb, each with an echo of its own", () => {
    const rooms = JSON.parse(
      stage.run<string>(
        `JSON.stringify(Object.keys(SND_ROOM).map((k) => { const d = sndRoomOf({ sampleRate: 48000 }, k, 0.5, 0.5).getChannelData(0); return [k, d.length / 48000, Math.max(...d.slice(0, 48000))]; }))`,
      ),
    ) as [string, number, number][];
    expect(rooms.length).toBe(6);
    for (const [kind, secs, peak] of rooms) {
      expect(secs, kind).toBeGreaterThan(0.3);
      expect(peak, kind).toBeGreaterThan(0.005);
    }
  });
  it("graphs: every setting of a clip, of words and of a shape that can have one", () => {
    const one = (path: string, at: string): [string, Tool] => [
      "graph.set",
      {
        before: `call("mask.add", { id: $id.v, shape: "box" }); call("grade.set", { id: $id.v, set: { exp: 0.1 } }); txtApply($w, { "bg.kind": "box" }); call("anim.set", { id: $id.w, when: "loop", type: Object.values(ANIMS).find((a) => a.cat === "Loop").id });
          globalThis.$q = ${q(path)}.replace("grade.", "grade." + $v.grade.nodes[0].id + ".").replace("mask.", "masks.0.");
          globalThis.$a = PARAM[${q(path)}];`,
        args: `{ id: ${at}, path: $q, points: [{ t: 0.5, v: $a.min }, { t: 2, v: $a.max }] }`,
        see: `near(val(R, $q, 0), $a.min, 1e-6) && near(val(R, $q, 2.2), $a.max, 1e-6)`,
      },
    ];
    const can = list("Object.fromEntries(Object.entries(PARAM).filter(([, m]) => !m.still))");
    expect(can.length).toBeGreaterThan(80);
    const words = can.filter((k) =>
      /^(style|anim|size|tracking|lead|boxw|curve|shown|value|sw|sh)\b/.test(k),
    );
    shelf(words, (k) => one(k, "$id.w"));
    shelf(
      can.filter((k) => !words.includes(k)),
      (k) => one(k, "$id.v"),
    );
  });
  it("ready export settings", () => {
    shelf(stage.run<string>(`EXP_READY.map((p) => p.id).join()`).split(","), (id) => [
      "export.add",
      {
        before: `call("marker.add", { at: 3 }); EX.jobs.length = 0;`,
        args: `{ preset: ${q(id)} }`,
        see: `(() => { const p = expReady(${q(id)}), j = EX.jobs, one = j[0];
            if (j.length !== (p.set.what === "shapes" ? 4 : p.set.what === "markers" ? 2 : 1)) return false;
            if (["wav", "captions"].includes(p.set.format)) return true;
            const shape = p.set.shape && p.set.shape !== "same" ? p.set.shape.split(":").map(Number) : null;
            return one.W > 0 && one.H > 0 && one.W % 2 === 0 && one.H % 2 === 0 && (!shape || near(one.W / one.H, shape[0] / shape[1], 0.02)) && (!p.set.fit || one.plan.total <= p.set.fit + 0.05); })()`,
        view: true,
      },
    ]);
  });
});

describe("keys", () => {
  /** What a keyboard sends for a key as Help writes it. */
  const event = (k: string) => {
    const parts = k === " " ? [" "] : k.split("+");
    const key = parts.at(-1) || "+";
    const has = (m: string) => parts.slice(0, -1).includes(m);
    const [ctrl, alt, shift] = [has("ctrl"), has("alt"), has("shift")];
    return {
      key: shift && key.length === 1 ? key.toUpperCase() : key,
      code: /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : "",
      ...{ ctrl, alt, shift: shift || key === "?" },
    };
  };
  const keys = () =>
    JSON.parse(stage.run<string>("JSON.stringify(KEYS)")) as [string, string, object?][];
  /** What a press of a key does: [command, its arguments]. */
  const pressed = (e: Parameters<Stage["key"]>[0]) => {
    stage.run(
      `globalThis.$run ??= run; globalThis.$got = null; $("#dlg").open = false; run = (n, a) => void ($got = [n, a]);`,
    );
    const taken = stage.key(e);
    const got = JSON.parse(stage.run<string>("run = $run; JSON.stringify($got)")) as unknown;
    return taken ? got : null;
  };

  it("does each thing that Help shows, by the key it shows", () => {
    for (const [k, name, args] of keys())
      expect([k, pressed(event(k))]).toEqual([k, [name, args ?? {}]]);
  });
  it("has one thing on each key, and none on a key of the browser", () => {
    const all = keys().map(([k]) => k);
    expect(all.filter((k, i) => all.indexOf(k) !== i)).toEqual([]);
    expect(all.filter((k) => BROWSER_KEYS.includes(k))).toEqual([]);
  });
  it("finds the letter under Ctrl and Alt on a Hungarian keyboard, where V gives an @", () => {
    const e = { key: "@", code: "KeyV", ctrl: true, alt: true };
    expect(pressed(e)).toEqual(["edit.pasteLook", {}]);
    expect(pressed({ key: "ä", code: "KeyA", ctrl: true, alt: true })).toEqual(["grade.auto", {}]);
  });
  it("names only commands there are", () => {
    for (const [, name] of keys()) expect(list("CMD")).toContain(name);
    for (const name of stage.run<string>("MENUS.map((m) => m[1]).join()").split(","))
      expect(list("CMD")).toContain(name);
  });
});
