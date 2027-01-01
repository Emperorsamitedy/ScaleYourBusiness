import fs from "node:fs"; import p from "puppeteer-core"; fs.mkdirSync(".look/out", { recursive: true });
const b = await p.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const t = await b.newPage(); await b.setCookie({ name: "syb_lang", value: "en", domain: "app.localhost", path: "/" } as any); await t.goto("http://app.localhost:3361/login", { waitUntil: "networkidle2" });
const vals = (o: any): string[] => typeof o === "string" ? [o] : o && typeof o === "object" ? Object.values(o).flatMap(vals) : [];
const all = ["de-DE","hu-HU","ru-RU","fr-FR","es-ES"].flatMap((l) => vals(JSON.parse(fs.readFileSync(`specs/question-bank-v1.${l}.json`, "utf8")).vocabularies)).join("") + "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const cs = [...new Set(all)].sort();
const out = await t.evaluate(async (cs: string[]) => { const fam = getComputedStyle(document.querySelector("h1")!).fontFamily; await document.fonts.ready; const g = document.createElement("canvas").getContext("2d")!; g.font = `500 160px ${fam}`; return [g.font, ...cs.map((c) => `${c}${(g.measureText(c).width / 160).toFixed(3)}`)]; }, cs);
fs.writeFileSync(".look/out/report.txt", out.join(" ")); console.log(out.join(" ")); await b.close();
