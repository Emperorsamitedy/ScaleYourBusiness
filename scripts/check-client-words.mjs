/* global process, console */
// After a build: the browser's code must not hold a message catalogue. The
// pages send the words they need (lib/i18n/page-words.ts); until 2027-01-01
// one import of messages/en.json in a file the frame used put all of it, about
// 220 KB compressed, into the code of every page. Counts the catalogues'
// sentences found in the built files, without the small parts of the English
// that are there on purpose (lib/i18n/english/).

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Sentences that are also written in the code add up to a little; a catalogue to hundreds of thousands. */
const MOST = 15_000;
const CHUNKS = ".next/static";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const leaves = (tree) =>
  typeof tree === "string" ? [tree] : Object.values(tree).flatMap((v) => leaves(v));
// A bundler may quote and escape a sentence its own way: both sides are compared without.
const bare = (s) => s.replace(/["'`\\]/g, "");
const long = (s) => s.length >= 40 && !s.includes("\n");

const meant = new Set(
  readdirSync("lib/i18n/english").flatMap((f) =>
    leaves(read(join("lib/i18n/english", f))).map(bare),
  ),
);
const files = readdirSync(CHUNKS, { recursive: true, encoding: "utf8" }).filter((f) =>
  f.endsWith(".js"),
);
if (files.length === 0) throw new Error(`No built files in ${CHUNKS}`);
const code = files.map((f) => [f, bare(readFileSync(join(CHUNKS, f), "utf8"))]);

let bad = false;
for (const name of readdirSync("messages").filter((f) => f.endsWith(".json"))) {
  const lines = [...new Set(leaves(read(join("messages", name))).map(bare))].filter(
    (s) => long(s) && !meant.has(s),
  );
  let found = 0;
  const where = new Map();
  for (const line of lines) {
    const hit = code.find(([, text]) => text.includes(line));
    if (!hit) continue;
    found += line.length;
    where.set(hit[0], (where.get(hit[0]) ?? 0) + line.length);
  }
  console.log(`${name}: ${found} characters of it in the browser's code (at most ${MOST})`);
  if (found > MOST) {
    bad = true;
    console.error([...where].sort((a, b) => b[1] - a[1]).slice(0, 5));
  }
}
if (bad) {
  console.error("A message catalogue is in the browser's code: see lib/i18n/english.ts.");
  process.exit(1);
}
