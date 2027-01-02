// Writes the clip editor's English words: public/clip-editor/words/en.json,
// each text its own key. Run it after a change to what the editor says:
//
//   npx tsx scripts/clip-editor-words.ts
//
// A new language is a copy of that file with the right-hand side translated,
// named in lib/clip-editor/page.ts TRANSLATED.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { editorKeys } from "../lib/clip-editor/keys";
import { EDITOR_DIR } from "../lib/clip-editor/stage";

async function main(): Promise<void> {
  const keys = await editorKeys();
  const file = join(EDITOR_DIR, "words", "en.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(Object.fromEntries(keys.map((k) => [k, k])), null, 2) + "\n");
  console.log(`${keys.length} texts in ${file}`);
}

void main();
