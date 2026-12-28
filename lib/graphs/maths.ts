// The arithmetic the figures share. Everything here is worked out by code, and
// the same inputs always give the same figure: the random draws are seeded, so
// a chance doesn't change between two looks at one screen.

/** A seeded uniform draw in [0, 1) (mulberry32). */
export function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A standard normal draw (Box and Muller). */
export function normal(r: () => number): number {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** One of the values, each as likely as the next: a draw from what was measured. */
export function pick<T>(xs: readonly T[], r: () => number): T {
  return xs[Math.min(xs.length - 1, Math.floor(r() * xs.length))]!;
}

/** A seed from words (FNV-1a), so each business and subject keeps its own draws. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h | 0;
}

export const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: readonly number[]): number => (xs.length === 0 ? 0 : sum(xs) / xs.length);

/** The value at share `q` of a sorted list, between neighbours. */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  const at = Math.min(1, Math.max(0, q)) * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}
export const sorted = (xs: readonly number[]): number[] => [...xs].sort((a, b) => a - b);
export const median = (xs: readonly number[]): number => quantile(sorted(xs), 0.5);

/** A smooth outline of how often each value comes up, on `at`; its peak is 1. */
export function density(xs: readonly number[], at: readonly number[], width: number): number[] {
  const k = at.map((v) => xs.reduce((a, z) => a + Math.exp(-(((v - z) / width) ** 2) / 2), 0));
  const top = Math.max(...k);
  return top > 0 ? k.map((v) => v / top) : k;
}

/** Whole days from one YYYY-MM-DD to another. */
export const daysApart = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 Monday … 6 Sunday. */
export const weekdayOf = (day: string): number =>
  (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
