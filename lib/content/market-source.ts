// TASKS-TEDI 160: what moves in the business's market, as a brief's M sources.
// The one place lib/research/market.ts is read from, so a brief's tests give
// their own items instead.
//
// A market item can shape an idea. It carries no claim and no figure, and its
// words are another's: brief.ts keeps it out of what a hook may rest on and
// checks its wording like an ad's.

import { marketForBrief } from "../research/market";

export type MarketItem = Awaited<ReturnType<typeof marketForBrief>>[number];
export type MarketSource = (
  profileId: string,
  now: Date,
  picked?: string | null,
) => Promise<MarketItem[]>;

export const liveMarket: MarketSource = marketForBrief;

/** Most items one brief sees, and how many of them may be ones to stay away from. */
export const MARKET_CAPS = { items: 6, fading: 2 } as const;

const STATE_WORD: Readonly<Record<MarketItem["state"], string>> = {
  rising: "Rising",
  seen: "Seen",
  fading: "Fading",
};
const ORDER: readonly MarketItem["state"][] = ["rising", "seen", "fading"];

/** Pure: the items a brief sees: what the owner picked, then what rises, and only a few that fade. */
export function marketToShow(
  all: readonly MarketItem[],
  picked: string | null = null,
): MarketItem[] {
  const first = all.filter((i) => i.id === picked && i.state !== "fading");
  const items = all.filter((i) => !first.includes(i));
  const of = (state: MarketItem["state"]) => items.filter((i) => i.state === state);
  const fading = of("fading").slice(0, MARKET_CAPS.fading);
  const others = [...of("rising"), ...of("seen")].slice(
    0,
    MARKET_CAPS.items - fading.length - first.length,
  );
  return [
    ...first,
    ...[...others, ...fading].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)),
  ];
}

/** Pure: how a source line reads. The state comes first, so a long line that is cut keeps it. */
export const marketLine = (i: MarketItem): string =>
  `${STATE_WORD[i.state]}, read ${i.read_on.slice(0, 10)}: ${i.line}`;

const LINE = /^(Rising|Seen|Fading), read (\d{4}-\d{2}-\d{2}): (.*)$/s;

const SAID =
  /^(?:format|topic|hook|moment) "(.+)", (?:reported (?:rising by \d+ sites|fading)|seen, direction not known|over a week old) in [^:]+: (.+)$/s;

/** Pure: a line without ScaleX's English around it: what the thing is, and what happens in it. */
export function marketSaid(line: string): string {
  const [, name, how] = SAID.exec(line) ?? [];
  return name && how ? `${name}: ${how}` : line;
}

/** Pure: a stored market line taken apart again, for the screen; null when it isn't one. */
export function marketParts(
  text: string,
): { state: MarketItem["state"]; read_on: string; line: string } | null {
  const [, word, read_on, line] = LINE.exec(text) ?? [];
  const state = ORDER.find((s) => STATE_WORD[s] === word);
  return state && read_on && line !== undefined ? { state, read_on, line } : null;
}
