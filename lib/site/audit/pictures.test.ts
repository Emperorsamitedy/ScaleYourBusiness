// Which buttons the check means, shown (TASKS-TEDI 176). Each rule with a
// case that passes and one that doesn't; the pictures are drawn for real.

import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { createPageSpeedClient } from "./pagespeed";
import { QUICK_PAGE, fakePageSpeed, pagespeedBody } from "./pagespeed-fake";
import type { Place, SitePictures } from "./pictures";
import {
  PICTURE_LIMITS,
  cutOuts,
  namesOf,
  outlines,
  picturesToKeep,
  placesOf,
  sitePictures,
} from "./pictures";

const PAGE = { width: 412, height: 2000 };
const at = (top: number, left = 20, width = 30, height = 20): Place => ({
  left,
  top,
  width,
  height,
});

const node = (over: Record<string, unknown>) => ({
  node: { selector: "nav > a", lhId: "1-0-A", nodeLabel: "Menu", ...over },
});
const lighthouse = (items: unknown[], nodes: Record<string, unknown> = {}, score: unknown = 0) => ({
  audits: { "target-size": { score, details: { items } } },
  fullPageScreenshot: { nodes },
});

describe("where the failing buttons stand", () => {
  it("takes their place on the picture before their place when the page was read", () => {
    const lh = lighthouse([node({ boundingRect: at(900) })], { "1-0-A": at(100) });
    expect(placesOf(lh, "tap_targets", PAGE)).toEqual([at(100)]);
    const unplaced = lighthouse([node({ boundingRect: at(900) })]);
    expect(placesOf(unplaced, "tap_targets", PAGE)).toEqual([at(900)]);
  });

  it("leaves out what can't be outlined: hidden, off the picture, without a place, or said twice", () => {
    const lh = lighthouse([
      node({ lhId: "a", boundingRect: at(100, 20, 0, 0) }),
      node({ lhId: "b", boundingRect: at(5000) }),
      node({ lhId: "c", boundingRect: at(100, 600) }),
      node({ lhId: "d" }),
      node({ lhId: "e", boundingRect: { left: "20", top: 1, width: 2, height: 3 } }),
      node({ lhId: "f", boundingRect: at(300) }),
      node({ lhId: "g", boundingRect: at(300) }),
      "nonsense",
    ]);
    expect(placesOf(lh, "tap_targets", PAGE)).toEqual([at(300)]);
  });

  it("lists nothing for a check that passed or didn't run", () => {
    expect(
      placesOf(lighthouse([node({ boundingRect: at(1) })], {}, 1), "tap_targets", PAGE),
    ).toEqual([]);
    expect(placesOf({}, "contrast", PAGE)).toEqual([]);
  });

  it("keeps a wide element inside the page", () => {
    const lh = lighthouse([node({ boundingRect: at(1990, 400, 300, 50) })]);
    expect(placesOf(lh, "tap_targets", PAGE)).toEqual([at(1990, 400, 12, 10)]);
  });
});

describe("what the failing buttons say", () => {
  it("says each once, without the technical address of one that has no words", () => {
    const lh = lighthouse([
      node({}),
      node({ nodeLabel: " Add \n to cart " }),
      node({ nodeLabel: "Menu" }),
      node({ nodeLabel: "nav > a" }),
      node({ nodeLabel: "  " }),
      node({ nodeLabel: "+" }),
      node({ nodeLabel: 7 }),
    ]);
    expect(namesOf(lh, "tap_targets")).toEqual(["Menu", "Add to cart"]);
  });

  it("cuts a long text short and stops after a few", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      node({ nodeLabel: `${i} ${"x".repeat(90)}` }),
    );
    const names = namesOf(lighthouse(many), "tap_targets");
    expect(names).toHaveLength(PICTURE_LIMITS.names);
    expect(names[0]).toHaveLength(PICTURE_LIMITS.name_length);
    expect(names[0]?.endsWith("…")).toBe(true);
  });
});

describe("the strips of the page to cut out", () => {
  it("puts neighbours on one and keeps the rest apart", () => {
    const cuts = cutOuts([at(1200), at(100), at(160)], PAGE);
    expect(cuts.map((c) => c.places.length)).toEqual([2, 1]);
    for (const c of cuts) {
      expect(c.height).toBeGreaterThanOrEqual(PICTURE_LIMITS.min_height);
      expect(c.height).toBeLessThanOrEqual(PICTURE_LIMITS.max_height);
      for (const p of c.places) {
        expect(p.top).toBeGreaterThanOrEqual(c.top);
        expect(p.top + p.height).toBeLessThanOrEqual(c.top + c.height);
      }
    }
  });

  it("keeps the ones with most on them, from the top of the page down", () => {
    const cuts = cutOuts([at(0), at(500), at(1000), at(1500), at(1520)], PAGE);
    expect(cuts).toHaveLength(PICTURE_LIMITS.shots);
    expect(cuts.at(-1)?.places).toHaveLength(2);
    expect(cuts.map((c) => c.top)).toEqual([...cuts.map((c) => c.top)].sort((a, b) => a - b));
  });

  it("stays on the page at its ends and on a page shorter than a strip", () => {
    expect(cutOuts([at(0)], PAGE)[0]?.top).toBe(0);
    const last = cutOuts([at(1985, 20, 30, 15)], PAGE)[0]!;
    expect(last.top + last.height).toBe(PAGE.height);
    expect(cutOuts([at(10)], { height: 90 })[0]).toMatchObject({ top: 0, height: 90 });
  });

  it("shows the start of something taller than a strip", () => {
    const [cut] = cutOuts([at(600, 0, 412, 1200)], PAGE);
    expect(cut?.height).toBe(PICTURE_LIMITS.max_height);
    expect(cut!.top).toBeLessThanOrEqual(600);
    expect(cut!.top + cut!.height).toBeGreaterThan(600);
  });

  it("outlines with numbers only", () => {
    const svg = outlines({ top: 100, height: 200, places: [at(150)] }, 412);
    expect(svg.match(/<rect/g)).toHaveLength(2);
    expect(svg).not.toMatch(/NaN|Infinity|<text|href/);
  });
});

describe("the pictures themselves", () => {
  let data: string;
  beforeAll(async () => {
    // A white page, half the size it says it is.
    const png = await sharp({
      create: { width: 206, height: 1000, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    data = `data:image/png;base64,${png.toString("base64")}`;
  });
  const slow = () => ({
    ...QUICK_PAGE,
    tap_target_failures: 3,
    picture: { data, width: 412, height: 2000 },
    tap_targets: [
      { label: "Menu", left: 40, top: 300, width: 24, height: 24 },
      { label: "Search", left: 90, top: 300, width: 24, height: 24 },
    ],
  });
  const bodyOf = (p: Parameters<typeof pagespeedBody>[2]) =>
    pagespeedBody("https://shop.example/", "mobile", p, "2027-01-01T08:00:00.000Z");

  it("cuts out the buttons with a red line around them, whatever the picture's real size", async () => {
    const pictures = await sitePictures(bodyOf(slow()));
    expect(pictures?.tap_targets?.names).toEqual(["Menu", "Search"]);
    expect(pictures?.contrast).toBeUndefined();
    const [shot, ...more] = pictures!.tap_targets!.shots;
    expect(more).toEqual([]);
    expect(shot).toMatchObject({ width: 412, height: PICTURE_LIMITS.min_height, marks: 2 });
    const bytes = Buffer.from(shot!.src.replace(/^data:image\/webp;base64,/, ""), "base64");
    expect(bytes.length).toBeLessThanOrEqual(PICTURE_LIMITS.shot_bytes);
    const { data: px, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return [px[i]!, px[i + 1]!, px[i + 2]!];
    };
    // The strip is centred on the buttons: they stand from 78 to 102 on it.
    const [r, g] = pixel(36, 90);
    expect(r).toBeGreaterThan(170);
    expect(g).toBeLessThan(120);
    expect(Math.min(...pixel(52, 90))).toBeGreaterThan(220); // the button itself is left as it is
  });

  it("still says the names when there is no picture, or one that isn't a picture", async () => {
    const { picture, ...without } = slow();
    expect(picture).toBeDefined();
    const names = { shots: [], names: ["Menu", "Search"] };
    expect(await sitePictures(bodyOf(without))).toEqual({ tap_targets: names });
    for (const bad of [
      "https://x.example/a.png",
      "data:text/html;base64,PGI+",
      "data:image/png;base64,AAAA",
    ]) {
      const page = { ...slow(), picture: { data: bad, width: 412, height: 2000 } };
      expect(await sitePictures(bodyOf(page))).toEqual({ tap_targets: names });
    }
  });

  it("has nothing to show when nothing failed", async () => {
    expect(await sitePictures(bodyOf({ ...QUICK_PAGE, picture: slow().picture }))).toBeNull();
    expect(await sitePictures(null)).toBeNull();
  });

  it("comes with the phone test only, from the one call that was made anyway", async () => {
    const fake = fakePageSpeed({
      pages: { "https://shop.example/": { mobile: slow(), desktop: slow() } },
    });
    const client = createPageSpeedClient({ apiKey: null, fetch: fake.fetch, maxRequests: 5 });
    const mobile = await client.run("https://shop.example/", "mobile");
    expect(mobile.pictures?.tap_targets?.shots).toHaveLength(1);
    expect(fake.calls).toHaveLength(1);
    const desktop = await client.run("https://shop.example/", "desktop");
    expect(desktop.pictures).toBeUndefined();
  });
});

describe("what a stored page keeps", () => {
  const marks = { shots: [], names: ["Menu"] };
  const pictures: SitePictures = { tap_targets: marks, contrast: marks };
  const url = "https://shop.example/";
  it("keeps the pictures of the page a finding names, and no others", () => {
    const findings = [{ code: "tap_targets", page_url: url }];
    expect(picturesToKeep(pictures, url, findings)).toEqual({ tap_targets: marks });
    expect(picturesToKeep(pictures, `${url}other`, findings)).toBeNull();
    expect(picturesToKeep(undefined, url, findings)).toBeNull();
  });
});
