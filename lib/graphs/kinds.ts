// The thirteen figures (specs/chart-screens/advanced, approved by the owner
// 2026-12-28): what each is called in code, and the address Lex cites to put
// one under an answer. Pure, and safe in the browser.

export const FIGURE_KEYS = [
  "cash",
  "flow",
  "map",
  "price",
  "moves",
  "ads",
  "duel",
  "parts",
  "hours",
  "arcs",
  "stock",
  "goal",
  "track",
] as const;
export type FigureKey = (typeof FIGURE_KEYS)[number];

export const isFigureKey = (s: unknown): s is FigureKey =>
  typeof s === "string" && (FIGURE_KEYS as readonly string[]).includes(s);

/** "/charts/price": the path a reply cites, and the anchor on the Charts screen. */
export const figurePath = (key: FigureKey): string => `/charts/${key}`;

/** The keys of a query ("cash,map"), known ones only, each once; all of them when it names none. */
export function keysOf(raw: string | null): FigureKey[] {
  if (raw === null || raw.trim() === "") return [...FIGURE_KEYS];
  return [...new Set(raw.split(",").map((s) => s.trim()))].filter(isFigureKey);
}
