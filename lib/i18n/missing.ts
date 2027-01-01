// A word a screen asked for and does not have. It is left blank for the
// person, and told to whoever watches the errors: `reportError` reaches
// Sentry the way a crash on a page does (instrumentation-client.ts). Each is
// told once. The message is a key and a language, nothing of the business.

const told = new Set<string>();

export function missingWord(error: Error): void {
  if (told.has(error.message)) return;
  told.add(error.message);
  if (typeof window !== "undefined" && typeof reportError === "function") reportError(error);
  else console.error(error);
}
