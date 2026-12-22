// Operator helper (audit 2026-12-20, S1/S2): correct the owner records
// written before the basis fix: estimates and research at 0.75, gaps
// above 0, "Unsure" picks stored as answers. Each correction is a NEW
// record through the supersession store; the old one stays (rule 3).
//
// Dry run by default: it prints what it would change and writes nothing.
// Usage:
//   npx tsx scripts/rebase-owner-basis.ts                  (every profile, dry run)
//   npx tsx scripts/rebase-owner-basis.ts --profile <id>   (one profile, dry run)
//   npx tsx scripts/rebase-owner-basis.ts --profile <id> --apply
// Run it against the database the profiles live in, and only on purpose.
import "dotenv/config";
import { db } from "../db";
import { businessProfiles } from "../db/schema";
import { rebaseProfile } from "../lib/intake/rebase-basis";

function argAfter(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const one = argAfter("--profile");
  const ids = one
    ? [one]
    : (await db.select({ id: businessProfiles.id }).from(businessProfiles)).map((r) => r.id);

  let planned = 0;
  let written = 0;
  for (const id of ids) {
    const out = await rebaseProfile(id, apply);
    if (out.planned.length === 0) continue;
    planned += out.planned.length;
    written += out.written;
    const by = new Map<string, number>();
    for (const c of out.planned) by.set(c.why, (by.get(c.why) ?? 0) + 1);
    console.log(
      JSON.stringify({
        event: "rebase_owner_basis",
        profile_id: id,
        apply,
        planned: Object.fromEntries(by),
        written: out.written,
        sample: out.planned.slice(0, 5).map((c) => ({
          key: c.field_key,
          why: c.why,
          from: c.from,
          to: { status: c.to.status, confidence: c.to.confidence },
        })),
      }),
    );
  }
  console.log(
    `${apply ? "applied" : "dry run"}: ${ids.length} profile(s), ${planned} correction(s) planned, ${written} written`,
  );
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
