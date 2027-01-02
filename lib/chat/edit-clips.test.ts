// "Edit my clips", said to Lex in the main chat (TASKS-TEDI 196): while Lex is
// in the clip editor the words open it, and no model is asked. Switched off,
// the chat is what it was.

import "dotenv/config";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { openProject } from "../clips/projects";
import type { TestBusiness } from "../clips/test-business";
import { removeBusiness, testBusiness } from "../clips/test-business";
import type { Role } from "../auth/role-actions";
import { postMessage } from "./service";

let mine: TestBusiness;
beforeAll(async () => {
  mine = await testBusiness();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => removeBusiness(mine));

const never = async () => {
  throw new Error("a model was asked");
};
const say = (
  text: string,
  role: Role = "owner",
  locale: "en" | "hu-HU" = "en",
  userId = mine.owner.id,
) =>
  postMessage(
    ...([mine.profile_id, mine.account_id, text] as const),
    { intentLlm: never, answerLlm: never },
    ...([role, locale, null, userId] as const),
  );

describe("'edit my clips' in the main chat", () => {
  it("opens the clip editor, in the language that was asked in", async () => {
    vi.stubEnv("CLIP_LEX", "on");
    const first = await say("Edit my clips");
    expect(first.open).toMatch(/^\/studio\/editor\//);
    expect(first.reply.text).toMatch(/Add your clips there/);
    const { href } = await openProject({
      ...{ profileId: mine.profile_id, userId: mine.owner.id, title: "Soup" },
    });
    expect((await say("Vágd meg a klipjeimet", "owner", "hu-HU")).open).toBe(href);
  });

  it("opens nothing for somebody who may only look", async () => {
    vi.stubEnv("CLIP_LEX", "on");
    const r = await say("Edit my clips", "viewer", "en", mine.viewer.id);
    expect(r.open).toBeUndefined();
    expect(r.proposal_id).toBeNull();
  });

  it("is an ordinary message while Lex isn't in the editor", async () => {
    vi.stubEnv("CLIP_LEX", "");
    await expect(say("Edit my clips")).rejects.toThrow("a model was asked");
  });
});
