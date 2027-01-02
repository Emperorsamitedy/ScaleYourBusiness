// Counts the server parts of a finished `vercel build` and says what is in each.
// Vercel's free plan takes 12 in one deployment and refuses the whole deploy
// past that (2 January 2027). Routes share a part when their settings are the
// same (maxDuration) and the part stays under 250 MB, so a new time limit or a
// file read by a path the build can't follow makes more of them.
//
//   npx vercel build && node scripts/server-parts.mjs     (or .github/workflows/server-parts.yml)

import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import console from "node:console";
import process from "node:process";

const MOST = 12;
const ROOT = ".vercel/output/functions";

const parts = new Map();
(function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const at = join(dir, entry.name);
    if (entry.name.endsWith(".func")) {
      const real = realpathSync(at);
      parts.set(real, [...(parts.get(real) ?? []), relative(ROOT, at).replace(/\.func$/, "")]);
    } else if (entry.isDirectory()) walk(at);
  }
})(ROOT);

const sizeOf = (file) => {
  try {
    const s = statSync(file);
    return s.isFile() ? s.size : 0;
  } catch {
    return 0;
  }
};
const rows = [...parts].map(([dir, routes]) => {
  const config = JSON.parse(readFileSync(join(dir, ".vc-config.json"), "utf8"));
  const files = Object.values(config.filePathMap ?? {});
  const own = readdirSync(dir, { recursive: true }).map((f) => join(dir, String(f)));
  const bytes = [...files, ...own].reduce((n, f) => n + sizeOf(f), 0);
  return { mb: Math.round(bytes / 1024 / 1024), limit: config.maxDuration ?? "default", routes };
});
for (const r of rows.sort((a, b) => b.mb - a.mb))
  console.log(
    `${r.mb} MB, time limit ${r.limit}, ${r.routes.length} routes: ${r.routes.slice(0, 4).join(", ")}`,
  );
console.log(`${parts.size} server parts of ${MOST}`);
if (parts.size > MOST) process.exitCode = 1;
