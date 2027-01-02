// Pictures of the plan waiting, the cutting form's AI tick and the editor's AI mark. `states.ts` shapes the demo shop; `states.ts drive` photographs.
import fs from "node:fs";
import path from "node:path";

const OUT = ".look/out";
async function shop() {
  const { eq } = await import("drizzle-orm");
  const { db } = await import("../db");
  const { businessProfiles, fieldRecords } = await import("../db/schema");
  const [field] = await db.select().from(fieldRecords).where(eq(fieldRecords.value, "Fernhill Ceramics" as never)).limit(1);
  const profile_id = field!.profile_id;
  const account_id = (await db.select().from(businessProfiles).where(eq(businessProfiles.id, profile_id)))[0]!.account_id;
  return { db, profile_id, account_id };
}
async function seed() {
  const { and, eq, sql } = await import("drizzle-orm");
  const { db, profile_id, account_id } = await shop();
  const { channels, connections, modeDecisions, proposals, socialAccounts } = await import("../db/schema");
  const { encryptSecret } = await import("../lib/connectors/secrets");
  const { EXECUTION_SCOPE_REGISTRY } = await import("../lib/execution/scopes");
  const { createField } = await import("../lib/core/field");
  const { fieldId } = await import("../lib/core/ids");
  const { writeField, readCurrentField } = await import("../lib/profile/field-store");
  const { proposeContentPlan } = await import("../lib/content/plan");
  const { listPlaces } = await import("../lib/content/places");
  const now = new Date().toISOString();
  const own = async (key: string, value: unknown) => writeField(profile_id, createField<unknown>({ id: fieldId(key), value, status: "answered", confidence: 0.75, source: { kind: "owner_input" }, observed_at: now, recorded_at: now, note: null } as never));
  await db.insert(modeDecisions).values({ profile_id, mode: "instant", watch_weeks: null, inputs: { reasons: ["pictures"] }, reasoning: "pictures", confidence: "0.900", review_at: new Date(Date.now() + 42 * 86_400_000).toISOString() });
  await db.execute(sql`truncate content_items cascade`);
  await db.update(proposals).set({ expires_at: new Date(Date.now() - 1000).toISOString() }).where(and(eq(proposals.profile_id, profile_id), eq(proposals.status, "pending")));
  let kept = 0;
  for (const c of await db.select({ id: channels.id }).from(channels).where(eq(channels.profile_id, profile_id))) {
    const type = (await readCurrentField<unknown>(profile_id, `channels.${c.id}.type`))?.value;
    if (type === "website" && kept++ === 0) { console.log("keeps", type); continue; }
    console.log("drops", JSON.stringify(type));
    await db.delete(channels).where(eq(channels.id, c.id));
  }
  await own("marketing.platforms", ["instagram", "tiktok"]);
  await db.delete(connections).where(and(eq(connections.account_id, account_id), eq(connections.purpose, "execute")));
  const reg = EXECUTION_SCOPE_REGISTRY["instagram_service"];
  const given = ["posting", "analytics"];
  const secret = { v: 1, service: "zernio", platform: "instagram", profile_id: "p1", account_id: "a-instagram", platform_user_id: "u-instagram", username: "fernhillceramics", display_name: "Fernhill Ceramics", profile_url: null, areas: given };
  const [c] = await db.insert(connections).values({ account_id, provider: "instagram_service", purpose: "execute", status: "connected", encrypted_secret: encryptSecret(JSON.stringify(secret)), granted_scopes: [...reg.write_scopes, ...(reg.readback_scopes ?? [])], last_sync_at: now }).returning();
  await db.insert(socialAccounts).values({ connection_id: c!.id, account_id, profile_id, platform: "instagram", service_account_id: "a-instagram", account_key: "u-instagram", service_profile_id: "p1", handle: "fernhillceramics", areas: Object.fromEntries(["posting", "analytics", "comments", "messaging"].map((a) => [a, given.includes(a) ? "granted" : "not_requested"])), areas_read_at: now, history_state: "done" } as never);
  console.log("places", JSON.stringify((await listPlaces(profile_id)).map((p) => [p.label, p.type, p.connected, p.account])));
  const plan = await proposeContentPlan(profile_id, { limitLlm: async () => ({ text: JSON.stringify({ limits: [] }), calls: [] }) as never });
  fs.writeFileSync(".look/plan.txt", plan.id);
  console.log("plan", plan.id, JSON.stringify(plan.action).slice(0, 6000));
  console.log("case", JSON.stringify(plan.scenario).slice(0, 4000));
  process.exit(0);
}
/** The plan is out of the way and a filming list is open instead. */
async function filming() {
  const { eq } = await import("drizzle-orm");
  const { db, profile_id } = await shop();
  const { contentItems, proposals } = await import("../db/schema");
  const plan = fs.readFileSync(".look/plan.txt", "utf8").trim();
  await db.update(proposals).set({ expires_at: new Date(Date.now() - 1000).toISOString() }).where(eq(proposals.id, plan));
  const [row] = await db.insert(contentItems).values({ profile_id, proposal_id: plan, kind: "shot_list", channel_label: "instagram", scheduled_for: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), title: "Film for instagram: The kiln opens on Friday", body: "1. The kiln door, closed.\n2. The first mug out.\n3. Forty mugs on the table.", disclosure: "Shot list prepared with AI assistance.", provenance: {} }).returning();
  return row!.id;
}

async function drive() {
  const p = (await import("puppeteer-core" as string)).default;
  fs.mkdirSync(OUT, { recursive: true });
  const rep: string[] = [];
  const say = (...a: unknown[]) => { const s = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ").slice(0, 1500); rep.push(s); console.log(s); fs.writeFileSync(`${OUT}/report.txt`, rep.join("\n")); };
  const site = "http://app.localhost:3361";
  const link = (fs.readFileSync("link.txt", "utf8").match(/https?:\/\/\S+/) || [])[0]!;
  const b = await p.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader"], protocolTimeout: 240000 });
  const c = await b.createBrowserContext();
  const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const page = async (w: number, h = w < 700 ? 812 : 900) => {
    const t = await c.newPage();
    await t.setViewport({ width: w, height: h, isMobile: w < 700, hasTouch: w < 700 });
    await t.evaluateOnNewDocument(() => { try { sessionStorage.setItem("clip-lacks", "1"); } catch {} addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = "nextjs-portal{display:none}"; document.head.append(s); }); });
    t.on("dialog", (d: { type(): string; accept(): Promise<void> }) => { say("  dialog", d.type()); void d.accept().catch(() => {}); });
    t.on("response", async (x: { status(): number; url(): string; text(): Promise<string>; request(): { method(): string } }) => { if (x.status() >= 400) say("  ", x.status(), x.request().method(), x.url().slice(-60), (await x.text().catch(() => "")).slice(0, 200)); });
    t.on("pageerror", (e: Error) => say("  PAGE ERROR", String(e.stack ?? e).slice(0, 300)));
    return t;
  };
  type T = Awaited<ReturnType<typeof page>>;
  const shot = (t: T, name: string) => t.screenshot({ path: `${OUT}/${name}.webp`, type: "webp", quality: 74 });
  // The whole page: as tall as what scrolls in it.
  const tall = async (t: T, name: string, w: number) => {
    const h: number = await t.evaluate(() => Math.max(document.documentElement.scrollHeight, innerHeight + Math.max(0, ...[...document.querySelectorAll("*")].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 400).map((e) => e.scrollHeight - e.clientHeight))));
    await t.setViewport({ width: w, height: Math.min(5000, h), isMobile: w < 700, hasTouch: w < 700 }); await rest(900); await shot(t, name);
    await t.setViewport({ width: w, height: w < 700 ? 812 : 900, isMobile: w < 700, hasTouch: w < 700 }); await rest(500);
  };
  const press = async (t: T, labels: string[]) => { const ok = await t.evaluate((ls: string[]) => { const e = [...document.querySelectorAll<HTMLElement>("button,a,summary")].find((x) => x.checkVisibility() && ls.some((s) => x.textContent!.trim() === s || x.getAttribute("aria-label") === s)); e?.click(); return Boolean(e); }, labels); if (!ok) say("  NO BUTTON", labels); return ok; };
  const step = async (name: string, f: () => Promise<unknown>) => { try { const r = await f(); say(name, "ok", r === undefined ? "" : (r as string)); } catch (e) { say(name, "FAILED", String((e as Error).stack ?? e).slice(0, 500)); } };
  const facts = (t: T) => t.evaluate(() => `${document.documentElement.scrollWidth}/${innerWidth} ${[...new Set([...document.querySelectorAll<HTMLElement>("main button,main a,main span,main h1,main h2,main dt,main dd,main p,main li,#page *,#left *,.menu *")].filter((e) => e.checkVisibility() && e.textContent!.trim() && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).display !== "inline" && getComputedStyle(e).overflowX !== "visible").map((e) => e.textContent!.trim().slice(0, 40)))].slice(0, 8).join(" | ")}`);
  const words = (t: T) => t.evaluate(() => (document.querySelector("main") as HTMLElement | null)?.innerText.replace(/\s*\n\s*/g, " / ") ?? "");
  const lang = (l: string) => c.setCookie({ name: "syb_lang", value: l === "hu" ? "hu-HU" : "en", domain: "app.localhost", path: "/" });
  const J = (l: string) => JSON.parse(fs.readFileSync(`messages/${l === "hu" ? "hu-HU" : "en"}.json`, "utf8"));
  const EW: Record<string, string> = JSON.parse(fs.readFileSync("public/clip-editor/words/hu-HU.more.json", "utf8"));
  const textOf = (name: string, s: string) => fs.writeFileSync(`${OUT}/${name}.txt`, s);

  await step("sign in", async () => { const t = await page(1280); await t.goto(link, { waitUntil: "networkidle2", timeout: 90000 }).catch((e: Error) => say("link", e.message));
    for (let k = 0; k < 6 && /login|verify|auth/.test(t.url()); k++) { await rest(2500); await t.evaluate(() => { const e = [...document.querySelectorAll<HTMLElement>("main button,form button,main a,label")]; (e.find((x) => /Fernhill/.test(x.textContent!)) ?? e.find((x) => x.tagName === "BUTTON"))?.click(); }).catch(() => {}); await rest(5000); } const u = t.url(); await t.close(); return u; });
  const plan = fs.readFileSync(".look/plan.txt", "utf8").trim();
  for (const l of ["en", "hu"]) {
    await lang(l); const m = J(l);
    for (const w of [1280, 375]) {
      const go = async (t: T, to: string) => { await t.goto(site + to, { waitUntil: "networkidle2", timeout: 150000 }).catch((e: Error) => say("  goto", e.message.slice(0, 80))); await rest(3500); };
      const unfold = (t: T) => t.evaluate((re: string) => { const e = [...document.querySelectorAll<HTMLElement>("main button,main summary")].filter((x) => x.checkVisibility() && new RegExp(re).test(x.textContent!)); e.forEach((x) => x.click()); return e.map((x) => x.textContent!.trim()).join(" | "); }, l === "hu" ? "^További \\d+ megjelenítése" : "^Show \\d+ more");
      for (const [n, to] of [["proposals", "/proposals"], ["plan", `/proposals/${plan}`], ["home", "/home"]] as const)
        await step(`${n}-${l}-${w}`, async () => { const t = await page(w); await go(t, to); await shot(t, `1-${n}-${l}-${w}`); await tall(t, `1-${n}-${l}-${w}-all`, w); const f = await facts(t); const o = await unfold(t); await rest(900); if (o) await tall(t, `1-${n}-${l}-${w}-unfolded`, w); textOf(`1-${n}-${l}-${w}`, await words(t)); await t.close(); return `${f} unfolds: ${o || "NOTHING"}`; });
      await step(`content-${l}-${w}`, async () => { const t = await page(w); await go(t, "/content"); await shot(t, `2-content-${l}-${w}`); const f = await facts(t); await press(t, [m.content.propose.calendar]); await rest(6000); await t.evaluate(() => scrollTo(0, 0)); await shot(t, `2-content-${l}-${w}-pressed`); await tall(t, `2-content-${l}-${w}-all`, w); textOf(`2-content-${l}-${w}`, await words(t)); const href = await t.evaluate(() => [...document.querySelectorAll("main a")].filter((a) => /\/proposals\//.test((a as HTMLAnchorElement).href)).map((a) => a.textContent + " -> " + a.getAttribute("href")).join(" | ")); await t.close(); return `${f} links: ${href}`; });
    }
  }
  const item = await filming(); say("filming list", item);
  await step("clip onto the list", async () => { await lang("en"); const t = await page(1280); await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3000); const i = (await t.$(`#ct-clips-${item}`))!; await i.uploadFile(path.resolve(".look/clips/one.mp4")); await t.waitForSelector(".ct-clips li", { timeout: 90000 }); await rest(1500); await t.close(); });
  for (const l of ["en", "hu"]) { await lang(l); for (const w of [1280, 375]) await step(`cut-${l}-${w}`, async () => { const t = await page(w); await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3500); const box = (await t.$(".ct-check"))!; await box.evaluate((e: Element) => e.scrollIntoView({ block: "center" })); await rest(700); await shot(t, `3-cut-${l}-${w}`); await box.click(); await rest(500); await shot(t, `3-cut-${l}-${w}-ticked`); await tall(t, `3-cut-${l}-${w}-all`, w); textOf(`3-cut-${l}-${w}`, await words(t)); const f = await facts(t); await t.close(); return f; }); }

  let href = "";
  await step("editor: clips in", async () => { await lang("en"); const t = await page(1280); await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3000); await press(t, ["Edit in the clip editor"]); await t.waitForFunction("window.READY", { polling: 200, timeout: 90000 }); href = t.url();
    const input = (await t.$("#file"))!; await input.uploadFile(...["two.mp4", "photo.jpg", "song.mp3"].map((f) => path.resolve(".look/clips", f)));
    await t.waitForFunction("media.length>=3 && media.every(m=>m.status==='ready'&&!m.up&&m.url)", { polling: 200, timeout: 180000 }); await rest(1500); await press(t, ["Put them all in, in order"]); await rest(1500); await t.waitForFunction("Store.state==='saved'", { polling: 200, timeout: 20000 }); const r = await t.evaluate("JSON.stringify(media.map(m=>[m.name,m.ai,m.aiMarked,m.kind]))"); await t.close(); return `${href} ${r}`; });
  for (const l of ["en", "hu"]) { await lang(l); const W = (s: string) => (l === "hu" ? EW[s]! : s);
    for (const w of [1280, 375]) await step(`editor-${l}-${w}`, async () => {
      const t = await page(w); await t.goto(href, { waitUntil: "load", timeout: 90000 }); await t.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); await rest(3000);
      await t.evaluate(`show("clips")`); await rest(1500); await shot(t, `4-library-${l}-${w}-before`);
      const open = `(()=>{const m=media.find(x=>x.kind==="video"); const e=document.querySelector('[data-act="clip-menu"][data-id="'+m.id+'"]'); e.scrollIntoView({block:"center"}); e.click(); return !!document.querySelector(".menu")})()`;
      say("  menu", String(await t.evaluate(open))); await rest(600); await shot(t, `4-menu-${l}-${w}`);
      await press(t, [W("AI made it")]); await rest(1800); await shot(t, `4-marked-${l}-${w}`);
      await t.evaluate(open); await rest(600); await shot(t, `4-menu-again-${l}-${w}`); const menu = await t.evaluate(`[...document.querySelectorAll(".menu button")].map(x=>x.textContent).join(" | ")`);
      await t.reload({ waitUntil: "load" }); await t.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); await rest(1500); const kept = await t.evaluate("JSON.stringify(media.map(m=>[m.kind,m.ai]))");
      await t.evaluate(`work("export")`); await rest(2000); await t.evaluate(`S.in=0; S.out=2; S.sel=[]; Object.assign(EX.o,{...EXP_BASE,what:"part",size:"custom",w:360,h:640,fps:"15"}); EX.view=null; changed()`); await rest(1500); await t.evaluate(`run("export.add",{}); run("export.start",{})`);
      await t.waitForFunction("EX.jobs.length && EX.jobs.every(j=>j.state!=='working'&&j.state!=='waiting')", { polling: 300, timeout: 230000 }); await rest(1000); await shot(t, `4-export-${l}-${w}`);
      await t.evaluate(`document.querySelector(".exp-que").scrollIntoView({block:"end"})`); await rest(600); await shot(t, `4-export-queue-${l}-${w}`);
      const q = await t.$(".exp-que"); if (q) await q.screenshot({ path: `${OUT}/4-queue-${l}-${w}.webp`, type: "webp", quality: 80 });
      const r = await t.evaluate(`JSON.stringify([EX.jobs.map(j=>[j.state,j.err,j.warn]), document.querySelector(".exp-que").innerText, document.documentElement.scrollWidth+"/"+innerWidth])`); const f = await facts(t);
      await t.evaluate(`work("edit"); run("media.set",{src:media.find(x=>x.kind==="video").id,set:{ai:false}})`); await rest(3000); await t.close(); return `menu: ${menu} kept: ${kept} ${r} CUT ${f}`; });
  }
  await b.close(); process.exit(0);
}
(process.argv[2] === "drive" ? drive() : seed()).catch((e) => { console.error(e); process.exit(1); });
