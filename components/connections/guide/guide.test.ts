// A guide's moving picture (TASKS-MARKETING G-1): what a scene may hold, that a
// key is only ever dots, what a screen reader gets, and the still picture.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Guide, GuideClip, sceneFault, sceneLabel } from "./index";
import type { GuideStep, Scene, SceneRow } from "./index";
import { DOTS, boxText, looksLikeKey } from "./scene";

const CSS = readFileSync(new URL("../../../app/connect-guide.css", import.meta.url), "utf8");

// Put together here so no test file holds anything shaped like a real key.
const MADE_UP_KEY = ["rk", "test", "abc123def456ghi789"].join("_");

const PRESS: Scene = {
  address: "dashboard.example.com/apikeys",
  title: "API keys",
  rows: [
    { kind: "text", text: "Standard keys" },
    { kind: "button", text: "Create restricted key", target: true },
  ],
  action: "press",
};

const withRows = (rows: readonly SceneRow[], action: Scene["action"]): Scene => ({
  ...PRESS,
  rows,
  action,
});

const clip = (scene: Scene): string =>
  renderToStaticMarkup(createElement(GuideClip, { scene, label: "Where to press" }));

const guide = (steps: readonly GuideStep[]): string =>
  renderToStaticMarkup(createElement(Guide, { steps }));

const count = (html: string, part: string): number => html.split(part).length - 1;

describe("a scene's data", () => {
  it("one target that takes the action is right", () => {
    expect(sceneFault(PRESS)).toBeNull();
    expect(
      sceneFault(
        withRows([{ kind: "field", text: "Name", typed: "ScaleX", target: true }], "type"),
      ),
    ).toBeNull();
    expect(sceneFault(withRows([{ kind: "key", text: "Token", target: true }], "copy"))).toBeNull();
    expect(
      sceneFault(
        withRows(
          [{ kind: "button", text: "Choose file", typed: "key-file.json", target: true }],
          "open_file",
        ),
      ),
    ).toBeNull();
  });

  it("anything else is named", () => {
    const button: SceneRow = { kind: "button", text: "Save", target: true };
    expect(sceneFault(withRows([], "press"))).toBe("no_rows");
    expect(
      sceneFault(
        withRows(
          Array.from({ length: 7 }, () => button),
          "press",
        ),
      ),
    ).toBe("too_many_rows");
    expect(sceneFault(withRows([{ kind: "button", text: "Save" }], "press"))).toBe("no_target");
    expect(sceneFault(withRows([button, button], "press"))).toBe("several_targets");
    expect(sceneFault(withRows([button], "type"))).toBe("action_does_not_fit");
    expect(sceneFault(withRows([button], "open_file"))).toBe("no_file_name");
    expect(sceneFault(withRows([{ kind: "field", text: "Role", target: true }], "choose"))).toBe(
      "nothing_chosen",
    );
    expect(
      sceneFault(
        withRows([{ kind: "field", text: "Key", typed: MADE_UP_KEY, target: true }], "type"),
      ),
    ).toBe("key_in_words");
  });
});

describe("a key is dots", () => {
  it("whatever it is given, in a key's row or in a box", () => {
    const key: SceneRow = { kind: "key", text: "Secret key", typed: "hello", target: true };
    expect(boxText(key, "copy")).toBe(DOTS);
    const html = clip(withRows([key], "copy"));
    expect(html).toContain(DOTS);
    expect(html).not.toContain("hello");

    const field: SceneRow = { kind: "field", text: "Key", typed: MADE_UP_KEY, target: true };
    expect(clip(withRows([field], "type"))).not.toContain(MADE_UP_KEY);
    expect(boxText({ kind: "field", text: "Key", target: true }, "type")).toBe(DOTS);
  });

  it("ordinary words stay as they are, and an untouched box is empty", () => {
    for (const words of [
      "ScaleX",
      "your-shop.myshopify.com",
      "analytics-data.googleapis.com",
      "scalex@your-project.iam.gserviceaccount.com",
      "key-file.json",
      "Skincare products",
    ]) {
      expect(looksLikeKey(words)).toBe(false);
      expect(boxText({ kind: "field", text: "Box", typed: words }, "type")).toBe(words);
    }
    expect(boxText({ kind: "field", text: "Box" }, "type")).toBe("");
  });
});

describe("the picture", () => {
  it("a screen reader gets the label and nothing inside", () => {
    const html = clip(PRESS);
    expect(html).toMatch(/^<button type="button" class="gc" aria-label="Where to press"/);
    // The button's only child is the hidden window, so all the drawn words are in it.
    expect(html).toMatch(
      /^<button[^>]*><span class="gc-window" aria-hidden="true">.*<\/span><\/button>$/,
    );
    expect(count(html, "gc-window")).toBe(1);
    expect(html).toContain("Create restricted key");
    expect(html).toContain("dashboard.example.com/apikeys");
  });

  it("the pointer and the ring are on the target alone", () => {
    const html = clip(PRESS);
    expect(count(html, "gc-ring")).toBe(1);
    expect(count(html, "gc-pointer")).toBe(1);
    expect(html).toMatch(/gc-button gc-spot">Create restricted key<span class="gc-ring">/);
    expect(count(clip(withRows([{ kind: "button", text: "Save" }], "press")), "gc-ring")).toBe(0);
  });

  it("every row a pointer can go to is ringed, whatever it does there", () => {
    const scenes: readonly Scene[] = [
      withRows([{ kind: "menu", text: "Settings", target: true }], "press"),
      withRows([{ kind: "menu", text: "Viewer", target: true }], "choose"),
      withRows([{ kind: "toggle", text: "Orders", target: true }], "press"),
      withRows([{ kind: "field", text: "Role", typed: "Viewer", target: true }], "choose"),
      withRows([{ kind: "field", text: "Property ID", typed: "123", target: true }], "copy"),
      withRows([{ kind: "text", text: "scalex@example.com", target: true }], "copy"),
      withRows(
        [{ kind: "button", text: "Choose file", typed: "k.json", target: true }],
        "open_file",
      ),
    ];
    for (const scene of scenes) {
      expect(sceneFault(scene)).toBeNull();
      expect(count(clip(scene), "gc-ring")).toBe(1);
    }
  });

  it("waits for its place on the screen before it moves", () => {
    expect(clip(PRESS)).toContain('data-play="wait"');
    expect(CSS).toMatch(/\.gc\[data-play="wait"\] \* \{\s*animation-play-state: paused;/);
  });
});

describe("the movement", () => {
  const cut = CSS.indexOf("@media (prefers-reduced-motion: reduce)");
  const still = CSS.slice(cut);
  const outside = CSS.slice(0, cut).replace(/@keyframes [\s\S]*?\n\}\n/g, "");
  const rule = (selector: string): string => {
    const at = outside.indexOf(`\n${selector} {`);
    expect(at).toBeGreaterThan(-1);
    return outside.slice(at, outside.indexOf("}", at));
  };

  it("runs four seconds, twice, and rests on the last frame", () => {
    expect(outside).toContain("animation-duration: 4s;");
    expect(outside).toContain("animation-iteration-count: 2;");
    expect(outside).toContain("animation-fill-mode: both;");
    expect(CSS).not.toContain("infinite");
  });

  it("under reduced motion nothing moves and the target stays ringed", () => {
    expect(cut).toBeGreaterThan(-1);
    expect(still).toMatch(/\.gc \* \{\s*animation: none !important;/);
    expect(still).not.toMatch(/gc-(ring|pointer)/);
    // With the animation gone these are what is drawn: a ring and a pointer in full view.
    expect(rule(".gc-ring")).toContain("border: 2px solid");
    expect(rule(".gc-ring")).not.toMatch(/opacity|display: none|visibility/);
    expect(rule(".gc-pointer")).not.toMatch(/opacity|display: none|visibility/);
    // And what comes before the press is gone.
    expect(rule(".gc-before")).toContain("opacity: 0");
  });

  it("every named movement is drawn", () => {
    const named = [...CSS.matchAll(/animation-name: ([\w-]+);/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(0);
    for (const name of named) expect(CSS).toContain(`@keyframes ${name} {`);
  });
});

describe("the steps", () => {
  it("numbered, words always, a picture only where there is a scene", () => {
    const html = guide([
      { words: "Open your keys page.", scene: PRESS, label: "The create button" },
      { words: "Wait for the email.", scene: null },
      { words: "Come back here." },
    ]);
    expect(html).toContain("<ol");
    expect(count(html, "<li>")).toBe(3);
    expect(count(html, 'class="gc"')).toBe(1);
    for (const words of ["Open your keys page.", "Wait for the email.", "Come back here."]) {
      expect(html).toContain(words);
    }
    expect(html).toContain('aria-label="The create button"');
  });

  it("without a label the page and the button name the picture", () => {
    expect(sceneLabel(PRESS)).toBe("API keys: Create restricted key");
    expect(guide([{ words: "Press it.", scene: PRESS }])).toContain(
      'aria-label="API keys: Create restricted key"',
    );
  });

  it("no steps, nothing drawn", () => {
    expect(guide([])).toBe("");
  });
});
