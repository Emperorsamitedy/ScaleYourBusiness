// Pictures and measurements for the first-visit round. Runs on GitHub's computer only.
import fs from "node:fs";
import zlib from "node:zlib";
import p from "puppeteer-core";
fs.mkdirSync(".look/out", { recursive: true });
const rep: string[] = []; const say = (s: string) => { rep.push(s); console.log(s); };
const B = "http://app.localhost:3361"; const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const words = (l: string) => JSON.parse(fs.readFileSync(`messages/${l}.json`, "utf8"));
const b = await p.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--hide-scrollbars"], protocolTimeout: 90000 });
const errsOf = (t: any) => { const e: string[] = []; t.on("pageerror", (x: any) => e.push(String(x).slice(0, 220))); t.on("console", (m: any) => m.type() === "error" && e.push(m.text().slice(0, 220))); return e; };
const shot = (t: any, name: string, full = true) => t.screenshot({ path: `.look/out/${name}.webp`, type: "webp", quality: 62, fullPage: full });
const step = async (name: string, f: () => Promise<void>) => { try { await f(); } catch (e: any) { say(`${name} FAILED ${String(e.message).slice(0, 200)}`); } };

// 1. signed in
const c = await b.createBrowserContext();
const link = (fs.readFileSync("link.txt", "utf8").match(/https?:\/\/\S+/) || [])[0];
{ const t = await c.newPage(); await t.goto(link!, { waitUntil: "networkidle2", timeout: 60000 }).catch((e) => say("link " + e.message));
  for (let k = 0; k < 3 && /login|verify|auth/.test(t.url()); k++) { await t.evaluate(() => { const e = [...document.querySelectorAll<HTMLElement>("main button,form button,main a,label")]; (e.find((x) => /Fernhill/.test(x.textContent ?? "")) ?? e.find((x) => x.tagName === "BUTTON"))?.click(); }); await wait(4000); }
  say("signed in at " + new URL(t.url()).pathname); await t.close(); }
const jar = (await c.cookies()).map((k: any) => `${k.name}=${k.value}`).join("; ");


// A. the browser's code on a first load
const js = async (path: string, signed: boolean) => { const x = signed ? c : await b.createBrowserContext(); if (!signed) await x.setCookie({ name: "syb_lang", value: "en", domain: "app.localhost", path: "/" } as any); const t = await x.newPage(); await t.setCacheEnabled(false); await t.setViewport({ width: 1211, height: 860 });
  const cdp = await t.createCDPSession(); await cdp.send("Network.enable"); const kind = new Map<string, string>(); let wire = 0, raw = 0, n = 0; cdp.on("Network.responseReceived", (e: any) => kind.set(e.requestId, e.type)); cdp.on("Network.dataReceived", (e: any) => { if (kind.get(e.requestId) === "Script") raw += e.dataLength; }); cdp.on("Network.loadingFinished", (e: any) => { if (kind.get(e.requestId) === "Script") { wire += e.encodedDataLength; n++; } });
  await t.goto(B + path, { waitUntil: "networkidle0", timeout: 60000 }); await wait(1500); say(`js ${path}: ${n} files, raw ${raw}, on the wire ${wire}`); await t.close(); if (!signed) await x.close(); };
for (const p of ["/", "/login", "/intake", "/pricing", "/idea"]) await step("js " + p, () => js(p, false));
for (const p of ["/start", "/grow", "/home", "/customers", "/support", "/connections"]) await step("js " + p, () => js(p, true));

// B. typing while the late words are on their way
const en = words("en");
const openTab = (t: any, w: string) => t.evaluate((w: string) => { const e = [...document.querySelectorAll<HTMLElement>('[role=tab],.app-main button')].find((x) => x.textContent?.trim() === w || x.textContent?.trim().startsWith(w)); e?.click(); return !!e; }, w);
const DRAFT = "One line, half written";
const PLACES = [
  { name: "customers", path: "/customers", field: "#cu-csv", api: "/api/customers", open: async (t: any) => { await t.click("#cu-tab-import"); return true; } },
  { name: "support", path: "/support", field: "#sp-a", api: "/api/support", open: async (t: any) => { const tabs = Object.values(en.support.tabs ?? {}) as string[]; if (!(await t.$("button[aria-expanded]"))) say("no write button"); for (const w of ["", ...tabs]) { if (w) await openTab(t, w); await wait(400); const hit = await openTab(t, en.support.answers.write); await wait(400); const seen = await t.evaluate(() => { const e = document.querySelector("#sp-a") as HTMLElement | null; return !!e && e.offsetParent !== null; }); if (seen) return true; void hit; } return false; } },
];
for (const how of ["held", "failing first"]) for (const pl of PLACES) await step(`typed ${pl.name} ${how}`, async () => {
  const t = await c.newPage(); const errs = errsOf(t); await t.setViewport({ width: 1440, height: 900 }); await t.setRequestInterception(true);
  const queue: any[] = []; let open = false, asked = 0, reads = 0;
  t.on("request", (r: any) => { const u = r.url(); if (u.includes("/api/words?of=later")) { asked++; if (!open) { queue.push(r); return; } } if (new URL(u).pathname === pl.api && r.method() === "GET") reads++; r.continue().catch(() => {}); });
  await t.goto(B + pl.path, { waitUntil: "domcontentloaded" }); await wait(5000); const there = await pl.open(t); await wait(600);
  await t.click(pl.field); await t.keyboard.type(DRAFT); const before = reads; const waiting = queue.length; open = true;
  for (const r of queue) { if (how === "held") r.continue(); else r.abort(); } await wait(6000);
  const now = await t.evaluate((f: string) => (document.querySelector(f) as HTMLTextAreaElement | null)?.value ?? "(field gone)", pl.field);
  await t.click(".sx-fab").catch(() => {}); await wait(1200); const lex = await t.evaluate(() => !!document.querySelector("#lex-ask"));
  const after = await t.evaluate((f: string) => (document.querySelector(f) as HTMLTextAreaElement | null)?.value ?? "(field gone)", pl.field);
  say(`typed ${pl.name}, late words ${how}: opened ${there}, held ${waiting}, asked ${asked}; field "${now}" ${now === DRAFT ? "KEPT" : "LOST"}, after opening Lex ${after === DRAFT ? "KEPT" : "LOST"}; page read again ${reads - before} times; Lex works ${lex}; errors ${errs.filter((e) => !/Failed to load/.test(e)).slice(0, 2).join(" / ") || "none"}`);
  await shot(t, `typed-${pl.name}-${how.replace(/ /g, "-")}`, false); await t.close(); });

// C. the language changed while they are on their way, and after a try that failed
for (const how of ["in flight", "failed after"]) await step(`switch ${how}`, async () => {
  await c.setCookie({ name: "syb_lang", value: "en", domain: "app.localhost", path: "/" } as any); const t = await c.newPage(); await t.setViewport({ width: 1440, height: 900 }); await t.setRequestInterception(true);
  const queue: any[] = []; let mode = how === "in flight" ? "hold" : "pass", fails = 0;
  t.on("request", (r: any) => { if (r.url().includes("/api/words?of=later")) { if (mode === "hold") { queue.push(r); return; } if (mode === "fail") { fails++; r.abort(); return; } } r.continue().catch(() => {}); });
  // The held answer is given in the language asked for before the switch.
  const old = await (await fetch(B + "/api/words?of=later", { headers: { cookie: jar + "; syb_lang=en" } })).text();
  await t.goto(B + "/home", { waitUntil: "domcontentloaded" }); await wait(5000); if (how !== "in flight") mode = "fail";
  await t.evaluate(() => document.querySelector<HTMLElement>('.lang-toggle button[lang="hu-HU"]')?.click()); await wait(4000);
  mode = "pass"; for (const r of queue) r.respond({ status: 200, contentType: "application/json", body: old }).catch(() => {}); await wait(how === "in flight" ? 3000 : 12000);
  await t.click(".sx-fab"); await wait(2000); const said = await t.evaluate(() => (document.querySelector(".lx-pop") as HTMLElement)?.innerText.replace(/\s+/g, " ").slice(0, 110)); say(`switch ${how}: page ${await t.evaluate(() => document.documentElement.lang)}, held ${queue.length}, failed ${fails}, Lex says "${said}"`); await shot(t, `switch-${how.replace(/ /g, "-")}`, false); await t.close(); });
await c.setCookie({ name: "syb_lang", value: "en", domain: "app.localhost", path: "/" } as any);

// D. a word the page does not carry (only where the list was spoiled on purpose)
await step("missing", async () => { const t = await c.newPage(); const errs = errsOf(t); await t.setViewport({ width: 1440, height: 900 }); await t.setRequestInterception(true); const queue: any[] = []; let n = 0;
  t.on("request", (r: any) => { if (r.url().includes("/api/words?of=all")) { n++; if (n === 1) { queue.push(r); return; } } r.continue().catch(() => {}); });
  await t.goto(B + "/customers", { waitUntil: "domcontentloaded" }); await wait(5000); await t.click("#cu-tab-import"); await wait(500); await t.click("#cu-csv"); await t.keyboard.type("First"); const btn = () => t.evaluate(() => [...document.querySelectorAll(".cu-form button[type=submit]")].map((e) => e.textContent).join("|")); const was = await btn();
  for (const r of queue) r.abort(); await wait(800); await t.keyboard.type(" second"); await wait(3000);
  say(`missing: asked for all ${n}; button "${was}" then "${await btn()}"; field "${await t.evaluate(() => (document.querySelector("#cu-csv") as HTMLTextAreaElement).value)}"; told ${errs.filter((e) => /resolve|MISSING/.test(e)).slice(0, 2).join(" / ") || "nothing"}`); await shot(t, "missing", false); await t.close(); });
fs.writeFileSync(".look/out/report.txt", rep.join("\n")); await b.close();
