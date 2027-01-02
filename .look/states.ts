// Pictures of the editor's AI mark and its export queue. `states.ts` shapes the demo shop; `states.ts drive` photographs.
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
  const item = await filming(); say("filming list", item);
  await step("clip onto the list", async () => { await lang("en"); const t = await page(1280); await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3000); const i = (await t.$(`#ct-clips-${item}`))!; await i.uploadFile(path.resolve(".look/clips/one.mp4")); await t.waitForSelector(".ct-clips li", { timeout: 90000 }); await rest(1500); await t.close(); });
  let href = "";
  const early = `(()=>{const t=setInterval(()=>{const m=media.find(x=>x.name==="two"&&x.local);if(m){clearInterval(t);window.EARLY=m.id;run("media.set",{src:m.id,set:{ai:true}})}},5)})()`;
  await step("editor: clips in", async () => { await lang("en"); const t = await page(1280); await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3000); await press(t, ["Edit in the clip editor"]); await t.waitForFunction("window.READY", { polling: 200, timeout: 90000 }); href = t.url();
    await t.evaluate(early);
    const input = (await t.$("#file"))!; await input.uploadFile(...["two.mp4", "photo.jpg", "song.mp3"].map((f) => path.resolve(".look/clips", f)));
    await t.waitForFunction("media.length>=3 && media.every(m=>m.status==='ready'&&!m.up&&m.url)", { polling: 200, timeout: 180000 }); await rest(1500); await press(t, ["Put them all in, in order"]); await rest(1500); await t.waitForFunction("Store.state==='saved'", { polling: 200, timeout: 20000 }); const r = await t.evaluate("JSON.stringify([window.EARLY,media.map(m=>[m.name,m.ai,m.aiMarked,m.kind])])"); await t.reload({ waitUntil: "load" }); await t.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); say("  marked while being sent, after a reload", String(await t.evaluate("JSON.stringify(media.map(m=>[m.name,m.ai]))"))); await t.evaluate(`media.forEach(m=>m.ai&&run("media.set",{src:m.id,set:{ai:false}}))`); await rest(3000); await t.close(); return `${href} ${r}`; });
  for (const l of ["en", "hu"]) { await lang(l); const W = (s: string) => (l === "hu" ? EW[s]! : s);
    for (const w of [1280, 375]) await step(`editor-${l}-${w}`, async () => {
      const t = await page(w); await t.goto(href, { waitUntil: "load", timeout: 90000 }); await t.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); await rest(3000);
      const n = (k: string) => `${k}-${l}-${w}`;
      const one = (id: string) => `(()=>{const e=document.querySelector('[data-act="clip-menu"][data-id="'+${id}+'"]'); e.scrollIntoView({block:"center"}); e.click(); return !!document.querySelector(".menu")})()`;
      const film = `media.find(x=>x.kind==="video"&&!x.of).id`, part = `media.find(x=>x.of).id`;
      const noteGone = () => t.waitForFunction(`document.querySelector("#note").hidden`, { polling: 200, timeout: 20000 });
      const made = async (k: string) => {
        await t.evaluate(`work("export")`); await rest(2000); await t.evaluate(`run("export.remove",{}); S.in=0; S.out=2; S.sel=[]; Object.assign(EX.o,{...EXP_BASE,what:"part",size:"custom",w:360,h:640,fps:"15"}); EX.view=null; changed()`); await rest(1500); await t.evaluate(`run("export.add",{}); run("export.start",{})`);
        await t.waitForFunction("EX.jobs.length && EX.jobs.every(j=>j.state!=='working'&&j.state!=='waiting')", { polling: 300, timeout: 230000 }); await rest(700);
        await t.evaluate(`document.querySelector(".exp-que").scrollIntoView({block:"end"})`); await rest(500); await shot(t, n(k + "-message"));
        await noteGone(); await rest(300); await shot(t, n(k));
        return t.evaluate(`JSON.stringify([EX.jobs.map(j=>[j.state,j.err,j.name]), document.querySelector(".exp-que").innerText, document.documentElement.scrollWidth+"/"+innerWidth, [...document.querySelectorAll(".exp-do > *, .exp-id b")].map(e=>[e.textContent.trim(),Math.round(e.getBoundingClientRect().width),Math.round(e.getBoundingClientRect().height)])])`);
      };
      say("  asks", String(await made("3-asks")));
      await t.evaluate(`work("edit"); show("clips"); partOf(${film}, 1, 2, ${JSON.stringify(l === "hu" ? "A legjobb rész" : "The best bit")}); changed()`); await rest(1500);
      say("  menu", String(await t.evaluate(one(part)))); await rest(600); await shot(t, n("1-menu"));
      await press(t, [W("Mark as made by AI")]); await rest(1500); await shot(t, n("1-marked"));
      await t.evaluate(one(film)); await rest(600); await shot(t, n("1-menu-again")); await t.evaluate("closeMenu()");
      await t.evaluate("lib.grid=true; changed()"); await rest(1200); await shot(t, n("2-grid")); await t.evaluate("lib.grid=false; changed()");
      const small = await t.evaluate(`[...document.querySelectorAll(".clip small")].map(e=>e.textContent+" "+e.scrollWidth+"/"+e.clientWidth).join(" | ")`);
      await rest(3000); await t.reload({ waitUntil: "load" }); await t.waitForFunction("window.READY", { polling: 200, timeout: 60000 }); await rest(1500); const kept = await t.evaluate("JSON.stringify(media.map(m=>[m.name,m.kind,!!m.of,m.ai]))");
      say("  marked", String(await made("4-marked")));
      await t.evaluate(`work("edit"); run("media.set",{src:${part},set:{ai:false}}); run("media.remove",{src:${part}})`); await rest(4000); await t.close(); return `${small} kept: ${kept}`; });
  }
  await b.close(); process.exit(0);
}
(process.argv[2] === "drive" ? drive() : seed()).catch((e) => { console.error(e); process.exit(1); });
