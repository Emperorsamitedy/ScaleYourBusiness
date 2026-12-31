// The trend-bridge brief's limits (D102), apart from ./trend.ts so the
// studio screen can show them without importing anything server-side.

export const TREND_RULES = {
  /** A trend first seen longer ago than this is refused: most are gone within a week. */
  max_age_days: 7,
  min_seconds: 15,
  max_seconds: 25,
  /** The turn starts between these shares of the runtime. */
  turn_from: 0.35,
  turn_to: 0.5,
  /** The product is in frame in a beat that starts before this second. */
  product_by_seconds: 2,
  min_product_beats: 2,
  min_beats: 4,
  max_beats: 8,
  min_variants: 2,
  max_variants: 3,
  /** Beats must meet: a gap or overlap above this many seconds is refused. */
  seam_tolerance: 0.25,
  max_name_chars: 80,
  min_format_chars: 20,
  max_format_chars: 600,
} as const;

/** The sounds a trend-bridge video may use: none of them a trending song a brand can't use. */
export const TREND_SOUNDS = ["business_library", "original_audio", "voice_only"] as const;
export type TrendSound = (typeof TREND_SOUNDS)[number];

/** No link and no @handle in a trend's words: its format is described, never a creator's video. */
export const LINK = /\bhttps?:\/\/|\bwww\.|\.(com|net|org|io|tv|app|ly)\b/i;
export const HANDLE = /(^|[^\w.])@[\w.]{2,}/;
