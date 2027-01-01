// Pictures only: gives the made-up demo shop one made-up read of what is moving.
import { db } from "../db";
import { businessProfiles, marketReads } from "../db/schema";
import { marketKeys } from "../lib/research/market";

const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const src = (site: string, title: string, back: number | null, says: "rising" | "fading" | null) => ({ url: `https://${site}/a`, title, site, dated: back === null ? null : day(back), says });
const items = [
  { kind: "format", name: "One take, no cuts", how: "One object is made from start to finish in a single shot, with the sound of the work left in.", platform: "tiktok", scope: "trade", direction: "rising", first_seen: day(5), sources: [src("example.com", "Formats rising this month", 3, "rising"), src("example.org", "What small makers post", 6, "rising")] },
  { kind: "hook", name: "\u201cYou asked how long this takes\u201d", how: "Opens on the finished piece, then cuts back to the first minute of work.", platform: "instagram", scope: "general", direction: "rising", first_seen: day(4), sources: [src("example.com", "Openings that hold", 2, "rising")] },
  { kind: "moment", name: "January reset", how: "People tidy kitchens and replace everyday things in the first two weeks of the year.", platform: "any", scope: "country", direction: "seen", first_seen: null, sources: [src("example.org", "January shopping", 9, null)] },
  { kind: "topic", name: "Hand-made against factory-made", how: "Two mugs side by side; the viewer guesses which one is made by hand.", platform: "youtube", scope: "trade", direction: "seen", first_seen: null, sources: [src("example.net", "Craft on Shorts", null, null)] },
  { kind: "format", name: "Fast price lists over music", how: "Prices flash past over a loud track.", platform: "tiktok", scope: "general", direction: "fading", first_seen: null, sources: [src("example.com", "Formats people skip now", 8, "fading")] },
];
async function main() {
  for (const p of await db.select().from(businessProfiles)) {
    const { keys, missing } = await marketKeys(p.id);
    console.log(p.id, missing, JSON.stringify(keys));
    for (const k of keys) for (const language of ["en", "hu-HU", "de-DE"] as const)
      await db.insert(marketReads).values({ ...k, language, status: "read", searches: 6, read_at: new Date(Date.now() - 86_400_000).toISOString(), items } as typeof marketReads.$inferInsert);
  }
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
