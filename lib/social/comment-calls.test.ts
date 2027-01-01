// The hour's count of comment calls (TASKS-TEDI 191), on this machine's database.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { db } from "../../db";
import { rateLimits } from "../../db/schema";
import { commentCallsThisHour, noteCommentCalls } from "./comment-calls";

const KEY = "social_comment_calls:3600000:all";
// An hour of its own, far from any real one.
const at = (time: string) => new Date(`2031-05-01T${time}Z`);

afterAll(async () => {
  await db.delete(rateLimits).where(eq(rateLimits.key, KEY));
});

it("adds up within the hour, starts again in the next, and nothing counts as nothing", async () => {
  await db.delete(rateLimits).where(eq(rateLimits.key, KEY));
  expect(await commentCallsThisHour(at("10:10:00"))).toBe(0);
  await noteCommentCalls(3, at("10:05:00"));
  await noteCommentCalls(4, at("10:59:59"));
  await noteCommentCalls(0, at("10:59:59"));
  expect(await commentCallsThisHour(at("10:30:00"))).toBe(7);
  expect(await commentCallsThisHour(at("11:00:00"))).toBe(0);
  await noteCommentCalls(2, at("11:01:00"));
  expect(await commentCallsThisHour(at("11:30:00"))).toBe(2);
});
