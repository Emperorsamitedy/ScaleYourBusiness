// The walk (TASKS-MARKETING G-4, G-5): one screen at a time, the device's own
// version of it, the place kept in the browser, the result at the end, and a
// guide's faults named.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { Guide, guideFaults, sayGuide, sceneFault } from "./index";
import type { ConnectGuide, Device, GuideStep, Scene, WalkStep } from "./index";
import { DOTS } from "./scene";
import { WalkView } from "./Walk";
import { PLACE_KEPT_MS, differsByDevice, placeIn, versionOf, withPlace } from "./steps";

const CSS = readFileSync(new URL("../../../app/connect-guide.css", import.meta.url), "utf8");

// Put together here so no test file holds anything shaped like a real key.
const MADE_UP_KEY = ["rk", "test", "abc123def456ghi789"].join("_");

const PRESS: Scene = {
  address: "dashboard.example.com/apikeys",
  title: "API keys",
  rows: [{ kind: "button", text: "Create key", target: true }],
  action: "press",
};
const PASTE: Scene = {
  address: "dashboard.example.com/new",
  title: "New key",
  rows: [{ kind: "field", text: "Name", typed: "ScaleX", target: true, keys: ["Ctrl", "V"] }],
  action: "type",
};
const MAC_PASTE: Scene = {
  ...PASTE,
  rows: [{ kind: "field", text: "Name", typed: "ScaleX", target: true, keys: ["Cmd", "V"] }],
};
const FOLDER: Scene = {
  address: "Downloads",
  title: "Choose a file",
  rows: [{ kind: "file", text: "key-file.json", target: true }],
  action: "choose",
  frame: "files",
};

const OPEN: WalkStep = {
  id: "open",
  name: "Open your keys",
  expect: "A page called API keys.",
  do: "Press Create key.",
  scene: PRESS,
  variants: [
    { when: "It asks for a password first.", do: "Type your own password.", scene: FOLDER },
  ],
  stuck: [{ says: "You don't have access.", do: "Ask the account's owner." }],
};
const PASTE_STEP: WalkStep = {
  id: "paste",
  name: "Name the key",
  expect: "An empty box called Name.",
  do: "Press Ctrl and V.",
  scene: PASTE,
  label: "The Name box",
  devices: { mac: { do: "Press Cmd and V.", scene: MAC_PASTE } },
};
const GUIDE: ConnectGuide = {
  id: "example",
  steps: [OPEN, PASTE_STEP],
  done: { platform: "Example", boxes: [{ name: "Secret key" }] },
};

const inEnglish = (node: React.ReactNode): string =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: en,
      timeZone: "UTC",
      children: node,
    }),
  );
const view = (at: number, device: Device | null = null, guide = GUIDE): string =>
  inEnglish(createElement(WalkView, { guide, at, device, onGo: () => {}, onDevice: () => {} }));
const count = (html: string, part: string): number => html.split(part).length - 1;

describe("one screen at a time", () => {
  it("shows where you are, what you should see, what to press, and that picture alone", () => {
    const html = view(0);
    expect(html).toContain("Step 1 of 3");
    expect(html).toContain("A page called API keys.");
    expect(html).toContain("Press Create key.");
    expect(html).toContain('aria-label="API keys: Create key"');
    expect(html).not.toContain("An empty box called Name.");
  });

  it("Back only after the first step, Next only before the last", () => {
    expect(view(0)).not.toContain(">Back<");
    expect(view(0)).toContain(">Next<");
    expect(view(1)).toContain(">Back<");
    expect(view(1)).toContain(">Next<");
    expect(view(2)).toContain(">Back<");
    expect(view(2)).not.toContain(">Next<");
  });

  it("a change of step is read out: place, what to see and what to press, no picture", () => {
    const spoken = /<div aria-live="polite" aria-atomic="true">(.*?)<\/div>/.exec(view(1))?.[1];
    expect(spoken).toContain("Step 2 of 3");
    expect(spoken).toContain("An empty box called Name.");
    expect(spoken).toContain("Press Ctrl and V.");
    expect(spoken).not.toContain("<button");
  });

  it("the whole list is there on every step, with the one you are on marked", () => {
    for (const at of [0, 1, 2]) {
      const html = view(at);
      const list = html.slice(html.indexOf("<nav"));
      for (const name of ["Open your keys", "Name the key", "Connected in ScaleX"]) {
        expect(list).toContain(name);
      }
      expect(count(list, 'aria-current="step"')).toBe(1);
    }
  });

  it("the other ways it can look are folded, each with what to do", () => {
    const html = view(0);
    expect(html).toContain('<details class="gw-other"><summary>Mine looks different</summary>');
    for (const words of [
      "It asks for a password first.",
      "Type your own password.",
      "You don&#x27;t have access.",
      "Ask the account&#x27;s owner.",
    ]) {
      expect(html).toContain(words);
    }
    expect(html).toContain('aria-label="Choose a file: key-file.json"');
  });

  it("a step that looks one way has no such line", () => {
    expect(view(1)).not.toContain("Mine looks different");
  });
});

describe("the result", () => {
  it("the key as dots in ScaleX's box, its button, and the connection standing as connected", () => {
    const html = view(2);
    expect(html).toContain("Step 3 of 3");
    expect(html).toContain("Example stands as connected in ScaleX.");
    expect(html).toContain("<strong>Connect Example</strong>");
    expect(html).toMatch(/Secret key<\/span>.*?gc-first">•+<\/span>/);
    expect(html).toMatch(/gc-button gc-spot">Connect Example/);
    expect(html).toMatch(/gc-connected">.*connected<\/span>/);
  });

  it("a key given by mistake is dots; what is no key may be read", () => {
    const boxes = [
      { name: "Secret key", typed: MADE_UP_KEY },
      { name: "Store address", typed: "your-shop.example.com" },
    ];
    const html = view(2, null, { ...GUIDE, done: { platform: "Example", boxes } });
    expect(html).not.toContain(MADE_UP_KEY);
    expect(html).toContain(DOTS);
    expect(html).toContain("your-shop.example.com");
  });

  it("where you sign in on the platform's page there is no box and no button to press", () => {
    const html = view(2, null, { ...GUIDE, done: { platform: "Example" } });
    expect(html).toContain("Allow it on Example’s own page.");
    expect(html).not.toContain("gc-box");
    expect(html).not.toContain("gc-ring");
    expect(html).toContain("gc-connected");
  });

  it("a platform's own words come before the guide's", () => {
    const done = { platform: "Example", expect: "Two lines, both green.", do: "Press nothing." };
    const html = view(2, null, { ...GUIDE, done });
    expect(html).toContain("Two lines, both green.");
    expect(html).toContain("Press nothing.");
    expect(html).not.toContain("stands as connected in ScaleX.");
  });
});

describe("the device", () => {
  it("shows its own version, and the step's where it has none", () => {
    expect(view(1, "mac")).toContain("Press Cmd and V.");
    expect(view(1, "mac")).toContain('gc-key">Cmd<');
    expect(view(1, "mac")).toContain("An empty box called Name.");
    expect(view(1, "windows")).toContain("Press Ctrl and V.");
    expect(view(1, null)).toContain("Press Ctrl and V.");
  });

  it("can be switched on a step that differs, and on no other", () => {
    expect(differsByDevice(PASTE_STEP)).toBe(true);
    expect(differsByDevice(OPEN)).toBe(false);
    expect(view(1, "mac")).toContain('<option value="mac" selected="">Mac</option>');
    expect(view(0, "mac")).not.toContain("<select");
    expect(view(2, "mac")).not.toContain("<select");
  });

  it("is called a computer until it is known", () => {
    expect(view(1, null)).toContain('<option value="" selected="">Computer</option>');
    expect(view(1, "mac")).not.toContain("Computer</option>");
  });

  it("a picture of its own is not named after the step's", () => {
    expect(versionOf(PASTE_STEP, "mac").label).toBeUndefined();
    expect(versionOf(PASTE_STEP, "linux").label).toBe("The Name box");
    const wordsOnly: WalkStep = { ...PASTE_STEP, devices: { phone: { do: "Hold the box." } } };
    expect(versionOf(wordsOnly, "phone")).toMatchObject({ label: "The Name box", scene: PASTE });
    const without: WalkStep = { ...PASTE_STEP, devices: { phone: { scene: null } } };
    expect(versionOf(without, "phone").scene).toBeNull();
  });
});

describe("the reader's place", () => {
  const NOW = 1_800_000_000_000;
  const IDS = ["open", "paste", "done"];

  it("is found again, and each guide keeps its own", () => {
    const one = withPlace(null, "example", "paste", NOW);
    const both = withPlace(one, "other", "done", NOW + 5);
    expect(placeIn(both, "example", IDS, NOW + 10)).toBe(1);
    expect(placeIn(both, "other", IDS, NOW + 10)).toBe(2);
    expect(placeIn(withPlace(both, "example", "open", NOW + 20), "example", IDS, NOW + 30)).toBe(0);
  });

  it("is the start when nothing usable is kept", () => {
    const raw = withPlace(null, "example", "paste", NOW);
    expect(placeIn(null, "example", IDS, NOW)).toBe(0);
    expect(placeIn(raw, "another", IDS, NOW)).toBe(0);
    expect(placeIn(raw, "constructor", IDS, NOW)).toBe(0);
    expect(placeIn(raw, "example", ["open", "done"], NOW)).toBe(0);
    expect(placeIn(raw, "example", IDS, NOW + PLACE_KEPT_MS)).toBe(0);
    for (const broken of ["not json", "null", "[]", '{"example":4}', '{"example":{"step":1}}']) {
      expect(placeIn(broken, "example", IDS, NOW)).toBe(0);
    }
  });

  it("holds the step and the time, and nothing else", () => {
    expect(JSON.parse(withPlace(null, "example", "paste", NOW))).toEqual({
      example: { step: "paste", at: NOW },
    });
  });
});

describe("a guide written as catalogue keys", () => {
  const KEYS: ConnectGuide<string> = {
    id: "example",
    steps: [
      {
        id: "a",
        name: "a.name",
        expect: "a.expect",
        do: "a.do",
        scene: PRESS,
        variants: [{ when: "a.when", do: "a.then", scene: FOLDER }],
        stuck: [{ says: "a.says", do: "a.fix" }],
        devices: { mac: { do: "a.mac", scene: null, stuck: [{ says: "a.m1", do: "a.m2" }] } },
      },
    ],
    done: { platform: "Example", boxes: [{ name: "box", typed: "x.example.com" }], button: "go" },
  };

  it("has every key said and everything else as it was", () => {
    const said = sayGuide(KEYS, { text: (k) => `text ${k}`, rich: (k) => `rich ${k}` });
    expect(said).toEqual({
      id: "example",
      steps: [
        {
          id: "a",
          name: "text a.name",
          expect: "rich a.expect",
          do: "rich a.do",
          scene: PRESS,
          variants: [{ when: "rich a.when", do: "rich a.then", scene: FOLDER }],
          stuck: [{ says: "rich a.says", do: "rich a.fix" }],
          devices: {
            mac: {
              do: "rich a.mac",
              scene: null,
              stuck: [{ says: "rich a.m1", do: "rich a.m2" }],
            },
          },
        },
      ],
      done: {
        platform: "Example",
        boxes: [{ name: "text box", typed: "x.example.com" }],
        button: "text go",
      },
    });
  });
});

describe("a picture's own words", () => {
  const said = sayGuide(
    {
      id: "file",
      steps: [
        {
          id: "a",
          name: "a.name",
          expect: "a.expect",
          do: "a.do",
          label: "say:a.label",
          scene: {
            address: "example.com",
            title: "say:a.title",
            rows: [{ kind: "field", text: "CSV", typed: "say:a.typed", target: true }],
            action: "type",
          },
        },
      ],
      done: {
        platform: "say:platform",
        name: "done.name",
        stands: "done.stands",
        label: "done.label",
        boxes: [{ name: "box", typed: "say:box.typed" }],
      },
    },
    { text: (k) => `text ${k}`, rich: (k) => `rich ${k}` },
  );

  it("are the catalogue's where they say so, the platform's own elsewhere", () => {
    expect(said.steps[0]?.scene).toEqual({
      address: "example.com",
      title: "text a.title",
      rows: [{ kind: "field", text: "CSV", typed: "text a.typed", target: true }],
      action: "type",
    });
    expect(said.steps[0]?.label).toBe("text a.label");
    expect(said.done).toEqual({
      platform: "text platform",
      name: "text done.name",
      stands: "text done.stands",
      label: "text done.label",
      boxes: [{ name: "text box", typed: "text box.typed" }],
    });
  });

  it("the end of what is no connection has a name of its own", () => {
    const html = view(1, null, said);
    expect(html).toContain("text done.name");
    expect(html).toContain("text done.stands");
    expect(html).not.toContain(en.connections.walk.doneName);
    expect(view(2)).toContain(en.connections.walk.doneName);
  });
});

describe("a guide's faults", () => {
  it("a right guide has none", () => {
    expect(guideFaults(GUIDE)).toEqual([]);
    expect(sceneFault(FOLDER)).toBeNull();
    expect(sceneFault(MAC_PASTE)).toBeNull();
  });

  it("each is named with its step, wherever the picture is", () => {
    const bad: Scene = { ...PRESS, rows: [{ kind: "button", text: "Save" }] };
    expect(guideFaults({ ...GUIDE, steps: [] })).toEqual(["example: no_steps"]);
    expect(guideFaults({ ...GUIDE, steps: [OPEN, OPEN] })).toEqual(["open: id_twice"]);
    expect(guideFaults({ ...GUIDE, steps: [{ ...OPEN, id: "done" }] })).toEqual(["done: id_taken"]);
    expect(guideFaults({ ...GUIDE, steps: [{ ...OPEN, scene: bad }] })).toEqual([
      "open: no_target",
    ]);
    expect(
      guideFaults({
        ...GUIDE,
        steps: [
          {
            ...PASTE_STEP,
            variants: [{ when: "", do: "", scene: bad }],
            devices: { phone: { scene: bad } },
          },
        ],
      }),
    ).toEqual(["paste: no_target", "paste phone: no_target"]);
    expect(
      guideFaults({
        ...GUIDE,
        done: { platform: "Example", boxes: [{ name: "Key", typed: MADE_UP_KEY }] },
      }),
    ).toEqual(["done: key_in_words"]);
  });

  it("keys stand only where something is filled in or copied", () => {
    const row = { kind: "button", text: "Save", target: true, keys: ["Ctrl", "S"] } as const;
    expect(sceneFault({ ...PRESS, rows: [row] })).toBe("keys_misplaced");
  });
});

describe("Guide", () => {
  const draw = (props: Parameters<typeof Guide>[0]): string =>
    inEnglish(createElement(Guide, props));

  it("walks when every step can be walked and there is a result", () => {
    const html = draw({ ...GUIDE });
    expect(html).toContain("Step 1 of 3");
    expect(html).not.toContain("gd-steps");
  });

  it("lists the steps otherwise", () => {
    const plain: readonly GuideStep[] = [{ words: "Come back here." }, OPEN];
    for (const html of [
      draw({ steps: plain, id: "example", done: GUIDE.done }),
      draw({ steps: plain }),
    ]) {
      expect(html).toContain("gd-steps");
      expect(html).toContain("Come back here.");
      expect(html).toContain("Press Create key.");
      expect(html).not.toContain("Step 1 of");
    }
  });
});

describe("the walk's look", () => {
  const rule = (selector: string): string => {
    const at = CSS.indexOf(`\n${selector} {`);
    expect(at, selector).toBeGreaterThan(-1);
    return CSS.slice(at, CSS.indexOf("}", at));
  };

  it("everything pressed is a thumb high", () => {
    for (const selector of [
      ".gw-nav button",
      ".gw-other > summary",
      ".gw-all button",
      ".gw-device select",
    ]) {
      expect(rule(selector)).toMatch(/min-height: 44px/);
    }
  });

  it("the list folds only where there is no room beside", () => {
    const wide = CSS.slice(CSS.indexOf("@container (min-width: 760px)"));
    expect(wide).toMatch(/\.gw-all-open \{\s*display: none;/);
    expect(CSS).toMatch(
      /@container \(max-width: 759\.98px\) \{\s*\.gw-all ol\[data-open="false"\] \{\s*display: none;/,
    );
  });
});
