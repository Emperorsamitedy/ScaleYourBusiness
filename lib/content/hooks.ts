// Hook patterns — how a short video opens (the owner, 2026-11-30: "now build
// the hook patterns and winner rule into the briefs"; D101).
//
// Every hook a brief writes names one pattern from this closed list, and a
// brief's hooks use different patterns, so each brief tests openings against
// each other instead of writing the same one three times. The list is the
// research of 2026-11-30, cut to what a brief can honour from its sources:
// a "social proof" opening ("I didn't expect this to work") is left out,
// because no source here carries a real customer's words and the brief may
// never invent a testimonial.
//
// Pure: no database, no model. ./winners.ts reads which patterns won.

export const HOOK_PATTERN_IDS = [
  "problem",
  "result_first",
  "contrarian",
  "pov",
  "silent_demo",
] as const;

export type HookPatternId = (typeof HOOK_PATTERN_IDS)[number];

export interface HookPattern {
  id: HookPatternId;
  /** The owner's word for it. */
  name: string;
  /** How the first two seconds go, for the model and for the owner. */
  opens: string;
}

export const HOOK_PATTERNS: Readonly<Record<HookPatternId, HookPattern>> = {
  problem: {
    id: "problem",
    name: "Problem",
    opens:
      "Names the everyday annoyance the product fixes, then shows the product in use by second 2.",
  },
  result_first: {
    id: "result_first",
    name: "Result first",
    opens: "Shows the end result in the first frame, then how it was got.",
  },
  contrarian: {
    id: "contrarian",
    name: "Contrarian",
    opens:
      "Pushes back on a common habit or belief about the category, then shows the product as the answer.",
  },
  pov: {
    id: "pov",
    name: "POV",
    opens: 'Puts the viewer in the moment the problem is solved: "POV: …".',
  },
  silent_demo: {
    id: "silent_demo",
    name: "Silent demo",
    opens:
      "A close-up of the product working, with one line of on-screen text and no talking needed.",
  },
};

export function isHookPattern(v: unknown): v is HookPatternId {
  return typeof v === "string" && (HOOK_PATTERN_IDS as readonly string[]).includes(v);
}

/**
 * D102: what a video opened with, for the winner rule. A trend-bridge video
 * (./trend.ts) opens on a trend the team picked and turns into the product;
 * it is never one of an ordinary brief's patterns.
 */
export const VIDEO_PATTERN_IDS = [...HOOK_PATTERN_IDS, "trend_bridge"] as const;
export type VideoPattern = (typeof VIDEO_PATTERN_IDS)[number];

export const VIDEO_PATTERN_NAMES: Readonly<Record<VideoPattern, string>> = {
  problem: HOOK_PATTERNS.problem.name,
  result_first: HOOK_PATTERNS.result_first.name,
  contrarian: HOOK_PATTERNS.contrarian.name,
  pov: HOOK_PATTERNS.pov.name,
  silent_demo: HOOK_PATTERNS.silent_demo.name,
  trend_bridge: "Trend bridge",
};

export function isVideoPattern(v: unknown): v is VideoPattern {
  return typeof v === "string" && (VIDEO_PATTERN_IDS as readonly string[]).includes(v);
}

/** The patterns as the brief's prompt lists them. */
export function hookPatternLines(): string[] {
  return HOOK_PATTERN_IDS.map((id) => `- ${id}: ${HOOK_PATTERNS[id].opens}`);
}

/** The brief id and hook index an item's provenance names, or null. */
export function briefRefOf(
  provenance: unknown,
): { brief_id: string; hook_index: number | null } | null {
  const p = provenance as { brief_id?: unknown; hook_index?: unknown } | null;
  if (typeof p?.brief_id !== "string" || !/^[0-9a-f-]{36}$/i.test(p.brief_id)) return null;
  return {
    brief_id: p.brief_id,
    hook_index: Number.isInteger(p.hook_index) ? (p.hook_index as number) : null,
  };
}
