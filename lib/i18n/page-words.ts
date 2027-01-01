// Each page carries only the words its own browser code can say.
//
// Until 2027-01-01 every page carried the whole catalogue, about 790 KB of
// it, whatever it showed. page-words.json lists what each folder of app/
// needs; scripts/page-words.ts makes it from the code, and
// page-words.test.ts fails when something is used and not listed.
//
// Pure and safe in the browser.

/** A catalogue, or a part of one. */
export interface Words {
  [key: string]: string | Words;
}

/** Pure: only these paths of a catalogue, in the catalogue's own shape. */
export function pickWords(all: Words, paths: readonly string[]): Words {
  const out: Words = {};
  for (const path of paths) {
    const keys = path.split(".");
    const last = keys.pop();
    if (last === undefined) continue;
    let from: string | Words | undefined = all;
    let to = out;
    for (const key of keys) {
      from = typeof from === "object" ? from[key] : undefined;
      if (typeof from !== "object") break;
      const next = to[key];
      to = typeof next === "object" ? next : (to[key] = {});
    }
    if (typeof from !== "object") continue;
    const found = from[last];
    if (found === undefined) continue;
    const had = to[last];
    // A copy where a smaller part of it was picked already, never the catalogue's own.
    to[last] = typeof had === "object" && typeof found === "object" ? { ...had, ...found } : found;
  }
  return out;
}

/** A copy of a catalogue, or a part of one, whose branches are its own. */
export function copyWords(words: Words): Words {
  return fillIn({}, words);
}

/** Puts into a catalogue what it lacks of another, and changes nothing it has. Returns it. */
export function fillIn(into: Words, from: Words): Words {
  for (const [key, value] of Object.entries(from)) {
    const has = into[key];
    if (typeof value === "string") {
      if (has === undefined) into[key] = value;
    } else if (has === undefined) into[key] = fillIn({}, value);
    else if (typeof has === "object") fillIn(has, value);
  }
  return into;
}

/** Pure: two parts of a catalogue as one; where both say something, `over` does. */
export function joinWords(under: Words, over: Words): Words {
  const out: Words = { ...under };
  for (const [key, value] of Object.entries(over)) {
    const below = out[key];
    out[key] =
      typeof below === "object" && typeof value === "object" ? joinWords(below, value) : value;
  }
  return out;
}
