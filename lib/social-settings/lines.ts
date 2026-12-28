// The account settings as Lex reads them (task 123 of TASKS-TEDI): what to
// change with where to tap, what waits for an answer, and the counts. What
// an account shows (its name, its bio) is left out: those are words from
// outside, and no answer about a setting needs them. Pure.

import { SETTING_PLATFORM_NAME, settingById } from "./data";
import { countsOf } from "./rules";
import type { SettingsAccount } from "./types";

/** Changes named per account; the rest are counted. */
const NAMED = 5;

export function settingsLines(accounts: readonly SettingsAccount[]): string[] {
  if (accounts.length === 0) {
    return ["Account settings: no social account is connected or confirmed, so none are checked."];
  }
  const out = [
    "Settings that decide who can find each account (ScaleX says where to tap and never changes them):",
  ];
  for (const a of accounts) {
    const n = countsOf(a);
    out.push(
      `- ${SETTING_PLATFORM_NAME[a.platform]}: ${n.right} right, ${n.change} to change, ${n.ask} for the owner to answer${a.read_at ? `, read ${a.read_at.slice(0, 10)}` : ""}.`,
    );
    for (const r of a.rows.filter((r) => r.state === "change").slice(0, NAMED)) {
      const s = settingById(r.id);
      if (s) out.push(`  to change: ${s.goal}. ${s.why} Where: ${s.path.join(" > ")}.`);
    }
  }
  return out;
}
