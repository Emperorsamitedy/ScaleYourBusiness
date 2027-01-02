// What Lex may do is what a person can do: every command of the editor is in one
// of its tools, or on the short list of what stays the person's, with a reason.

import { beforeAll, describe, expect, it } from "vitest";
import { LEX } from "../clips/craft";
import { LEX_TOOLS } from "../clips/lex/prompt";
import type { Stage } from "./stage";
import { openStage, openTestProject } from "./stage";

let stage: Stage;
/** Each command with its settings: true for one it must have. */
let commands: Record<string, Record<string, boolean>>;
beforeAll(async () => {
  stage = openStage({ lex: true });
  await openTestProject(stage);
  commands = JSON.parse(
    stage.run<string>(
      `JSON.stringify(Object.fromEntries(Object.entries(CMD).map(([n, c]) => [n, Object.fromEntries(Object.entries(c.args).map(([k, d]) => [k, !d.split(" ")[0].endsWith("?")]))])))`,
    ),
  ) as typeof commands;
});

const given = Object.entries(LEX.EDITS).flatMap(([tool, list]) =>
  Object.entries(list).map(([name, line]) => ({ tool, name, line })),
);
const kept = Object.values(LEX.LEFT_OUT).flatMap((l) => LEX.listed(l));

describe("every command of the editor", () => {
  it("is in one of Lex's tools, or named as the person's own", () => {
    const named = [...given.map((g) => g.name), ...kept];
    expect(
      Object.keys(commands).filter((c) => !named.includes(c)),
      "give it a line in public/clip-editor/lex-tools.js",
    ).toEqual([]);
    expect(named.filter((c) => !commands[c])).toEqual([]);
    expect(named.filter((c, i) => named.indexOf(c) !== i)).toEqual([]);
  });

  it("has the settings there that it has here, and the same ones are a must", () => {
    const off: string[] = [];
    for (const { name, line } of given) {
      const said = LEX.argsOf(line);
      for (const [k, must] of Object.entries(commands[name]!)) {
        if (said[k] === undefined) off.push(`${name}: ${k} isn't said`);
        else if (said[k] !== must) off.push(`${name}: ${k} is ${must ? "" : "no "}must`);
      }
      // These two are the page's: it picks the item and sets the second first.
      for (const k of Object.keys(said)) {
        if (!(k in commands[name]!) && !["id", "playhead"].includes(k))
          off.push(`${name}: no ${k}`);
      }
    }
    expect(off).toEqual([]);
  });

  it("keeps back only exporting, deleting, recording and where the person looks", () => {
    expect(Object.keys(LEX.LEFT_OUT)).toEqual([
      "exporting",
      "deleting or opening files and projects",
      "the person's own files, camera and microphone",
      "the person's screen",
      "the clip viewer",
    ]);
    for (const c of ["export.start", "media.remove", "project.open", "file.voice", "file.screen"]) {
      expect(kept).toContain(c);
      expect(given.map((g) => g.name)).not.toContain(c);
    }
  });

  it("what is kept back as the screen's changes nothing in the video", () => {
    const changed: string[] = [];
    for (const c of LEX.listed(LEX.LEFT_OUT["the person's screen"]!)) {
      const was = stage.run<string>("snap()");
      stage.run(`try { call(${JSON.stringify(c)}, {}) } catch {}`);
      if (stage.run<string>("snap()") !== was) changed.push(c);
    }
    expect(changed).toEqual([]);
  });

  it("each list a setting picks from is there", () => {
    const lost = stage.run<string>(`[...LEX.PICKS].filter((p) => {
      const [name, k] = [p.slice(0, p.lastIndexOf(".")), p.slice(p.lastIndexOf(".") + 1)];
      const line = Object.values(LEX.EDITS).map((e) => e[name]).find(Boolean);
      return !line || !(LEX.picks(line, k)?.length > 1);
    }).join()`);
    expect(lost).toBe("");
  });
});

describe("the nine tools, as the model gets them", () => {
  it("are nine, strict, and closed", () => {
    expect(LEX_TOOLS.map((t) => t.name)).toEqual([
      ...["read_timeline", "read_media", "look"],
      ...["edit_clips", "edit_look", "edit_sound", "edit_text", "edit_joins", "history"],
    ]);
    for (const t of LEX_TOOLS) expect(t.strict).toBe(true);
  });

  /** What strict tools take (platform.claude.com, structured outputs): anything else is a 400. */
  it("use only what a strict schema may hold", () => {
    const words = new Set([
      ...["type", "properties", "required", "additionalProperties", "items", "enum", "anyOf"],
      "description",
    ]);
    const look = (s: Record<string, unknown>, at: string): void => {
      for (const k of Object.keys(s)) expect(words, `${at}: ${k}`).toContain(k);
      if (s.type === "object") {
        const p = (s.properties ?? {}) as Record<string, Record<string, unknown>>;
        expect(s.additionalProperties, at).toBe(false);
        expect([...((s.required as string[]) ?? [])].sort(), at).toEqual(Object.keys(p).sort());
        for (const [k, q] of Object.entries(p)) look(q, `${at}.${k}`);
      }
      if (s.items) look(s.items as Record<string, unknown>, `${at}[]`);
      if (s.anyOf) {
        expect(s.type, at).toBeUndefined();
        (s.anyOf as Record<string, unknown>[]).forEach((q, i) => look(q, `${at}|${i}`));
      }
    };
    for (const t of LEX_TOOLS) look(t.input_schema as Record<string, unknown>, t.name);
  });
});
