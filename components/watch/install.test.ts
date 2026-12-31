import { describe, expect, it } from "vitest";
import manifest from "../../app/manifest";
import { installWay } from "./install";

const at = (userAgent: string, over: Partial<Parameters<typeof installWay>[0]> = {}) =>
  installWay({ userAgent, touchPoints: 0, standalone: false, offered: false, ...over });
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/605.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel) Chrome/145 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Firefox/150";

describe("putting ScaleX on the home screen (TASKS-TEDI 136)", () => {
  it("uses the browser's own offer where there is one", () => {
    expect(at(ANDROID, { offered: true })).toBe("button");
    expect(at(WINDOWS, { offered: true })).toBe("button");
  });
  it("says the presses on a phone that offers nothing, an iPad that calls itself a Mac included", () => {
    expect(at(IPHONE)).toBe("iphone");
    expect(at(MAC, { touchPoints: 5 })).toBe("iphone");
    expect(at(ANDROID)).toBe("android");
  });
  it("shows nothing where it is installed already, or can't be", () => {
    expect(at(IPHONE, { standalone: true })).toBeNull();
    expect(at(MAC)).toBeNull();
    expect(at(WINDOWS)).toBeNull();
  });
  it("opens in the app's own colours", () => {
    expect(manifest()).toMatchObject({ background_color: "#132119", theme_color: "#0e1a13" });
  });
});
