// The walk (TASKS-MARKETING G-4, G-5; TASKS-TEDI 141): one screen at a time, a
// real picture or words that say which page and where on it, never a drawing;
// the device's own version, the place kept in the browser, the result at the
// end, and a guide's faults named.

import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import { Guide, guideFaults, sayGuide } from "./index";
import type { ConnectGuide, Device, GuideStep, Place, WalkStep } from "./index";
import { looksLikeKey } from "./key-like";
import { BoxBeside } from "./box";
import type { ShotIndex } from "./shots";
import { NARROW, WIDE } from "./shots";
import { WalkView } from "./Walk";
import { PLACE_KEPT_MS, differsByDevice, doneIn, placeIn, versionOf, withPlace } from "./steps";

const CSS = readFileSync(new URL("../../../app/connect-guide.css", import.meta.url), "utf8");

// Put together here so no test file holds anything shaped like a real key.
const MADE_UP_KEY = ["rk", "test", "abc123def456ghi789"].join("_");

const KEYS_PAGE: Place = {
  address: "dashboard.example.com/apikeys",
  top: "API keys",
  where: "At the top right.",
  then: "A short form.",
};

const OPEN: WalkStep = {
  id: "open",
  name: "Open your keys",
  expect: "A page called API keys.",
  do: "Press Create key.",
  place: KEYS_PAGE,
  variants: [{ when: "It asks for a password first.", do: "Type your own password." }],
  stuck: [{ says: "You don't have access.", do: "Ask the account's owner." }],
};
const PASTE_STEP: WalkStep = {
  id: "paste",
  name: "Name the key",
  expect: "An empty box called Name.",
  do: "Press Ctrl and V.",
  place: { address: "dashboard.example.com", where: "The first box." },
  devices: { mac: { do: "Press Cmd and V." } },
};
const GUIDE: ConnectGuide = {
  id: "example",
  steps: [OPEN, PASTE_STEP],
  done: { platform: "Example", form: true },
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

/** The screen shown, and that one alone. */
const slide = (html: string): string => {
  const own = html
    .split('<div class="gv-slide"')
    .find((part, i) => i > 0 && !part.slice(0, part.indexOf(">")).includes("inert"));
  return own?.split('<div class="gw-under"')[0] ?? "";
};

describe("one screen at a time", () => {
  it("shows the step with one instruction under it, and no other step's words", () => {
    const html = view(0);
    expect(html).toContain("Step 1 of 3");
    expect(html).toContain("Press Create key.");
    expect(slide(html)).toContain("A page called API keys.");
    expect(slide(html)).not.toContain("An empty box called Name.");
  });

  it("the screens beside it are ready but can't be reached, and no other is there", () => {
    const long = { ...GUIDE, steps: [OPEN, PASTE_STEP, { ...OPEN, id: "again" }] };
    const html = view(0, null, long);
    expect(count(html, 'class="gv-slide"')).toBe(4);
    expect(count(html, 'inert=""')).toBe(3);
    expect(count(html, "<dl")).toBe(2);
  });

  it("Back only after the first step, Done only before the last", () => {
    expect(view(0)).not.toContain(">Back<");
    expect(view(0)).toContain(">Done<");
    expect(view(1)).toContain(">Back<");
    expect(view(1)).toContain(">Done<");
    expect(view(2)).toContain(">Back<");
    expect(view(2)).not.toContain(">Done<");
  });

  it("a change of step is read out: place, name and what to press, no picture", () => {
    const spoken = /aria-live="polite" aria-atomic="true">(.*?)<\/div>/.exec(view(1))?.[1];
    expect(spoken).toContain("Step 2 of 3");
    expect(spoken).toContain("Name the key");
    expect(spoken).toContain("Press Ctrl and V.");
    expect(spoken).not.toContain("<button");
  });

  it("every step has its number to jump to, named, with this one and the done ones marked", () => {
    const html = inEnglish(
      createElement(WalkView, {
        guide: GUIDE,
        at: 1,
        done: new Set(["open"]),
        device: null,
        onGo: () => {},
        onDevice: () => {},
      }),
    );
    const list = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    expect(list).toContain('aria-label="Step 1, done: Open your keys"');
    expect(list).toContain('aria-label="Step 2: Name the key" aria-current="step"');
    expect(list).toContain('aria-label="Step 3: Connected in ScaleX"');
    expect(count(list, 'aria-current="step"')).toBe(1);
    expect(count(list, "data-done")).toBe(1);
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
  });
});

describe("a step with no picture", () => {
  it("says which page it is, by its address and its top, and what it shows", () => {
    const html = slide(view(0));
    expect(html).toContain("<dt>Am I on the right page?</dt>");
    expect(html).toContain(
      'The address starts with <strong class="gk-address">dashboard.example.com/apikeys</strong>',
    );
    expect(html).toContain("At the top it says <strong>API keys</strong>");
  });

  it("says where on it to look, and what comes after", () => {
    const html = slide(view(0));
    expect(html).toContain("<dt>Where is it?</dt>");
    expect(html).toContain("At the top right.");
    expect(html).toContain("A short form.");
    expect(html.indexOf("Where is it?")).toBeGreaterThan(html.indexOf("A page called API keys."));
  });

  it("leaves out what isn't known, and guesses nothing", () => {
    const html = slide(view(1));
    expect(html).toContain("The first box.");
    expect(html).not.toContain("At the top it says");
    expect(html).not.toContain("After that:");
    const nowhere = { ...PASTE_STEP, place: { where: "The newest file." } };
    const file = slide(view(0, null, { ...GUIDE, steps: [nowhere] }));
    expect(file).not.toContain("The address starts with");
    expect(file).toContain("Am I on the right page?");
  });

  it("shows no picture and draws none", () => {
    for (const at of [0, 1, 2]) {
      expect(view(at)).not.toContain("<img");
      expect(view(at)).not.toMatch(/Drawing|class="g[cv]-(?!slide)|role="img"/);
      // The only pictures of code are the small signs on buttons.
      expect(slide(view(at))).not.toContain("<svg");
    }
    for (const gone of ["GuideClip.tsx", "scene.ts", "../guide-scenes.ts"]) {
      expect(existsSync(new URL(gone, import.meta.url)), gone).toBe(false);
    }
    expect(existsSync(new URL("ShotPicture.tsx", import.meta.url))).toBe(true);
  });

  it("isn't said twice: the page's line is in the step, not behind the fold too", () => {
    expect(count(view(0), "A page called API keys.")).toBe(1);
    expect(view(0)).not.toContain("You should see");
  });
});

describe("a real picture", () => {
  const mark = { x: 0.5, y: 0.25, w: 0.1, h: 0.05, n: 1 };
  const shot = {
    src: "/connect-guide/example/open.webp",
    w: 1440,
    h: 900,
    taken: "2026-12-28",
    marks: [mark],
  };
  const real = (shots: ShotIndex): string =>
    inEnglish(
      createElement(WalkView, {
        guide: GUIDE,
        at: 0,
        device: null,
        onGo: () => {},
        onDevice: () => {},
        shots,
      }),
    );

  it("shows by itself once it is listed, named, loaded when near, with its ring", () => {
    const html = slide(real({ example: { open: shot } }));
    expect(html).toContain('src="/connect-guide/example/open.webp"');
    expect(html).toContain('alt="API keys: Open your keys"');
    expect(html).toContain('loading="lazy"');
    expect(count(html, 'class="gs-mark"')).toBe(1);
    expect(html).toContain("--x:50%;--y:25%;--r:40%;--b:70%");
    expect(html).not.toContain("Am I on the right page?");
    // One place to press needs no number.
    expect(html).not.toContain("gs-n");
    // It opens large, and says so.
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("See it larger");
  });

  it("with several places to press, each has its number", () => {
    const two = { ...shot, marks: [mark, { ...mark, y: 0.6, n: 2 }] };
    expect(slide(real({ example: { open: two } }))).toMatch(/gs-n">1<.*gs-n">2</);
  });

  it("keeps its page's words behind the fold, for whoever can't make it out", () => {
    const html = real({ example: { open: shot } });
    const fold = html.slice(html.indexOf("<details"));
    for (const words of ["You should see", "A page called API keys.", "At the top right."]) {
      expect(fold).toContain(words);
    }
    expect(fold).toContain("dashboard.example.com/apikeys");
    expect(slide(real({}))).toContain("Am I on the right page?");
  });

  it("with words of its own for it, those name it", () => {
    const named = { ...shot, alt_key: "walk.all" };
    expect(slide(real({ example: { open: named } }))).toContain('alt="All steps"');
  });
});

describe("the platform's page", () => {
  const open = { name: "Example", address: "dashboard.example.com/apikeys" };
  const guide = { ...GUIDE, steps: [{ ...OPEN, open }, PASTE_STEP] };

  it("opens in a new tab from the step that starts there, and that is the first thing to press", () => {
    const html = view(0, null, guide);
    expect(html).toMatch(
      /<a class="next gw-open" href="https:\/\/dashboard\.example\.com\/apikeys" target="_blank" rel="noopener noreferrer">Open Example/,
    );
    expect(html).toContain('class="ghost gw-done"');
  });

  it("no button where the step goes on from the page before it, or the device has another way", () => {
    expect(view(1, null, guide)).not.toContain("gw-open");
    expect(view(1, null, guide)).toContain('class="next gw-done"');
    const phone = { ...OPEN, open, devices: { phone: { open: null } } };
    const other = { ...GUIDE, steps: [phone, PASTE_STEP] };
    expect(view(0, "phone", other)).not.toContain("gw-open");
    expect(view(0, "mac", other)).toContain("gw-open");
  });
});

describe("ScaleX's own box beside the walk", () => {
  const beside = (at: number, guide = GUIDE): string =>
    inEnglish(
      createElement(
        BoxBeside.Provider,
        { value: () => {} },
        createElement(WalkView, {
          guide,
          at,
          device: null,
          onGo: () => {},
          onDevice: () => {},
        }),
      ),
    );

  it("is where the walk ends, shown itself", () => {
    const html = beside(2);
    expect(html).toContain('data-box="yes"');
    expect(html).toContain(en.connections.walk.finish);
    expect(html).toContain("Fill this in, then press <strong>Connect Example</strong>.");
    expect(count(html, 'class="gv-slide"')).toBe(2);
  });

  it("is shown for a step that happens in it, and for no other", () => {
    const guide = { ...GUIDE, steps: [{ ...OPEN, here: true as const }, PASTE_STEP] };
    expect(beside(0, guide)).toContain("data-box");
    expect(beside(1, guide)).not.toContain("data-box");
    // With no box beside it, the step says where it is.
    expect(view(0, null, guide)).not.toContain("data-box");
  });

  it("a sign-in ends on the platform's page, so its end is told", () => {
    const html = beside(2, { ...GUIDE, done: { platform: "Example" } });
    expect(html).not.toContain("data-box");
    expect(slide(html)).toContain("Example stands as connected in ScaleX.");
  });
});

describe("the result", () => {
  it("says how it stands once it is done, and what is left to press", () => {
    const html = view(2);
    expect(html).toContain("Step 3 of 3");
    expect(slide(html)).toContain("Example stands as connected in ScaleX.");
    expect(count(html, "Example stands as connected in ScaleX.")).toBe(1);
    expect(html).toContain("<strong>Connect Example</strong>");
  });

  it("where you sign in on the platform's page there is no button of ScaleX's to press", () => {
    const html = view(2, null, { ...GUIDE, done: { platform: "Example" } });
    expect(html).toContain("Allow it on Example’s own page.");
    expect(html).not.toContain("Connect Example");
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

  it("with a screen of its own, says its own place", () => {
    const place: Place = { where: "The three lines at the top right." };
    const own: WalkStep = { ...OPEN, devices: { phone: { place } } };
    expect(versionOf(own, "phone").place).toBe(place);
    expect(versionOf(own, "mac").place).toBe(KEYS_PAGE);
    const html = slide(view(0, "phone", { ...GUIDE, steps: [own] }));
    expect(html).toContain("The three lines at the top right.");
    expect(html).not.toContain("dashboard.example.com");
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

  it("remembers what was done, once each, and forgets it with the place", () => {
    const one = withPlace(null, "example", "paste", NOW, "open");
    const two = withPlace(one, "example", "done", NOW + 1, "paste");
    const back = withPlace(two, "example", "paste", NOW + 2);
    expect(
      doneIn(withPlace(back, "example", "done", NOW + 3, "paste"), "example", NOW + 4),
    ).toEqual(["open", "paste"]);
    expect(doneIn(two, "other", NOW + 4)).toEqual([]);
    expect(doneIn(two, "example", NOW + 1 + PLACE_KEPT_MS)).toEqual([]);
    const broken = JSON.stringify({ example: { step: "paste", at: NOW, done: "open" } });
    expect(doneIn(broken, "example", NOW)).toEqual([]);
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
        place: { address: "say:a.at", top: "API keys", where: "a.where", then: "a.next" },
        open: { name: "say:a.open", address: "example.com" },
        here: true,
        variants: [{ when: "a.when", do: "a.then" }],
        stuck: [{ says: "a.says", do: "a.fix" }],
        devices: {
          mac: {
            do: "a.mac",
            place: { where: "a.mac_where" },
            open: null,
            stuck: [{ says: "a.m1", do: "a.m2" }],
          },
        },
      },
    ],
    done: { platform: "say:platform", name: "done.name", form: true, button: "go" },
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
          place: {
            address: "text a.at",
            top: "API keys",
            where: "rich a.where",
            then: "rich a.next",
          },
          open: { name: "text a.open", address: "example.com" },
          here: true,
          variants: [{ when: "rich a.when", do: "rich a.then" }],
          stuck: [{ says: "rich a.says", do: "rich a.fix" }],
          devices: {
            mac: {
              do: "rich a.mac",
              place: { where: "rich a.mac_where" },
              open: null,
              stuck: [{ says: "rich a.m1", do: "rich a.m2" }],
            },
          },
        },
      ],
      done: { platform: "text platform", name: "text done.name", form: true, button: "text go" },
    });
    const html = view(1, null, said);
    expect(html).toContain("text done.name");
    expect(html).not.toContain(en.connections.walk.doneName);
    expect(view(2)).toContain(en.connections.walk.doneName);
  });
});

describe("a guide's faults", () => {
  it("a right guide has none", () => {
    expect(guideFaults(GUIDE)).toEqual([]);
    // An address may be told in words where it is the owner's own.
    const own = { ...OPEN, place: { address: "your shop’s address", where: "At the top." } };
    expect(guideFaults({ ...GUIDE, steps: [own] })).toEqual([]);
  });

  it("each is named with its step, the devices' own too", () => {
    const at = (place: Partial<Place>, device?: Device): string[] => {
      const own = { ...KEYS_PAGE, ...place };
      const step =
        device === undefined ? { place: own } : { devices: { [device]: { place: own } } };
      return guideFaults({ ...GUIDE, steps: [{ ...OPEN, ...step }] });
    };
    expect(guideFaults({ ...GUIDE, steps: [] })).toEqual(["example: no_steps"]);
    expect(guideFaults({ ...GUIDE, steps: [OPEN, OPEN] })).toEqual(["open: id_twice"]);
    expect(guideFaults({ ...GUIDE, steps: [{ ...OPEN, id: "done" }] })).toEqual(["done: id_taken"]);
    expect(at({ where: " " })).toEqual(["open: no_place"]);
    expect(at({ then: "" }, "phone")).toEqual(["open phone: no_place"]);
    expect(at({ address: "https://example.com" })).toEqual(["open: not_an_address"]);
    expect(at({ address: "example.com?id=4" })).toEqual(["open: not_an_address"]);
    expect(at({ address: `example.com/${MADE_UP_KEY}` })).toEqual(["open: key_in_words"]);
    expect(at({ top: MADE_UP_KEY })).toEqual(["open: key_in_words"]);
  });

  it("a real key is told from words, a long name and an address", () => {
    for (const key of [MADE_UP_KEY, ["AIza", "SyA1b2C3d4E5"].join(""), "a1".repeat(12)]) {
      expect(looksLikeKey(key), key).toBe(true);
    }
    for (const words of ["Create secret key", "scalex-reader", "sk_", "a".repeat(30)]) {
      expect(looksLikeKey(words), words).toBe(false);
    }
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
    expect(draw({ steps: [] })).toBe("");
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
      ".gw-nav :is(button, a)",
      ".gw-other > summary",
      ".gw-steps button",
      ".gw-device select",
    ]) {
      expect(rule(selector)).toMatch(/min-height: 44px/);
    }
  });

  it("the frame has one shape on a computer and one on a phone, as the pictures are laid out for", () => {
    expect(rule(".gv-slide")).toContain("aspect-ratio: 16 / 10;");
    expect(WIDE.ratio).toBe(16 / 10);
    const phone = CSS.slice(CSS.indexOf("@container (max-width: 559.98px)"));
    expect(phone).toMatch(/\.gv-slide \{\s*aspect-ratio: 1;/);
    expect(NARROW.ratio).toBe(1);
  });

  it("a step in words fills the same frame, and grows only while it is read", () => {
    // As shares of the frame's width: 10/16 of it, and all of it on a phone.
    expect(rule(".gk")).toContain("min-height: 62.5cqw;");
    const phone = CSS.slice(
      CSS.indexOf("@container (max-width: 559.98px)", CSS.indexOf("\n.gk {")),
    );
    expect(phone).toMatch(/\.gk \{[^}]*min-height: 100cqw;/);
    expect(rule(".gv-slide[data-words]:not([inert])")).toContain("aspect-ratio: auto;");
    expect(rule(".gv")).toContain("align-items: flex-start;");
  });

  it("nothing of the drawings is left in it", () => {
    expect(CSS).not.toMatch(/\.gc\b|gc-|gv-drawn|gv-tag|infinite/);
    expect(CSS).toContain(".gs-mark");
  });

  it("nothing in the guides plays by itself, so there is nothing to stop", () => {
    const plays = (code: string) =>
      /<(video|audio|iframe|object)\b|autoPlay|setInterval/.test(code);
    for (const file of ["Walk.tsx", "ShotPicture.tsx", "AskFirst.tsx", "Guide.tsx"]) {
      expect(plays(readFileSync(new URL(file, import.meta.url), "utf8")), file).toBe(false);
    }
    expect(plays("<video autoPlay loop />")).toBe(true);
  });

  it("the ring moves only where motion is wanted", () => {
    const at = CSS.indexOf("animation: gs-mark");
    const query = CSS.lastIndexOf("@media", at);
    expect(CSS.slice(query, at)).toContain("prefers-reduced-motion: no-preference");
    expect(CSS.match(/animation: gs-mark/g)).toHaveLength(1);
  });
});
