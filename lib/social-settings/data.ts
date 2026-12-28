// The settings checked on a business's accounts, as data
// (specs/account-settings-v1.json; the research is in account-settings-v1.md).

import file from "../../specs/account-settings-v1.json";
import type { SettingPlatform } from "./types";
import { SETTING_PLATFORMS } from "./types";

export interface Setting {
  id: string;
  platform: SettingPlatform;
  /** The value that gives the widest reach, said as a state. */
  goal: string;
  ask: string;
  why: string;
  path: readonly string[];
  sure: "platform" | "tested";
  sources: readonly string[];
  /**
   * `settles`: the connection's answer decides. `shows`: the connection gives
   * the words, and only the owner can say whether they fit.
   */
  see:
    | {
        how: "connection";
        provider: string;
        permission: string;
        field: string;
        answers: "settles" | "shows";
      }
    | { how: "owner"; why: string };
  /** Only for a business people can visit or that serves an area. */
  needs_place?: boolean;
  may_not_apply?: boolean;
}

export interface Source {
  url: string;
  date: string | null;
  read_on: string;
  verified: boolean;
}
export interface Myth {
  id: string;
  platform: SettingPlatform;
  claim: string;
  why: string;
  source: string | null;
}

export const SETTINGS = file.settings as readonly Setting[];
export const SOURCES = file.sources as Readonly<Record<string, Source>>;
export const MYTHS = file.myths as readonly Myth[];

export const settingsOf = (platform: SettingPlatform): Setting[] =>
  SETTINGS.filter((s) => s.platform === platform);

export const settingById = (id: unknown): Setting | null =>
  SETTINGS.find((s) => s.id === id) ?? null;

export const isSettingPlatform = (v: unknown): v is SettingPlatform =>
  typeof v === "string" && (SETTING_PLATFORMS as readonly string[]).includes(v);

export const SETTING_PLATFORM_NAME: Readonly<Record<SettingPlatform, string>> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  google: "Google",
};
