// What a project's line says about its clips (components/studio/OwnClips.tsx).

import { describe, expect, it } from "vitest";
import { clipsNote } from "./OwnClips";

const NOW = Date.parse("2027-01-02T12:00:00Z");

describe("the clips of an open project", () => {
  it("says the day they leave, and urgently in the last week", () => {
    const far = "2027-01-28T12:00:00Z";
    const near = "2027-01-06T12:00:00Z";
    expect(clipsNote({ clips_until: far, clips_gone: false }, NOW)).toEqual({
      key: "until",
      day: far,
    });
    expect(clipsNote({ clips_until: near, clips_gone: false }, NOW)).toEqual({
      key: "soon",
      day: near,
    });
  });

  it("says they are gone once they are, and nothing where there are none", () => {
    expect(clipsNote({ clips_until: null, clips_gone: true }, NOW)).toEqual({ key: "gone" });
    expect(clipsNote({ clips_until: null, clips_gone: false }, NOW)).toBeNull();
  });
});
