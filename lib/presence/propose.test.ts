// Proposing what a business lacks (TASKS-PRESENCE.md P-2), against the
// database: a missing website or page becomes one proposal each, through
// the one path that logs it; an unknown becomes none; the owner's rule
// against new platforms blocks it and the block is kept in view (rule 14);
// a decline is not proposed again; nothing before the business is in care.
// No model is called and no platform is asked.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  decisionLog,
  fieldRecords,
  intakeEvents,
  modeDecisions,
  proposals,
  users,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import { BOUNDARIES_KEY } from "../proposals/hard-limits";
import { rejectProposal } from "../proposals/service";
import { presenceProposals, proposePresence } from "./propose";

const created: { account_id: string; profile_id: string }[] = [];

beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("the real network was called");
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  const ids = created.map((s) => s.profile_id);
  if (ids.length === 0) return;
  // The decision log is append-only (rule 7): its rows, and so the profiles they name, stay.
  await db
    .delete(proposals)
    .where(inArray(proposals.profile_id, ids))
    .catch(() => undefined);
  await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  for (const s of created) {
    await db
      .delete(users)
      .where(eq(users.account_id, s.account_id))
      .catch(() => undefined);
    await db
      .delete(businessProfiles)
      .where(eq(businessProfiles.id, s.profile_id))
      .catch(() => undefined);
    await db
      .delete(accounts)
      .where(eq(accounts.id, s.account_id))
      .catch(() => undefined);
  }
});

const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });
const noNewPlatforms: LimitLlm = async () => ({
  text: JSON.stringify({
    limits: [{ code: "no_new_platforms", quote: "no new social media, ever" }],
  }),
  calls: [],
});

async function answer(
  profileId: string,
  key: string,
  value: unknown,
  status: "answered" | "unknown" = "answered",
) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value: status === "answered" ? value : null,
      status,
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

async function business(opts: { inCare?: boolean } = {}) {
  const s = await bootstrapIntake();
  created.push(s);
  if (opts.inCare !== false) {
    await db.insert(modeDecisions).values({
      profile_id: s.profile_id,
      mode: "instant",
      watch_weeks: null,
      inputs: { reasons: ["fixture"] },
      reasoning: "fixture",
      confidence: "0.900",
      review_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
  }
  return s;
}

async function rows(profileId: string) {
  return db.select().from(proposals).where(eq(proposals.profile_id, profileId));
}

describe("a business with no website and no pages", () => {
  it("gets one proposal per thing to build, each logged, each saying it only records a yes", async () => {
    const s = await business();
    await answer(s.profile_id, "presence.type", "physical_only");
    await answer(s.profile_id, "identity.legal_name", "Anna's Bakery");
    await answer(s.profile_id, "identity.description", "Sourdough every morning.");
    await answer(s.profile_id, "marketing.social_accounts", "none yet");

    const out = await proposePresence(s.profile_id, { limitLlm: noLimits });
    expect(out.held).toBeNull();
    expect(out.created).toHaveLength(3);
    const got = await rows(s.profile_id);
    expect(got.map((p) => p.originating_finding).sort()).toEqual([
      "presence:meta",
      "presence:tiktok",
      "presence:website",
    ]);
    for (const p of got) {
      expect(p.status).toBe("pending");
      expect(p.module).toBe("presence");
      const action = p.action as {
        kind: string;
        detail: {
          draft_only?: boolean;
          execute_on_approval?: boolean;
          site?: unknown;
          sending: string;
        };
      };
      expect(action.kind).toBe("channel_expansion");
      if (p.originating_finding === "presence:website") {
        // P-4a: the website proposal carries the exact page, and runs on approval.
        expect(action.detail.execute_on_approval).toBe(true);
        expect(action.detail.site).toBeTruthy();
        expect(action.detail.sending).toMatch(/^Approving puts this exact page on the web/);
      } else {
        expect(action.detail.draft_only).toBe(true);
        expect(action.detail.sending).toMatch(/^Approving records your yes\./);
      }
      expect(action.detail.sending).not.toMatch(
        /I (create|made|will create) (the|your|an?) (account|page)/i,
      );
    }
    const meta = got.find((p) => p.originating_finding === "presence:meta")!;
    const evidence = (
      meta.scenario as { assumptions: { statement: string; source_field: string | null }[] }
    ).assumptions;
    expect(evidence[0]).toMatchObject({
      statement:
        'No Facebook Page: your answer about social accounts doesn\'t say you have one: "none yet"',
      source_field: "marketing.social_accounts",
    });

    const logged = await db
      .select({ kind: decisionLog.kind })
      .from(decisionLog)
      .where(
        inArray(
          decisionLog.ref_id,
          got.map((p) => p.id),
        ),
      );
    expect(logged.map((l) => l.kind)).toEqual(["proposal", "proposal", "proposal"]);

    // A second run proposes nothing new.
    const again = await proposePresence(s.profile_id, { limitLlm: noLimits });
    expect(again.created).toEqual([]);
    expect(again.skipped.map((x) => x.reason)).toEqual([
      "already proposed",
      "already proposed",
      "already proposed",
    ]);

    const latest = await presenceProposals(s.profile_id);
    expect(Object.keys(latest).sort()).toEqual(["meta", "tiktok", "website"]);
    expect(latest.website?.status).toBe("pending");
  });

  it("proposes one target when asked for one", async () => {
    const s = await business();
    await answer(s.profile_id, "presence.type", "physical_only");
    await answer(s.profile_id, "identity.legal_name", "Anna's Bakery");
    await answer(s.profile_id, "identity.description", "Sourdough every morning.");
    await answer(s.profile_id, "marketing.social_accounts", "none");
    const out = await proposePresence(s.profile_id, { only: "website", limitLlm: noLimits });
    expect(out.created.map((p) => p.originating_finding)).toEqual(["presence:website"]);
  });
});

describe("what is not proposed", () => {
  it("nothing for what is only unknown (rule 5)", async () => {
    const s = await business();
    await answer(s.profile_id, "presence.type", "both");
    await answer(s.profile_id, "presence.website_url", null, "unknown");
    const out = await proposePresence(s.profile_id, { limitLlm: noLimits });
    expect(out.created).toEqual([]);
    expect(await rows(s.profile_id)).toEqual([]);
  });

  it("nothing for a business that has them", async () => {
    const s = await business();
    await answer(s.profile_id, "presence.website_url", "https://annabakes.example");
    await answer(
      s.profile_id,
      "marketing.social_accounts",
      "Facebook and Instagram @annabakes, TikTok too",
    );
    const out = await proposePresence(s.profile_id, { limitLlm: noLimits });
    expect(out.created).toEqual([]);
  });

  it("nothing before the business is in care", async () => {
    const s = await business({ inCare: false });
    await answer(s.profile_id, "presence.type", "physical_only");
    const out = await proposePresence(s.profile_id, { limitLlm: noLimits });
    expect(out.held).toMatch(/once you've chosen how I work for you/);
    expect(await rows(s.profile_id)).toEqual([]);
  });

  it("a declined one is not proposed again", async () => {
    const s = await business();
    await answer(s.profile_id, "presence.type", "physical_only");
    await answer(s.profile_id, "identity.legal_name", "Anna's Bakery");
    await answer(s.profile_id, "identity.description", "Sourdough every morning.");
    await answer(s.profile_id, "marketing.social_accounts", "Instagram, Facebook and TikTok");
    const [first] = (await proposePresence(s.profile_id, { limitLlm: noLimits })).created;
    expect(first?.originating_finding).toBe("presence:website");
    const [owner] = await db
      .insert(users)
      .values({
        account_id: s.account_id,
        email: `presence-${crypto.randomUUID()}@test.local`,
        display_name: "Presence owner",
        role: "owner",
      })
      .returning({ id: users.id });
    await rejectProposal({ proposalId: first!.id, userId: owner!.id, reason: "not now" });
    const again = await proposePresence(s.profile_id, { limitLlm: noLimits });
    expect(again.created).toEqual([]);
    expect(again.skipped).toEqual([
      { ref: "presence:website", reason: "you declined this before" },
    ]);
  });
});

describe("the owner's own rule (rule 14)", () => {
  it("blocks it, and the block is kept in view with the owner's words", async () => {
    const s = await business();
    await answer(s.profile_id, BOUNDARIES_KEY, "no new social media, ever");
    await answer(s.profile_id, "presence.type", "both");
    await answer(s.profile_id, "presence.website_url", "https://annabakes.example");
    await answer(s.profile_id, "marketing.social_accounts", "just Facebook and Instagram");
    const out = await proposePresence(s.profile_id, { limitLlm: noNewPlatforms });
    expect(out.created).toEqual([]);
    expect(out.blocked).toHaveLength(1);
    expect(out.blocked[0]!.originating_finding).toBe("presence:tiktok");
    expect(out.blocked[0]!.blocked_by_limit).toContain("no new social media, ever");
  });

  it("no social media blocks the page and not a first website", async () => {
    const s = await business();
    await answer(s.profile_id, BOUNDARIES_KEY, "No social media");
    await answer(s.profile_id, "presence.type", "physical_only");
    await answer(s.profile_id, "identity.legal_name", "A Bakery");
    await answer(s.profile_id, "identity.description", "Sourdough every morning.");
    await answer(s.profile_id, "marketing.social_accounts", "just Facebook and Instagram");
    const out = await proposePresence(s.profile_id, {
      limitLlm: async () => ({
        text: JSON.stringify({ limits: [{ code: "no_new_platforms", quote: "No social media" }] }),
        calls: [],
      }),
    });
    expect(out.created.map((p) => p.originating_finding)).toEqual(["presence:website"]);
    expect(out.blocked.map((p) => p.originating_finding)).toEqual(["presence:tiktok"]);
  });
});
