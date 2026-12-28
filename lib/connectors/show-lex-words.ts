// "Show Lex your screen" (task 120), the part the browser shares with the
// server: the limits, the answer's shape and why there is none. Pure.

/** One business may ask this often a day: each look is a paid call. */
export const SHOW_LEX_PER_DAY = 20;
/** A screen shrunk to SHOW_LEX_EDGE as a JPEG is well under this. */
export const SHOW_LEX_MAX_BYTES = 1_500_000;
/** The longest side a picture is sent at: past it the model shrinks it itself. */
export const SHOW_LEX_EDGE = 1_568;

/**
 * Which of the guide's own sentences fits what is on the screen: what to press,
 * one of the other ways the page can look, or one of the things that go wrong.
 */
export type ShowLexPart = { of: "do" } | { of: "variants" | "stuck"; at: number };

/**
 * Where the owner is. Never a word of the model's or of the picture's: only a
 * step and a place in the guide, whose own words ScaleX then says.
 */
export interface ShowLexAnswer {
  where: { step: string; part: ShowLexPart } | "elsewhere" | "unclear";
  /** A key, password or code can be read in the picture. */
  private: boolean;
}

export const SHOW_LEX_REASONS = [
  "picture",
  "too_big",
  "too_many",
  "not_allowed",
  "unavailable",
] as const;
export type ShowLexReason = (typeof SHOW_LEX_REASONS)[number];

export const isShowLexReason = (value: unknown): value is ShowLexReason =>
  SHOW_LEX_REASONS.some((r) => r === value);

/** The size a picture is sent at: its own, or the longest side brought down to the limit. */
export function shrunk(width: number, height: number): { width: number; height: number } {
  const by = Math.min(1, SHOW_LEX_EDGE / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * by)),
    height: Math.max(1, Math.round(height * by)),
  };
}
