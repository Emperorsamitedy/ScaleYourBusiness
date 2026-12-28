// What a route file really does, for the tests that read the routes' source
// (isolation.test.ts, role-wiring.test.ts). A route may hand a method to a
// shared handler (`export const POST = startHandler("square");`); the check
// that matters is then in the handler, so its text is put in the line's place.
// A handler that isn't in one of HANDLER_FILES is left as it stands, and the
// tests refuse the route as before.

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Files whose exported functions are route handlers. */
export const HANDLER_FILES = ["lib/connectors/oauth/handlers.ts"] as const;

const HANDED_OVER = /^export const (GET|POST|PUT|PATCH|DELETE) = (\w+)(?:\([^()]*\))?;$/gm;

/** Pure: each exported function of a file, by its name, up to its closing brace. */
export function exportedFunctions(source: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of source.matchAll(/^export (?:async )?(?=function (\w+))([\s\S]*?^\}(?=\r?$))/gm)) {
    out.set(m[1]!, m[2]!);
  }
  return out;
}

/** Pure: a route's source with the shared handlers it uses written out. */
export function withHandlers(source: string, handlers: ReadonlyMap<string, string>): string {
  return source.replace(HANDED_OVER, (line, method: string, name: string) => {
    const body = source.includes("oauth/handlers") ? handlers.get(name) : undefined;
    return body === undefined ? line : `export const ${method} = ${body};`;
  });
}

let known: Map<string, string> | null = null;

/** A route file's source, its shared handlers written out. */
export function readRoute(path: string): string {
  known ??= new Map(
    HANDLER_FILES.flatMap((f) => [
      ...exportedFunctions(readFileSync(join(process.cwd(), f), "utf8")),
    ]),
  );
  return withHandlers(readFileSync(path, "utf8"), known);
}
