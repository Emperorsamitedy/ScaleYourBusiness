// For the tests of readers of an answer in the owner's own words: the answer,
// and what stands beside it, as the interview records them (data-model §3.4).

import type { Nearness } from "../core/own-words";
import { nearestKey, nearestNote } from "../core/own-words";

export const ownWords = (label_raw: string) => ({ code: "other", label_raw });

/** An answer, as its record holds it. */
export const said = (value: unknown) => ({
  value,
  status: "answered",
  source: { kind: "owner_input" },
  note: null,
});

/** What `words` are nearest to, as ScaleX read it, or as the owner placed it. */
export const nearest = (
  value: unknown,
  words: string,
  how: { confirmed?: boolean; says?: Nearness } = {},
) => ({
  value,
  status: "inferred",
  source: {
    kind: "inferred",
    derived_from: ["identity.business_type"],
    method: "nearest option",
    ...(how.confirmed ? { confirmed: true } : {}),
  },
  note: nearestNote(how.says ?? "same_kind", words),
});

/** A choice in own words with its nearest beside it, keyed as the records are. */
export const chose = (
  key: string,
  words: string,
  near?: string,
  how?: Parameters<typeof nearest>[2],
) => ({
  [key]: said(ownWords(words)),
  ...(near === undefined ? {} : { [nearestKey(key)]: nearest({ code: near }, words, how) }),
});
