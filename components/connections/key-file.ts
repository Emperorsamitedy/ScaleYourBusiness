// Whether a file the owner chose is a Google key file (TASKS-MARKETING G-3):
// the same check the connectors make (lib/connectors/providers/
// ga4.ts and search-console.ts). Pure, and run in the browser before the
// file's words reach the box, so a wrong file is refused at once and nothing
// is sent anywhere.

/** A key file is a few kilobytes; anything larger is another file, and isn't read. */
export const KEY_FILE_MAX_BYTES = 100_000;

export function isGoogleKeyFile(text: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null) return false;
  const key = parsed as Record<string, unknown>;
  return (
    key["type"] === "service_account" &&
    typeof key["client_email"] === "string" &&
    key["client_email"].endsWith(".iam.gserviceaccount.com") &&
    typeof key["private_key"] === "string" &&
    key["private_key"].includes("PRIVATE KEY")
  );
}
