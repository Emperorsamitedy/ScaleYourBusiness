// What the card about account settings shows (task 123 of TASKS-TEDI). Types
// only, safe in the browser.

export const SETTING_PLATFORMS = ["instagram", "facebook", "tiktok", "youtube", "google"] as const;
export type SettingPlatform = (typeof SETTING_PLATFORMS)[number];

/** `right`: as it should be. `change`: it is not. `ask`: only the owner can say. `none`: doesn't apply. */
export type SettingState = "right" | "change" | "ask" | "none";

export interface SettingRow {
  id: string;
  state: SettingState;
  /** Read through the connection, or said by the owner; null while nobody has said. */
  basis: "seen" | "told" | null;
  /** The day it was read or said. */
  at: string | null;
  /** What the account shows now, in the account's own words. */
  shown: string | null;
  /** Said more than a month ago. */
  stale: boolean;
  /** The owner may say it doesn't apply to them. */
  may_not_apply: boolean;
  /** The platform's own page that says so. */
  source: string | null;
}

export interface SettingsAccount {
  platform: SettingPlatform;
  handle: string | null;
  url: string | null;
  /** ScaleX can read its settings through the connection. */
  connected: boolean;
  /** Connected for posting only (the posting service): its settings are the owner's to answer. */
  posting?: boolean;
  /** When ScaleX last read it through the connection. */
  read_at: string | null;
  /** The last read gave nothing back. */
  failed: boolean;
  rows: SettingRow[];
}

export interface SettingsView {
  accounts: SettingsAccount[];
  can: { change: boolean };
}

export type SettingAnswer = "yes" | "no" | "none";
export const SETTING_ANSWERS: readonly SettingAnswer[] = ["yes", "no", "none"];

/** What came of "Done": ticked, the platform still shows the old value, or it gave nothing back. */
export type DoneOutcome = "right" | "still" | "failed";

export interface SettingsReply extends SettingsView {
  outcome?: DoneOutcome;
}
