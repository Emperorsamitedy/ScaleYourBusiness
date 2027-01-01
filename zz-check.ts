import { readFileSync } from "node:fs";
import { checkBrief, extractJson, type BriefSource } from "./lib/content/brief";
import { borrowedIndex } from "./lib/content/overlap";
const [dir, ...files] = process.argv.slice(2) as string[];
const sources = JSON.parse(readFileSync(`${dir}/sources-full.json`, "utf8")) as BriefSource[];
const index = borrowedIndex(sources.filter((s) => s.kind === "market").map((s) => ({ ref: s.ref, text: s.text })));
for (const f of files) {
  const text = readFileSync(`${dir}/${f}`, "utf8");
  const r = checkBrief(extractJson(text), sources, index, ["US"]);
  console.log(f, text.length, r.ok ? `ok, ${r.brief.hooks.length} hooks, dropped ${r.dropped ?? 0}` : "REFUSED", r.ok ? "" : r.reasons);
}
process.exit(0);
