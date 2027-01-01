// Which buttons the check means, shown (TASKS-TEDI 176, Levi's list of
// 30 December 2026): cut-outs of the page as Google's test phone saw it, with
// the buttons that are too small, or the text that is hard to read, outlined.
//
// No browser of ours and no extra call (rule 30 stays as it is): the answer
// PageSpeed already gives holds a picture of the whole page and where every
// failing element stands on it (`lighthouseResult.fullPageScreenshot`:
// "Screenshot data of the full page, along with node rects relevant to the
// audit results", Google's discovery document for v5). The whole picture is
// never kept, only the cut-outs of the one page a finding names.
//
// sharp comes with Next.js as an optional part. Where it isn't installed, or
// Google sent no picture, the names of the buttons are still said.

import type Sharp from "sharp";

/** What a cut-out can be about: the two findings that name elements on the page. */
export const PICTURED = ["tap_targets", "contrast"] as const;
export type Pictured = (typeof PICTURED)[number];

/** The checks each comes from, by Lighthouse's name; the older name last. */
export const PICTURED_AUDITS: Readonly<Record<Pictured, readonly string[]>> = {
  tap_targets: ["target-size", "tap-targets"],
  contrast: ["color-contrast"],
};

export const PICTURE_LIMITS = {
  /** Cut-outs for one finding. */
  shots: 3,
  /** Failing elements looked at, in the order Google gives them. */
  places: 24,
  /** Names said under the cut-outs. */
  names: 6,
  name_length: 60,
  /** Room around what is outlined, and how tall a cut-out is, in the page's own pixels. */
  margin: 36,
  min_height: 180,
  max_height: 420,
  /** Google's picture of the whole page, as it arrives. */
  page_bytes: 12_000_000,
  page_pixels: 60_000_000,
  /** One cut-out, as it is stored. */
  shot_bytes: 60_000,
  shot_width: 412,
} as const;

/** One cut-out: a small picture as a data address, and how many things are outlined on it. */
export interface SiteShot {
  src: string;
  width: number;
  height: number;
  marks: number;
}

/** What is shown under one finding. */
export interface SiteMarks {
  shots: SiteShot[];
  /** What the elements say on the page ("Menu", "Add to cart"), each once. */
  names: string[];
}

export type SitePictures = Partial<Record<Pictured, SiteMarks>>;

/** Where a failing element stands on the page, in the page's own pixels. */
export interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CutOut {
  top: number;
  height: number;
  places: Place[];
}

const obj = (raw: unknown): Record<string, unknown> | null =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;

const num = (raw: unknown): number | null =>
  typeof raw === "number" && Number.isFinite(raw) ? raw : null;

/** The elements that failed a check, as Lighthouse lists them. */
function failing(lighthouse: Record<string, unknown>, what: Pictured): Record<string, unknown>[] {
  const audits = obj(lighthouse["audits"]) ?? {};
  for (const id of PICTURED_AUDITS[what]) {
    const audit = obj(audits[id]);
    if (!audit) continue;
    const items = audit["score"] === 0 ? obj(audit["details"])?.["items"] : null;
    if (!Array.isArray(items)) return [];
    return items.slice(0, PICTURE_LIMITS.places).flatMap((item) => {
      const node = obj(obj(item)?.["node"]);
      return node ? [node] : [];
    });
  }
  return [];
}

function placeOf(raw: unknown, page: { width: number; height: number }): Place | null {
  const r = obj(raw);
  const [left, top, width, height] = ["left", "top", "width", "height"].map((k) => num(r?.[k]));
  if (left == null || top == null || width == null || height == null) return null;
  // Nothing to outline: hidden, or off the side of the picture.
  if (width <= 0 || height <= 0) return null;
  if (left < 0 || top < 0 || left >= page.width || top >= page.height) return null;
  return {
    left,
    top,
    width: Math.min(width, page.width - left),
    height: Math.min(height, page.height - top),
  };
}

/**
 * Pure: where the failing elements stand. Their place on the picture itself
 * comes first; where Google gives none, their place when the page was read.
 * Two elements in one place are one.
 */
export function placesOf(
  lighthouse: Record<string, unknown>,
  what: Pictured,
  page: { width: number; height: number },
): Place[] {
  const nodes = obj(obj(lighthouse["fullPageScreenshot"])?.["nodes"]) ?? {};
  const seen = new Set<string>();
  return failing(lighthouse, what).flatMap((node) => {
    const id = node["lhId"];
    const place =
      placeOf(typeof id === "string" ? nodes[id] : null, page) ??
      placeOf(node["boundingRect"], page);
    if (!place) return [];
    const key = [place.left, place.top, place.width, place.height].map(Math.round).join(":");
    if (seen.has(key)) return [];
    seen.add(key);
    return [place];
  });
}

/**
 * Pure: what the failing elements say, each once. An element with no words of
 * its own carries its technical address as its label: that is no name.
 */
export function namesOf(lighthouse: Record<string, unknown>, what: Pictured): string[] {
  const names = failing(lighthouse, what).flatMap((node) => {
    const label = node["nodeLabel"];
    if (typeof label !== "string" || label === node["selector"]) return [];
    const name = label.replace(/\s+/g, " ").trim();
    if (!/\p{L}/u.test(name)) return []; // "+" or "12" tells nobody which button
    return [
      name.length > PICTURE_LIMITS.name_length
        ? `${name.slice(0, PICTURE_LIMITS.name_length - 1).trimEnd()}…`
        : name,
    ];
  });
  return [...new Set(names)].slice(0, PICTURE_LIMITS.names);
}

/**
 * Pure: the strips of the page to cut out. Neighbours share one; the strips
 * with most on them are kept, and shown from the top of the page down.
 */
export function cutOuts(places: readonly Place[], page: { height: number }): CutOut[] {
  const { margin, min_height, max_height, shots } = PICTURE_LIMITS;
  const strips: { top: number; bottom: number; places: Place[] }[] = [];
  for (const place of [...places].sort((a, b) => a.top - b.top)) {
    const last = strips.at(-1);
    const bottom = place.top + place.height;
    if (last && Math.max(last.bottom, bottom) - last.top + 2 * margin <= max_height) {
      last.bottom = Math.max(last.bottom, bottom);
      last.places.push(place);
    } else {
      strips.push({ top: place.top, bottom, places: [place] });
    }
  }
  return strips
    .sort((a, b) => b.places.length - a.places.length || a.top - b.top)
    .slice(0, shots)
    .sort((a, b) => a.top - b.top)
    .map((s) => {
      const wanted = s.bottom - s.top + 2 * margin;
      const height = Math.min(page.height, max_height, Math.max(min_height, wanted));
      // What is outlined sits in the middle; the page's own ends hold.
      const middle = (s.top + Math.min(s.bottom, s.top + max_height - 2 * margin)) / 2;
      const top = Math.max(0, Math.min(page.height - height, middle - height / 2));
      return { top: Math.round(top), height: Math.round(height), places: s.places };
    });
}

/** Pure: the outlines laid over one cut-out. Numbers only: nothing of the page's own words goes in. */
export function outlines(cut: CutOut, width: number): string {
  const pad = 4;
  const rects = cut.places.map((p) => {
    const x = Math.max(2, p.left - pad);
    const y = Math.max(2, p.top - cut.top - pad);
    const w = Math.min(width - 2, p.left + p.width + pad) - x;
    const h = Math.min(cut.height - 2, p.top - cut.top + p.height + pad) - y;
    const box = `x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(4, w).toFixed(1)}" height="${Math.max(4, h).toFixed(1)}" rx="5" fill="none"`;
    // White under red, so it shows on a page of any colour.
    return `<rect ${box} stroke="#ffffff" stroke-width="6"/><rect ${box} stroke="#d62626" stroke-width="3"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${cut.height}" width="${width}" height="${cut.height}">${rects.join("")}</svg>`;
}

/** Google's picture of the whole page, or null when it isn't one. */
function pagePicture(
  lighthouse: Record<string, unknown>,
): { bytes: Buffer; width: number; height: number } | null {
  const shot = obj(obj(lighthouse["fullPageScreenshot"])?.["screenshot"]);
  const data = shot?.["data"];
  const width = num(shot?.["width"]);
  const height = num(shot?.["height"]);
  if (typeof data !== "string" || !width || !height || width < 1 || height < 1) return null;
  const head = /^data:image\/(webp|jpeg|png);base64,/.exec(data);
  // Four characters hold three bytes.
  if (!head || data.length * 0.75 > PICTURE_LIMITS.page_bytes) return null;
  return {
    bytes: Buffer.from(data.slice(head[0].length), "base64"),
    width: Math.round(width),
    height: Math.round(height),
  };
}

async function draw(
  sharp: typeof Sharp,
  picture: { bytes: Buffer; width: number; height: number },
  real: { width: number; height: number },
  cut: CutOut,
): Promise<SiteShot | null> {
  // The picture may be larger or smaller than the page it says it shows.
  const scale = real.width / picture.width;
  const top = Math.min(real.height - 1, Math.round(cut.top * scale));
  const height = Math.min(real.height - top, Math.round(cut.height * scale));
  if (height < 1) return null;
  const strip = await sharp(picture.bytes, { limitInputPixels: PICTURE_LIMITS.page_pixels })
    .extract({ left: 0, top, width: real.width, height })
    .resize(picture.width, cut.height, { fit: "fill" })
    .composite([{ input: Buffer.from(outlines(cut, picture.width)), left: 0, top: 0 }])
    .png()
    .toBuffer();
  for (const quality of [72, 45]) {
    const { data, info } = await sharp(strip)
      .resize({ width: PICTURE_LIMITS.shot_width, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });
    if (data.length <= PICTURE_LIMITS.shot_bytes) {
      return {
        src: `data:image/webp;base64,${data.toString("base64")}`,
        width: info.width,
        height: info.height,
        marks: cut.places.length,
      };
    }
  }
  return null;
}

/**
 * The cut-outs and names for what failed on one page, from PageSpeed's own
 * answer. Null when nothing failed or nothing can be shown or said. Never
 * throws: a check without its pictures is still the check.
 */
export async function sitePictures(body: unknown): Promise<SitePictures | null> {
  const lighthouse = obj(obj(body)?.["lighthouseResult"]);
  if (!lighthouse) return null;
  const named = PICTURED.map((what) => ({ what, names: namesOf(lighthouse, what) }));
  const shots = await shotsOf(lighthouse).catch((): Partial<Record<Pictured, SiteShot[]>> => ({}));
  const out: SitePictures = {};
  for (const { what, names } of named) {
    const drawn = shots[what] ?? [];
    if (drawn.length > 0 || names.length > 0) out[what] = { shots: drawn, names };
  }
  return Object.keys(out).length > 0 ? out : null;
}

async function shotsOf(
  lighthouse: Record<string, unknown>,
): Promise<Partial<Record<Pictured, SiteShot[]>>> {
  const picture = pagePicture(lighthouse);
  if (!picture) return {};
  const cuts = PICTURED.map((what) => ({
    what,
    cuts: cutOuts(placesOf(lighthouse, what, picture), picture),
  })).filter((c) => c.cuts.length > 0);
  if (cuts.length === 0) return {};
  const { default: sharp } = await import("sharp");
  const { width, height } = await sharp(picture.bytes, {
    limitInputPixels: PICTURE_LIMITS.page_pixels,
  }).metadata();
  if (!width || !height) return {};
  const out: Partial<Record<Pictured, SiteShot[]>> = {};
  for (const { what, cuts: strips } of cuts) {
    const drawn: SiteShot[] = [];
    for (const cut of strips) {
      const shot = await draw(sharp, picture, { width, height }, cut);
      if (shot) drawn.push(shot);
    }
    out[what] = drawn;
  }
  return out;
}

/**
 * Pure: the pictures a stored page keeps: only those of the page a finding
 * names, so a check adds a few small pictures to the row and not one for
 * every page. Null when none is kept.
 */
export function picturesToKeep(
  pictures: SitePictures | null | undefined,
  pageUrl: string,
  findings: readonly { code: string; page_url: string }[],
): SitePictures | null {
  if (!pictures) return null;
  const kept: SitePictures = {};
  for (const what of PICTURED) {
    const marks = pictures[what];
    if (marks && findings.some((f) => f.code === what && f.page_url === pageUrl))
      kept[what] = marks;
  }
  return Object.keys(kept).length > 0 ? kept : null;
}
