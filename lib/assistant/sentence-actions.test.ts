// A website change by sentence reads the address from the profile, and
// "none" (what 2.1.2.1 asks an owner without a site to write) is no address.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords } from "../../db/schema";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import { SENTENCE_RUNNERS } from "./sentence-actions";

const created: { account_id: string; profile_id: string }[] = [];
afterAll(async () => {
  for (const s of created) {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

it("asks for the page when the profile's website is none, and uses a real address", async () => {
  const s = await bootstrapIntake();
  created.push(s);
  const ask = async (website: string) => {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      s.profile_id,
      createField<string>({
        id: fieldId("presence.website_url"),
        value: website,
        status: "answered",
        confidence: 0.75,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: null,
      }),
    );
    const out = await SENTENCE_RUNNERS.site_change({
      profileId: s.profile_id,
      accountId: s.account_id,
      text: 'Change "Open daily" to "Open Tue–Sun" on my website',
      role: "owner",
      userId: null,
      onWord: true,
      locale: "en",
      now: new Date(),
    });
    return out.ask?.key;
  };
  expect(await ask("none")).toBe("lex.do.siteNoUrl");
  expect(await ask("None.")).toBe("lex.do.siteNoUrl");
  // The address is read: this one is refused as a money page, before any network.
  expect(await ask("https://shop.example/checkout")).toBe("lex.do.failed");
});
