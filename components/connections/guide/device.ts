// Which device the reader is on, from what their browser says about itself
// (TASKS-MARKETING G-5). Pure but for browserHints. When the hints don't settle
// it the answer is null, and the guide shows its computer version.

import type { Device } from "./types";

export const DEVICES: readonly Device[] = ["windows", "mac", "linux", "phone"];

export interface DeviceHints {
  userAgent: string;
  /** navigator.userAgentData.platform, where the browser has it. */
  platform?: string | undefined;
  /** navigator.userAgentData.mobile, where the browser has it. */
  mobile?: boolean | undefined;
  touchPoints: number;
}

export function isDevice(value: unknown): value is Device {
  return DEVICES.some((d) => d === value);
}

/** A tablet counts as a phone: its files, copy and paste work the phone's way. */
export function deviceOf({ userAgent, platform, mobile, touchPoints }: DeviceHints): Device | null {
  if (mobile === true || platform === "Android" || platform === "iOS") return "phone";
  if (/Android|iPhone|iPad|iPod|Windows Phone/.test(userAgent)) return "phone";
  if (platform === "Windows" || /Windows NT/.test(userAgent)) return "windows";
  // An iPad asks for pages as a Mac does; no Mac has a touch screen.
  if (platform === "macOS" || /Macintosh/.test(userAgent)) {
    return touchPoints > 1 ? "phone" : "mac";
  }
  // An Android tablet asking for the computer's page says it is Linux; only touch gives it away.
  if (platform === "Linux" || /X11;.*Linux/.test(userAgent)) {
    return touchPoints > 1 ? null : "linux";
  }
  return null;
}

/** What this browser says. Only to be asked in the browser. */
export function browserHints(): DeviceHints {
  const nav = window.navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean };
  };
  return {
    userAgent: nav.userAgent,
    platform: nav.userAgentData?.platform,
    mobile: nav.userAgentData?.mobile,
    touchPoints: nav.maxTouchPoints,
  };
}
