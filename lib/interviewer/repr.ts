// An answer as the model that picks the next question is shown it. What a
// person wrote stays words, long enough to follow on from: as raw JSON cut at
// 80 characters, a third of it was the wrapper. Pure.

import { answerWithWords, saidFor } from "../core/own-words";
import type { Facts } from "../core/own-words";
import { nearestShown } from "../intake/nearest-view";
import { ownWordsSaid, withSaidBeside } from "../llm/own-words";

/** The most of a text answer that is shown; own words on a list are at most 200 as it is. */
export const SAID_CHARS = 300;
const OTHER_CHARS = 80;
/** A list just answered keeps more of itself: what follows is picked from it. */
export const ASKED_CHARS = 160;

const clip = (s: string, most: number): string =>
  s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s;
const code = (v: unknown): string => String((v as { code?: unknown } | null)?.code ?? v);

/** Pure: the answer under `key`, with what is kept beside it where it is in their own words. */
export function answerRepr(
  key: string,
  value: unknown,
  facts: Facts = { [key]: { value } },
  most = OTHER_CHARS,
): string {
  const answer = answerWithWords(key, facts) ?? value;
  const own = ownWordsSaid(
    answer,
    nearestShown(key, facts, (c) => c),
    code,
  );
  if (own !== null) return own;
  if (typeof answer === "string") return JSON.stringify(clip(answer, SAID_CHARS));
  const said = saidFor(key, facts);
  return withSaidBeside(
    clip(JSON.stringify(answer) ?? "null", most),
    said === null ? null : clip(said, SAID_CHARS),
  );
}
