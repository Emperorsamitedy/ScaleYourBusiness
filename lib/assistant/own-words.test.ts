// What a follow-up answers with, read apart from the message it follows. The
// rest of ./own-words runs against the database in changes.test.ts.

import { describe, expect, it } from "vitest";
import { saidNow } from "./own-words";

describe("the reply in a value read over two messages", () => {
  it("parts a short reply from what was said before it", () => {
    expect(saidNow("hair studio Yes", "yes.")).toEqual({ words: "yes", before: "hair studio" });
    expect(saidNow("hair studio pet hotel", "pet hotel")).toEqual({
      words: "pet hotel",
      before: "hair studio",
    });
  });

  it("leaves a value of one message whole", () => {
    const said = "Change my kind of business to barista training school";
    expect(saidNow("barista training school", said)).toEqual({
      words: "barista training school",
      before: null,
    });
    expect(saidNow("yes", "yes")).toEqual({ words: "yes", before: null });
    expect(saidNow("oh yes", "")).toEqual({ words: "oh yes", before: null });
  });
});
