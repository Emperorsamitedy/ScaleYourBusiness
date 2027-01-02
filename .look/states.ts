// Pictures of the clip editor: `states.ts` puts a filming list in the demo shop; `states.ts drive` signs in, edits and photographs.
import fs from "node:fs";
import path from "node:path";

const OUT = ".look/out";
async function seed() {
  const { and, eq } = await import("drizzle-orm");
  const { db } = await import("../db");
  const { businessProfiles, connections, contentItems, fieldRecords, modeDecisions } = await import("../db/schema");
  const { createProposal } = await import("../lib/proposals/service");
  const [field] = await db.select().from(fieldRecords).where(eq(fieldRecords.value, "Fernhill Ceramics" as never)).limit(1).catch(() => []);
  const profiles = await db.select().from(businessProfiles);
  const measured = await db.select().from(connections).where(and(eq(connections.provider, "shopify"), eq(connections.purpose, "measure")));
  const account_id = (field ? profiles.find((p) => p.id === field.profile_id)?.account_id : undefined) ?? measured[0]!.account_id;
  const profile_id = profiles.find((p) => p.account_id === account_id)!.id;
  await db.insert(modeDecisions).values({ profile_id, mode: "instant", watch_weeks: null, inputs: { reasons: ["pictures"] }, reasoning: "pictures", confidence: "0.900", review_at: new Date(Date.now() + 42 * 86_400_000).toISOString() });
  const plan = await createProposal({ profile_id, module: "content", action: { kind: "content_publishing", summary: "A plan", detail: { items: [] } }, scenario: {} as never, reversibility: { level: "easy", if_you_change_your_mind: "drafts are drafts" }, expires_at: new Date(Date.now() + 86_400_000).toISOString() });
  const [row] = await db.insert(contentItems).values({ profile_id, proposal_id: plan.id, kind: "shot_list", channel_label: "instagram", scheduled_for: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), title: "Film for instagram: The kiln opens on Friday", body: "1. The kiln door, closed.\n2. The first mug out.\n3. Forty mugs on the table.", disclosure: "Shot list prepared with AI assistance.", provenance: {} }).returning();
  fs.writeFileSync(".look/item.txt", row!.id);
  console.log("item", row!.id);
  process.exit(0);
}

async function drive() {
  const p = (await import("puppeteer-core" as string)).default;
  fs.mkdirSync(OUT, { recursive: true });
  const rep: string[] = [];
  const say = (...a: unknown[]) => { const s = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ").slice(0, 900); rep.push(s); console.log(s); fs.writeFileSync(`${OUT}/report.txt`, rep.join("\n")); };
  const site = "http://app.localhost:3361";
  const link = (fs.readFileSync("link.txt", "utf8").match(/https?:\/\/\S+/) || [])[0]!;
  const b = await p.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--unsafely-treat-insecure-origin-as-secure=http://app.localhost:3361"], protocolTimeout: 240000 });
  const c = await b.createBrowserContext();
  const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const page = async (w: number, h: number) => {
    const t = await c.newPage();
    await t.setViewport({ width: w, height: h, isMobile: w < 700, hasTouch: w < 900 });
    await t.evaluateOnNewDocument(() => { try { sessionStorage.setItem("clip-lacks", "1"); } catch {} });
    t.on("dialog", (d: { type(): string; accept(): Promise<void> }) => { say("  dialog", d.type()); void d.accept().catch(() => {}); });
    t.on("response", async (x: { status(): number; url(): string; text(): Promise<string>; request(): { method(): string; postData(): string | undefined } }) => { if (x.status() >= 400) say("  ", x.status(), x.request().method(), x.url().slice(-60), String(x.request().postData()).slice(0, 120), (await x.text().catch(() => "")).slice(0, 160)); });
    t.on("pageerror", (e: Error) => say("  PAGE ERROR", String(e.stack ?? e).slice(0, 300)));
    t.on("console", (m: { type(): string; text(): string }) => ["error", "warn"].includes(m.type()) && !/preload|GL Driver|Failed to load/.test(m.text()) && say("  console", m.text().slice(0, 220)));
    return t;
  };
  const shot = (t: { screenshot(o: object): Promise<unknown> }, name: string, full = false) => t.screenshot({ path: `${OUT}/${name}.webp`, type: "webp", quality: 72, fullPage: full });
  const press = async (t: { evaluate(f: (s: string) => boolean, s: string): Promise<boolean> }, label: string) => {
    const ok = await t.evaluate((s) => { const e = [...document.querySelectorAll<HTMLElement>("button,a,summary")].find((x) => x.checkVisibility() && (x.textContent!.trim() === s || x.getAttribute("aria-label") === s)); e?.click(); return Boolean(e); }, label);
    if (!ok) say("  NO BUTTON", label);
    return ok;
  };
  const step = async (name: string, f: () => Promise<unknown>) => { try { const r = await f(); say(name, "ok", r === undefined ? "" : (r as string)); } catch (e) { say(name, "FAILED", String((e as Error).stack ?? e).slice(0, 500)); } };
  // Words that are cut off: a button, tab or label with more text in it than it shows.
  const CUT = `JSON.stringify([...new Set([...document.querySelectorAll("button,.nm,.sl>span,label>span,#rail span,summary,h2,h3,option:checked")].filter(e => e.checkVisibility() && e.textContent.trim() && (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).display !== "inline" || (() => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 2 && !e.closest(".cats,#tools,#bar,.tl"); })())).map(e => e.tagName + "." + String(e.className).slice(0,12) + ":" + e.textContent.trim().slice(0,34)))].slice(0, 16))`;
  const item = fs.readFileSync(".look/item.txt", "utf8").trim();

  { const t = await page(1440, 900); const r = await t.goto(`${site}/studio/editor/${item}`, { waitUntil: "domcontentloaded", timeout: 90000 }); say("signed out goes to", t.url(), r.status()); await t.close(); }
  { const t = await page(1440, 900); await t.goto(link, { waitUntil: "networkidle2", timeout: 90000 }).catch((e: Error) => say("link", e.message));
    for (let k = 0; k < 6 && /login|verify|auth/.test(t.url()); k++) { await rest(2500); await t.evaluate(() => { const e = [...document.querySelectorAll<HTMLElement>("main button,form button,main a,label")]; (e.find((x) => /Fernhill/.test(x.textContent!)) ?? e.find((x) => x.tagName === "BUTTON"))?.click(); }).catch(() => {}); await rest(5000); } say("signed in at", t.url()); await t.close(); }
  await step("another id", async () => { const t = await page(1440, 900); const r = await t.goto(`${site}/studio/editor/${item}`, { waitUntil: "load", timeout: 90000 }); await shot(t, "01-gone"); await t.close(); return String(r.status()); });
  const width = (t: { evaluate(f: () => string): Promise<string> }) => t.evaluate(() => `${document.documentElement.scrollWidth}/${innerWidth}`);
  await step("content", async () => { for (const w of [1440, 390]) { const t = await page(w, w < 700 ? 844 : 900); await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(4000); const e = await t.$(".ct-editor"); say("  content", w, await width(t), e ? "way in is there" : "NO WAY IN"); if (e) { await e.evaluate((x: Element) => x.scrollIntoView({ block: "center" })); await rest(800); } await shot(t, `02-content-${w}`); await t.close(); } });
  const t = await page(1440, 900); let href = "";
  await step("opens from the filming list", async () => { await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3000); await press(t, "Edit in the clip editor"); await t.waitForFunction("window.READY", { polling: 200, timeout: 90000 }); href = t.url(); await rest(1500); await shot(t, "03-empty"); return href; });
  await step("clips in", async () => {
    const input = (await t.$("#file"))!; await input.uploadFile(...["one.mp4", "two.mp4", "photo.jpg", "song.mp3"].map((f) => path.resolve(".look/clips", f)));
    await rest(900); await shot(t, "04-sending");
    await t.waitForFunction("media.length===4 && media.every(m=>m.status==='ready'&&!m.up&&m.url)", { polling: 200, timeout: 180000 }); await rest(2500); await shot(t, "05-clips");
    return t.evaluate("JSON.stringify(media.map(m=>[m.name,m.id,m.status,m.dur,m.w,m.h,!!m.strip,m.wave&&m.wave.length,m.why]))"); });
  await step("edit", async () => { await press(t, "Put them all in, in order"); await rest(1500);
    await t.evaluate(`run("item.add",{src:media.find(m=>m.kind==="audio").id,at:0}); run("text.add",{text:"The kiln is open",at:0.2,dur:2.2}); seek(1)`); await rest(3000); await shot(t, "06-words");
    await t.waitForFunction("Store.state==='saved'", { polling: 200, timeout: 20000 }); return t.evaluate("Store.state+' version '+Store.version+' length '+length()"); });
  await step("reload gives the same", async () => { const was = await t.evaluate("JSON.stringify(S.items.map(i=>[i.id,i.at,i.dur,i.src||i.text]))"); await t.reload({ waitUntil: "load" }); await t.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); const now = await t.evaluate("JSON.stringify(S.items.map(i=>[i.id,i.at,i.dur,i.src||i.text]))"); return String(was === now); });
  for (const gap of [500, 1500]) await step(`the page dies ${gap} ms after a change`, async () => { const s = await page(1440, 900); await s.goto(href, { waitUntil: "load", timeout: 90000 }); await s.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); await rest(1500); await s.evaluate(`run("text.add",{text:"Kept ${gap}",at:3})`); await rest(gap); const cdp = await s.createCDPSession(); cdp.send("Page.crash").catch(() => {}); await rest(1500); await s.close().catch(() => {});
    const n = await page(1440, 900); await n.goto(href, { waitUntil: "load", timeout: 90000 }); await n.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); await rest(3000); await shot(n, `30-died-${gap}`); const r = await n.evaluate("JSON.stringify([S.items.filter(i=>i.kind==='text').map(i=>i.text), Store.state, (Store.left||[]).length])"); await n.close(); return String(r); });
  await step("a sound that can't be read", async () => { const s = await page(1440, 900); await s.goto(href, { waitUntil: "load", timeout: 90000 }); await s.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); await rest(2500); await s.evaluate(`(() => { OfflineAudioContext.prototype.decodeAudioData = AudioContext.prototype.decodeAudioData = () => Promise.reject(new RangeError("no memory")); for (const m of media) { m.buf = null; } })()`); await s.evaluate("work('export')"); await rest(1500); await s.evaluate(`run("export.add",{}); run("export.start",{})`); await s.waitForFunction("EX.jobs.length && EX.jobs.every(j=>j.state!=='working'&&j.state!=='waiting')", { polling: 200, timeout: 230000 }); await rest(600); await shot(s, "31-no-sound"); const r = await s.evaluate("JSON.stringify(EX.jobs.map(j=>[j.state,j.err,j.warn,j.loud]))"); await s.close(); return String(r); });
  await step("every command of the menus is there", async () => { const s = await page(1440, 900); await s.goto(href, { waitUntil: "load", timeout: 90000 }); await s.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); const r = await s.evaluate("JSON.stringify([Object.keys(PANELS).length, S.items.length, document.querySelectorAll('button').length])"); for (const w of ["edit", "colour", "sound", "export"]) { await s.evaluate(`work("${w}")`); await rest(1800); await shot(s, `32-${w}`); } await s.close(); return String(r); });
  await b.close();
}
(process.argv[2] === "drive" ? drive() : seed()).catch((e) => { console.error(e); process.exit(1); });
