import { readFileSync, writeFileSync } from "node:fs";
import { briefSystem, renderBriefPrompt, type BriefSource, type SourceKind } from "./lib/content/brief";
import { pickRules } from "./lib/marketing/knowledge";
const [dir, out] = process.argv.slice(2) as [string, string];
const [trade, sells, campaign, acts] = process.argv.slice(4) as string[];
const raw = JSON.parse(readFileSync(`${dir}/sources.json`, "utf8")) as Record<string, string[]>;
const P: Record<string, string> = { fact: "F", finding: "D", competitor: "C", market: "M" };
const sources: BriefSource[] = Object.entries(raw).flatMap(([k, l]) =>
  l.map((t, i) => ({ id: `${P[k]}${i + 1}`, kind: k as SourceKind, ref: k === "fact" ? t.split(/ \(| = /)[0]! : `${k}:${i + 1}`, text: t })),
);
const rules = pickRules({ uses: ["idea", "hook", "script"], facts: { trades: [trade ?? "ecommerce_store"], sells: [sells ?? "physical_products"], platforms: [], goals: ["reach", "sell"] } });
writeFileSync(`${dir}/${out}.txt`, `===== SYSTEM =====\n${briefSystem("en", "en")}\n\n===== USER =====\n${renderBriefPrompt({ sources, boundaries: [], campaign: campaign ?? "The motion sensor light bar for dark closets and hallways", today: "2027-01-01", coming: [], rules, picked: process.env.PICKED ?? null, product: null, can_do: acts?.split("|") ?? ["visit the website", "order on the website", "send a message", "comment"] } as never)}\n`);
writeFileSync(`${dir}/sources-full.json`, JSON.stringify(sources));
process.exit(0);
