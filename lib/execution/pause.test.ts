// The watch-log line of a reconnect: with nothing waiting it says only that
// the platform is back, and one post is not "posts".

import { describe, expect, it } from "vitest";
import { resumedLine } from "./pause";

describe("a reconnect's line", () => {
  it("promises nothing when nothing waited", () => {
    expect(resumedLine("Instagram", "post", 0)).toBe("Instagram is reconnected.");
    expect(resumedLine("Meta ads", "ad change", 0)).toBe("Meta ads is reconnected.");
  });

  it("counts what goes out, one or more", () => {
    expect(resumedLine("Instagram", "post", 1)).toBe(
      "Instagram is reconnected. 1 post is back in the queue and goes out on the next run, through every check again.",
    );
    expect(resumedLine("Instagram", "post", 2)).toBe(
      "Instagram is reconnected. 2 posts are back in the queue and go out on the next run, through every check again.",
    );
    expect(resumedLine("Meta ads", "ad change", 1)).toContain("1 ad change goes out");
    expect(resumedLine("Meta ads", "ad change", 3)).toContain("3 ad changes go out");
  });
});
