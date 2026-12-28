// The reader's own device, from the browser's hints (TASKS-MARKETING G-5):
// each device by a real browser's words, and no guess where they don't say.

import { describe, expect, it } from "vitest";
import { deviceOf, isDevice } from "./device";
import type { DeviceHints } from "./device";

const CHROME = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const hints = (over: Partial<DeviceHints>): DeviceHints => ({
  userAgent: "",
  touchPoints: 0,
  ...over,
});

const WINDOWS = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME}`;
const MAC = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${CHROME}`;
const LINUX = "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const ANDROID = `Mozilla/5.0 (Linux; Android 10; K) ${CHROME}`;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15";

describe("the reader's device", () => {
  it("is read from the browser's own words", () => {
    expect(deviceOf(hints({ userAgent: WINDOWS }))).toBe("windows");
    expect(deviceOf(hints({ userAgent: MAC }))).toBe("mac");
    expect(deviceOf(hints({ userAgent: LINUX }))).toBe("linux");
    expect(deviceOf(hints({ userAgent: ANDROID, touchPoints: 5 }))).toBe("phone");
    expect(deviceOf(hints({ userAgent: IPHONE, touchPoints: 5 }))).toBe("phone");
  });

  it("is read from the platform's name alone too", () => {
    expect(deviceOf(hints({ platform: "Windows" }))).toBe("windows");
    expect(deviceOf(hints({ platform: "macOS" }))).toBe("mac");
    expect(deviceOf(hints({ platform: "Linux" }))).toBe("linux");
    expect(deviceOf(hints({ platform: "Android", mobile: false }))).toBe("phone");
    expect(deviceOf(hints({ mobile: true }))).toBe("phone");
  });

  it("a Windows computer with a touch screen is still a Windows computer", () => {
    expect(deviceOf(hints({ userAgent: WINDOWS, touchPoints: 10 }))).toBe("windows");
  });

  it("an iPad that asks as a Mac is no Mac", () => {
    expect(deviceOf(hints({ userAgent: MAC, touchPoints: 5 }))).toBe("phone");
  });

  it("is not guessed when the hints don't settle it", () => {
    expect(deviceOf(hints({}))).toBeNull();
    // Linux with a touch screen may be an Android tablet asking for the computer's page.
    expect(deviceOf(hints({ userAgent: LINUX, touchPoints: 5 }))).toBeNull();
    expect(
      deviceOf(hints({ userAgent: `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${CHROME}` })),
    ).toBeNull();
    expect(deviceOf(hints({ userAgent: "Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0)" }))).toBeNull();
  });

  it("a kept choice is one of the four, and nothing else", () => {
    expect(isDevice("mac")).toBe(true);
    expect(isDevice("computer")).toBe(false);
    expect(isDevice(null)).toBe(false);
  });
});
