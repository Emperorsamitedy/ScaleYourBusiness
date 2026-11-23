// The site draft's facts, against the database (TASKS-PRESENCE.md P-3): an
// answered fact is a piece; "don't know" is not a value; an offer's price is
// its stored money, minor units and currency; the business type is worded in
// the reader's language. Nothing is fetched and no model is called.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents, offers } from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { money } from "../core/money";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import { loadPresence, loadSiteFacts } from "./load";

const created: { account_id: string; profile_id: string }[] = [];

beforeEach(() => {
  vi.stubGlobal("fetch", () => {
    throw new Error("the real network was called");
  });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const s of created) {
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, s.profile_id));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(offers).where(eq(offers.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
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

describe("the site draft is read from the fact sheet as it stands", () => {
  it("holds the owner's answers and offers, and leaves an unknown out", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    await answer(s.profile_id, "identity.legal_name", "Anna's Bakery");
    await answer(s.profile_id, "identity.description", "Sourdough every morning.");
    await answer(s.profile_id, "presence.opening_hours", null, "unknown");
    const [offer] = await db
      .insert(offers)
      .values({ profile_id: s.profile_id, kind: "physical" })
      .returning({ id: offers.id });
    await answer(s.profile_id, `offers.${offer!.id}.name`, "Sourdough loaf");
    await answer(s.profile_id, `offers.${offer!.id}.price`, money(180_000, "HUF"));

    const facts = await loadSiteFacts(s.profile_id, "en");
    expect(facts).toMatchObject({
      name: "Anna's Bakery",
      description: "Sourdough every morning.",
      opening_hours: null,
      address: null,
      offers: [
        { id: offer!.id, name: "Sourdough loaf", description: null, price: money(180_000, "HUF") },
      ],
    });

    const view = await loadPresence(s.account_id, s.profile_id, "en");
    expect(view.site.ready).toBe(true);
    expect(view.site.gaps.map((g) => g.field)).toEqual([
      "presence.opening_hours",
      "legal.postal_address",
    ]);
    expect(view.states.map((st) => st.kind)).toEqual([
      "website",
      "facebook",
      "instagram",
      "tiktok",
    ]);
  });
});
