// /api/intake/nearest: what the owner says their words are closest to. Saying
// it takes the role an answer does; reading the list doesn't.

import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const roles = vi.hoisted(() => ({ refuse: false, asked: [] as string[] }));
vi.mock("../../../../lib/auth/access", () => ({
  resolveAccess: async () => ({ profile_id: "p-1", account_id: "a-1" }),
}));
vi.mock("../../../../lib/auth/roles", () => ({
  requireRole: (_: unknown, action: string) => {
    roles.asked.push(action);
    return roles.refuse ? NextResponse.json({ error: "no" }, { status: 403 }) : null;
  },
}));
vi.mock("../../../../lib/i18n/server", () => ({ requestLocale: async () => "en" }));
const { IntakeError } = vi.hoisted(() => ({
  IntakeError: class extends Error {
    status = 409;
    code = "changed_since";
    values = {};
  },
}));
vi.mock("../../../../lib/intake/service", () => ({ IntakeError }));
type Call = (...args: unknown[]) => Promise<unknown>;
const answerNearest = vi.fn<Call>(async () => undefined);
const nearestCard = vi.fn<Call>(async () => ({ words: "w", codes: [], options: [] }));
vi.mock("../../../../lib/intake/nearest-answer", () => ({
  answerNearest: (...a: unknown[]) => answerNearest(...a),
  nearestCard: (...a: unknown[]) => nearestCard(...a),
}));

import { GET, POST } from "./route";

const url = "http://app.localhost/api/intake/nearest";
const post = (body: unknown) =>
  POST(new NextRequest(url, { method: "POST", body: JSON.stringify(body) }));
const key = "identity.business_type";

describe("/api/intake/nearest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    roles.refuse = false;
    roles.asked = [];
  });

  it("saves a yes, a no and a choice, for who may change an answer", async () => {
    for (const say of ["yes", "none", { codes: ["salon"] }]) {
      expect((await post({ key, words: "dog grooming", say })).status).toBe(200);
      expect(answerNearest).toHaveBeenLastCalledWith("p-1", key, say, "dog grooming", "en");
    }
    expect(new Set(roles.asked)).toEqual(new Set(["profile.edit"]));
  });

  it("saves nothing for anyone else, or for what it can't read", async () => {
    roles.refuse = true;
    expect((await post({ key, words: "x", say: "yes" })).status).toBe(403);
    roles.refuse = false;
    for (const body of [
      { key, words: "x", say: "maybe" },
      { key, words: "x", say: { codes: [1] } },
      { key, say: "yes" },
      { words: "x", say: "yes" },
      null,
    ]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(answerNearest).not.toHaveBeenCalled();
  });

  it("passes a refusal on with its code", async () => {
    answerNearest.mockRejectedValueOnce(new IntakeError("moved"));
    const res = await post({ key, words: "x", say: "yes" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "changed_since" });
  });

  it("reads the list for a key, and asks for one", async () => {
    expect((await GET(new NextRequest(`${url}?key=${key}`))).status).toBe(200);
    expect(nearestCard).toHaveBeenCalledWith("p-1", key, "en");
    expect((await GET(new NextRequest(url))).status).toBe(400);
  });
});
