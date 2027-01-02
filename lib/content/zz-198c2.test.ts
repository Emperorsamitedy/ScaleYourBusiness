import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { connections } from "../../db/schema";
import { parseIgCounts } from "../execution/providers/meta";
import { postOutcome } from "../trust/post-readback";
import { serviceFigures } from "./posting-service-readback";
import { fxBusiness, fxCleanup, fxExecuteConnection, fxPublishedItem, fxSnapshots } from "./readback-fixture";

afterAll(fxCleanup);
describe("the same reaction, read by two sign-ins", () => {
  it("is not judged worse for being read by the own sign-in", async () => {
    // Every post: 10 likes, 2 comments, 3 shares, 3 saves.
    const all = { likes: 10, comments: 2, shares: 3, saves: 3, reach: 100, views: 120 };
    const byService = serviceFigures("instagram", all);
    const byOwn = parseIgCounts({ like_count: 10, comments_count: 2 });
    const b = await fxBusiness();
    const old = await fxExecuteConnection(b.account_id);
    await db.update(connections).set({ provider: "instagram_service" }).where(eq(connections.id, old.id));
    for (let i = 0; i < 3; i++) {
      const day = `2026-09-0${1 + i * 3}`;
      await fxPublishedItem(b, { platform: "instagram", post_id: `18${i}`, published_at: `${day}T10:00:00Z` });
      await fxSnapshots(old.id, "instagram", `18${i}`, day, [{ age: 3, reach: byService.reach!, interactions: byService.interactions! }]);
    }
    const own = await fxExecuteConnection(b.account_id);
    await db.update(connections).set({ provider: "instagram_publish" }).where(eq(connections.id, own.id));
    const { item } = await fxPublishedItem(b, { platform: "instagram", post_id: "1900", published_at: "2026-10-01T10:00:00Z" });
    await fxSnapshots(own.id, "instagram", "1900", "2026-10-01", [1, 2, 3].map((age) => ({ age, interactions: byOwn.interactions! })));
    const out = await postOutcome(item);
    expect(`${out.verdict}: ${out.arithmetic}`).toMatch(/^(did_nothing|unmeasured|too_early)/);
  });
});
