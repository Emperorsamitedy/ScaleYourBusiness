// Writes the clip editor's English words: public/clip-editor/words/en.json,
// each text its own key. Run it after a change to what the editor says:
//
//   npx tsx scripts/clip-editor-words.ts
//
// Hungarian is words/hu-HU.json, and words/hu-HU.more.json for what came after
// it: lib/clip-editor/words.test.ts names every text that has no word there.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MEANING, editorKeys } from "../lib/clip-editor/keys";
import { EDITOR_DIR } from "../lib/clip-editor/stage";

async function main(): Promise<void> {
  const keys = await editorKeys();
  const file = join(EDITOR_DIR, "words", "en.json");
  mkdirSync(dirname(file), { recursive: true });
  const words = Object.fromEntries(keys.map((k) => [k, k.replace(MEANING, "")]));
  writeFileSync(file, JSON.stringify(words, null, 2) + "\n");
  console.log(`${keys.length} texts in ${file}`);
}

void main();
