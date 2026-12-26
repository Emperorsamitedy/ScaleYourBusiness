// /api/outside through the real door (only the cookie jar and the live
// seams' callers are stood in): opening asks nobody anything, a save is the
// signed-in owner's from ScaleX's own page, and each business sees its own.

import "dotenv/config";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import { users } from "../../../db/schema";
import { AUTH_COOKIE, INTAKE_COOKIE, signProfileCookie } from "../../../lib/auth/access";
import type { Role } from "../../../lib/auth/roles";
import { openSession } from "../../../lib/auth/service";
import { reopenAnswer } from "../../../components/site/OutsideScreen";
import { confidence } from "../../../lib/core/confidence";
import { createField } from "../../../lib/core/field";
import { fieldId } from "../../../lib/core/ids";
import { isoDateTime } from "../../../lib/core/iso";
import { bootstrapIntake, getIntakeState } from "../../../lib/intake/service";
import { writeField } from "../../../lib/profile/field-store";
import type * as RulesCheck from "../../../lib/research/ad-rules-check";
import type * as SocialCheckModule from "../../../lib/research/social-check";

const jar = vi.hoisted(() => new Map<string, string>());
const ran = vi.hoisted(() => ({ look: [] as string[], find: [] as string[] }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) as string } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => jar.has(name),
    set: () => undefined,
    delete: () => undefined,
  }),
  headers: async () => new Headers(),
}));
vi.mock("../../../lib/research/social-check", async (original) => ({
  ...(await original<typeof SocialCheckModule>()),
  runSocialCheck: async (a: { profileId: string }) => void ran.look.push(a.profileId),
}));
vi.mock("../../../lib/research/ad-rules-check", async (original) => ({
  ...(await original<typeof RulesCheck>()),
  findRestrictions: async (a: { profileId: string }) => void ran.find.push(a.profileId),
}));

const { GET, POST } = await import("./route");
const { PUT } = await import("../intake/route");

async function signIn(role: Role | null) {
  const s = await bootstrapIntake();
  jar.clear();
  jar.set(INTAKE_COOKIE, signProfileCookie(s.profile_id));
  // An account always keeps an owner, so another role joins one.
  for (const r of role === null ? [] : role === "owner" ? [role] : ["owner" as const, role]) {
    const email = `ou-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const [u] = await db
      .insert(users)
      .values({ account_id: s.account_id, email, display_name: "ou", role: r })
      .returning();
    jar.set(AUTH_COOKIE, (await openSession(u!)).session_token);
  }
  return s;
}
const post = (body: unknown, site = "same-origin") =>
  POST(
    new NextRequest("http://localhost:3000/api/outside", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": site },
      body: JSON.stringify(body),
    }),
  );
const save = { action: "confirm", answer: "Only adults.", applies: [], was: null };

beforeEach(() => {
  ran.look.length = 0;
  ran.find.length = 0;
});

describe("/api/outside", () => {
  it("shows an owner their business, and opening it looks at nothing", async () => {
    await signIn("owner");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      social: null,
      rules: null,
      answer: { text: null, recorded_at: null },
      can: { look: true, save: true },
    });
    expect(ran).toEqual({ look: [], find: [] });
  });

  it("looks, lists and saves for the business signed in to, and another sees none of it", async () => {
    const s = await signIn("owner");
    expect((await post({ action: "look", profile_id: "someone-else" })).status).toBe(200);
    expect((await post({ action: "find" })).status).toBe(200);
    expect(ran).toEqual({ look: [s.profile_id], find: [s.profile_id] });
    const saved = await post(save);
    expect(saved.status).toBe(200);
    expect((await saved.json()).answer.text).toBe("Only adults.");
    // The same page saving again from its old view is told the answer has changed.
    expect((await post(save)).status).toBe(409);

    await signIn("owner");
    expect((await (await GET()).json()).answer.text).toBeNull();
  });

  it("leads to the question about the addresses once it is answered, by reopening it", async () => {
    const s = await signIn("owner");
    const answered = async () => (await (await GET()).json()).questions;
    const ask = async (id: string) =>
      (await getIntakeState(s.account_id, s.profile_id, id)).question?.id;
    for (const [key, id] of [
      ["marketing.social_accounts", "8.1h"],
      ["customers.countries", "1.1c"],
    ] as const) {
      const which = key === "customers.countries" ? "countries" : "social";
      expect((await answered())[which]).toEqual({ id, answered: false });
      expect(await ask(id)).toBe(id);
      const at = isoDateTime(new Date().toISOString());
      await writeField(
        s.profile_id,
        createField<unknown>({
          id: fieldId(key),
          value: "Instagram @bodza",
          status: "answered",
          confidence: confidence(0.75),
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
        }),
      );
      expect((await answered())[which].answered).toBe(true);
      expect(await ask(id)).not.toBe(id);
      const through = ((url: string, init: RequestInit) =>
        PUT(new NextRequest(`http://localhost:3000${url}`, init as never))) as typeof fetch;
      expect(await reopenAnswer(id, through)).toBe(true);
      expect(await ask(id)).toBe(id);
    }
  });

  it("refuses another site, nobody signed in, a role that may not, and an unknown action", async () => {
    await signIn("owner");
    expect((await post(save, "cross-site")).status).toBe(403);
    expect((await post({ action: "publish" })).status).toBe(422);
    expect((await post({ ...save, answer: " " })).status).toBe(422);
    await signIn("viewer");
    for (const body of [save, { action: "look" }, { action: "find" }]) {
      expect((await post(body)).status).toBe(403);
    }
    expect((await (await GET()).json()).can).toEqual({ look: false, save: false });
    await signIn(null);
    expect((await post({ action: "find" })).status).toBe(401);
    jar.clear();
    expect((await GET()).status).toBe(401);
    expect(ran).toEqual({ look: [], find: [] });
  });
});
