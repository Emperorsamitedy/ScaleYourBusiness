// The page going live, end to end on the database and through the real
// execution engine (TASKS-PRESENCE.md P-4a): proposed with the exact page,
// refused before the owner's yes, published through presence_site after it,
// served at its address, counted as the business's website, and taken down
// by the engine's undo with its row kept (rule 16). No platform is asked.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  executions,
  fieldRecords,
  intakeEvents,
  modeDecisions,
  presenceSites,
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
import { approveProposal } from "../proposals/service";
import { PresenceLiveError, liveSite, publishNow, servedPage, takeDown } from "./live";
import { loadPresence } from "./load";
import { proposePresence } from "./propose";
import { storedPage } from "./publish";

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
  // The decision log, the ledger and the executions stay (rule 7); so do the rows they name.
  await db
    .delete(presenceSites)
    .where(inArray(presenceSites.profile_id, ids))
    .catch(() => undefined);
  await db
    .delete(intakeEvents)
    .where(inArray(intakeEvents.profile_id, ids))
    .catch(() => undefined);
  await db
    .delete(fieldRecords)
    .where(inArray(fieldRecords.profile_id, ids))
    .catch(() => undefined);
  for (const s of created) {
    await db
      .delete(users)
      .where(eq(users.account_id, s.account_id))
      .catch(() => undefined);
  }
});

const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });

async function answer(profileId: string, key: string, value: unknown) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

async function business() {
  const s = await bootstrapIntake();
  created.push(s);
  await db.insert(modeDecisions).values({
    profile_id: s.profile_id,
    mode: "instant",
    watch_weeks: null,
    inputs: { reasons: ["fixture"] },
    reasoning: "fixture",
    confidence: "0.900",
    review_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  });
  await answer(s.profile_id, "identity.legal_name", "Anna's Bakery");
  await answer(s.profile_id, "identity.description", "Sourdough every morning, cakes to order.");
  await answer(s.profile_id, "presence.type", "physical_only");
  await answer(s.profile_id, "marketing.social_accounts", "Facebook, Instagram and TikTok");
  const [owner] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `presence-live-${crypto.randomUUID()}@test.local`,
      display_name: "Presence owner",
      role: "owner",
    })
    .returning({ id: users.id });
  return { ...s, user_id: owner!.id };
}

describe("a business's first website, from proposal to the web and back", () => {
  it("goes up only after the yes, exactly as approved, and comes down by the engine's undo", async () => {
    const s = await business();

    const out = await proposePresence(s.profile_id, { locale: "en", limitLlm: noLimits });
    expect(out.created.map((p) => p.originating_finding)).toEqual(["presence:website"]);
    const proposal = out.created[0]!;
    const page = storedPage(proposal.action)!;
    expect(page.html).toContain("Anna&#39;s Bakery");
    expect(
      (proposal.action as { detail: { execute_on_approval: boolean } }).detail.execute_on_approval,
    ).toBe(true);

    // Before the yes: nothing goes up.
    await expect(publishNow(s.profile_id)).rejects.toBeInstanceOf(PresenceLiveError);
    expect(await servedPage(page.slug)).toBeNull();

    await approveProposal({ proposalId: proposal.id, userId: s.user_id, profileId: s.profile_id });
    const published = await publishNow(s.profile_id);
    expect(published).toEqual({ slug: page.slug, status: "succeeded" });
    expect(await servedPage(page.slug)).toBe(page.html);

    const [execution] = await db
      .select()
      .from(executions)
      .where(eq(executions.proposal_id, proposal.id));
    expect(execution).toMatchObject({
      provider: "presence_site",
      op: "publish_site",
      status: "succeeded",
    });

    // It is the business's website now.
    const view = await loadPresence(s.account_id, s.profile_id, "en");
    expect(view.states.find((x) => x.kind === "website")).toMatchObject({
      state: "present",
      basis: { how: "hosted" },
    });
    // Running it again changes nothing.
    expect(await publishNow(s.profile_id)).toEqual({ slug: page.slug, status: "succeeded" });
    expect(
      await db.select().from(presenceSites).where(eq(presenceSites.profile_id, s.profile_id)),
    ).toHaveLength(1);

    // Taken down: no longer served, the row kept.
    await takeDown(s.profile_id, s.user_id);
    expect(await servedPage(page.slug)).toBeNull();
    expect(await liveSite(s.profile_id)).toBeNull();
    const rows = await db
      .select()
      .from(presenceSites)
      .where(eq(presenceSites.profile_id, s.profile_id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.taken_down_at).not.toBeNull();

    // A page taken down can be proposed again, drafted from the answers as they are now.
    const again = await proposePresence(s.profile_id, { locale: "en", limitLlm: noLimits });
    expect(again.created.map((p) => p.originating_finding)).toEqual(["presence:website"]);
    expect(again.created[0]!.id).not.toBe(proposal.id);
  });

  it("serves no page for an address that was never live or is not an address", async () => {
    expect(await servedPage("nobody-000000")).toBeNull();
    expect(await servedPage("../../etc/passwd")).toBeNull();
  });

  it("does not propose a website it can't draft yet", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    await db.insert(modeDecisions).values({
      profile_id: s.profile_id,
      mode: "instant",
      watch_weeks: null,
      inputs: { reasons: ["fixture"] },
      reasoning: "fixture",
      confidence: "0.900",
      review_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
    await answer(s.profile_id, "presence.type", "physical_only");
    const out = await proposePresence(s.profile_id, { only: "website", limitLlm: noLimits });
    expect(out.created).toEqual([]);
    expect(out.skipped).toEqual([
      {
        ref: "presence:website",
        reason: "the page needs the business's name and what it does first",
      },
    ]);
    expect(await db.select().from(proposals).where(eq(proposals.profile_id, s.profile_id))).toEqual(
      [],
    );
  });
});
