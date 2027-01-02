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
    t.on("pageerror", (e: Error) => say("  PAGE ERROR", String(e.stack ?? e).slice(0, 300)));
    t.on("console", (m: { type(): string; text(): string }) => ["error", "warn"].includes(m.type()) && say("  console", m.text().slice(0, 220)));
    return t;
  };
  const shot = (t: { screenshot(o: object): Promise<unknown> }, name: string, full = false) => t.screenshot({ path: `${OUT}/${name}.webp`, type: "webp", quality: 72, fullPage: full });
  const press = async (t: { evaluate(f: (s: string) => boolean, s: string): Promise<boolean> }, label: string) => {
    const ok = await t.evaluate((s) => { const e = [...document.querySelectorAll<HTMLElement>("button,a,summary")].find((x) => x.checkVisibility() && (x.textContent!.trim() === s || x.getAttribute("aria-label") === s)); e?.click(); return Boolean(e); }, label);
    if (!ok) say("  NO BUTTON", label);
    return ok;
  };
  const step = async (name: string, f: () => Promise<unknown>) => { try { const r = await f(); say(name, "ok", r === undefined ? "" : (r as string)); } catch (e) { say(name, "FAILED", String((e as Error).stack ?? e).slice(0, 500)); } };
  const item = fs.readFileSync(".look/item.txt", "utf8").trim();

  { const t = await page(1440, 900); await t.goto(link, { waitUntil: "networkidle2", timeout: 90000 }).catch((e: Error) => say("link", e.message));
    for (let k = 0; k < 6 && /login|verify|auth/.test(t.url()); k++) { await rest(2500); await t.evaluate(() => { const e = [...document.querySelectorAll<HTMLElement>("main button,form button,main a,label")]; (e.find((x) => /Fernhill/.test(x.textContent!)) ?? e.find((x) => x.tagName === "BUTTON"))?.click(); }).catch(() => {}); await rest(5000); } say("signed in at", t.url()); await t.close(); }
  const { createRequire } = await import("node:module"), { execFileSync, spawnSync } = await import("node:child_process");
  const FF = createRequire(process.cwd() + "/x.js")("ffmpeg-static") as string, FILM = process.env.FILM!;
  const t = await page(1440, 900);
  await step("opens", async () => { await t.goto(`${site}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3000); await press(t, "Edit in the clip editor"); await t.waitForFunction("window.READY", { timeout: 120000 }); await rest(1000); });
  const ev = (s: string) => t.evaluate(s) as Promise<unknown>;
  const notes: string[] = [];
  /** One command, as a press of its button would run it. What the editor says about it is kept. */
  const c1 = async (name: string, args: object = {}, then = "") => { const r = (await ev(`(()=>{const n0=document.querySelector("#note");n0.hidden=true;let r=null;try{r=run(${JSON.stringify(name)},${JSON.stringify(args)})}catch(e){return JSON.stringify({no:e.message})}${then};return JSON.stringify({id:r&&r.id||null,note:n0.hidden?null:n0.textContent})})()`)) as string; const q = JSON.parse(r) as { id: string | null; no?: string; note?: string }; if (q.no || q.note) { notes.push(`${name}: ${q.no ?? q.note}`); say("   ", name, q.no ? "FAILED " + q.no : "says: " + q.note); } return q.id!; };
  const M = (n: string) => `(media.find(m=>m.name===${JSON.stringify(n)})||{}).id`;
  const ids: Record<string, string> = {};
  const bring = async (names: string[]) => step("files in", async () => { await (await t.$("#file"))!.uploadFile(...names.map((f) => path.resolve(".look/clips", f))); const was = Date.now(); await t.waitForFunction(`media.length>=${names.length} && media.every(m=>m.status==='ready'&&!m.up&&m.url&&!m.busy)`, { timeout: 300000 }).catch(async () => say("  NOT ALL READY", await ev("JSON.stringify(media.filter(m=>!(m.status==='ready'&&!m.up&&m.url&&!m.busy)).map(m=>[m.name,m.status,m.up,!!m.url,m.busy,m.why]))"))); await ev("document.querySelector('#dlg')?.close()"); await rest(2500); for (const f of names) { const n = f.replace(/\.\w+$/, ""); ids[n] = (await ev(M(n))) as string; } say("  ", await ev("JSON.stringify(media.map(m=>[m.name,m.dur&&+m.dur.toFixed(2),m.w,m.h,m.bpm||0,(m.beats||[]).length,!!m.wave,m.music||0,m.best.map(b=>b.map(x=>+x.toFixed(1)))]))")); return `${Math.round((Date.now() - was) / 1000)} s`; });
  const put = async (name: string, file: string, buf: string) => { fs.writeFileSync(`${OUT}/${name}.${file}`, Buffer.from(buf, "base64")); };
  /** The preview's own picture at some seconds, side by side. */
  const look = async (name: string, at: number[], h = 420) => step("preview " + name, async () => { const b = (await ev(`(async()=>{toggle(false);S.busy=true;const A=${JSON.stringify(at)},h=${h},w=Math.round(h*S.w/S.h),c=document.createElement("canvas");c.width=w*A.length+4*(A.length-1);c.height=h+16;const g=c.getContext("2d");g.fillStyle="#222";g.fillRect(0,0,c.width,c.height);g.font="12px sans-serif";let late=0;for(const [i,x] of A.entries()){if(!(await Pic.settle(x,6000)))late++;g.drawImage(Pic.canvas,i*(w+4),16,w,h);g.fillStyle="#fff";g.fillText(x.toFixed(2),i*(w+4)+3,12)}S.busy=false;return late+"|"+c.toDataURL("image/webp",.82).split(",")[1]})()`)) as string; const i = b.indexOf("|"); await put(name, "webp", b.slice(i + 1)); return `${b.slice(0, i)} late`; });
  const items = async (why: string) => say(why, await ev(`JSON.stringify([...S.items].sort((a,b)=>a.at-b.at).map(i=>[nameOf(i).slice(0,22),i.tr,+i.at.toFixed(3),+i.dur.toFixed(3),i.in!=null?+i.in.toFixed(2):"",i.join?i.join.type+i.join.dur:"",i.cap?"cap":""]))`));
  const made: Record<string, string> = {};
  const exporting = async (name: string, preset: string, set: object = {}) => step("export " + name, async () => {
    await ev(`work("export")`); await rest(1500); await shot(t, `${FILM}-export-${name}`);
    await ev(`run("export.add",{preset:${JSON.stringify(preset)},set:${JSON.stringify(set)}}); run("export.start",{})`); const was = Date.now();
    for (;;) { await rest(3000); const s = (await ev("(()=>{const j=EX.jobs.at(-1);return j?j.state:'none'})()")) as string; if (!["working", "waiting"].includes(s)) break; if (Date.now() - was > 20 * 60000) break; }
    const info = await ev("JSON.stringify((j=>[j.state,j.err,j.warn,j.files&&j.files.map(f=>[f.name,f.size||f.blob.size])])(EX.jobs.at(-1)))");
    const n = (await ev("(async()=>{const f=EX.jobs.at(-1).files[0];window.EXB=new Uint8Array(await f.blob.arrayBuffer());return EXB.length})()")) as number, parts: Buffer[] = [];
    for (let i = 0; i < n; i += 3e6) parts.push(Buffer.from((await ev(`(()=>{let s="";const b=EXB.subarray(${i},${i + 3e6});for(let k=0;k<b.length;k+=8192)s+=String.fromCharCode(...b.subarray(k,k+8192));return btoa(s)})()`)) as string, "base64"));
    const f = (made[name] = `.look/${name}.mp4`); fs.writeFileSync(f, Buffer.concat(parts)); await ev(`work("edit")`); await rest(800);
    return `${Math.round((Date.now() - was) / 1000)} s ${info}`; });
  const ff = (...a: string[]) => { const r = spawnSync(FF, ["-hide_banner", ...a], { encoding: "utf8", maxBuffer: 1e8 }); return r.stderr ?? ""; };
  /** Frames of the finished file: every `each`th frame from second a, n of them. */
  const frames = (film: string, name: string, a: number, n: number, each = 1, h = 300, across = 12) => { const f0 = Math.round(a * 30); const e = ff("-v", "error", "-y", "-i", made[film]!, "-vf", `select='gte(n,${f0})*not(mod(n-${f0},${each}))',scale=-2:${h},tile=${Math.min(across, n)}x${Math.ceil(n / across)}:padding=4:color=white`, "-frames:v", "1", "-fps_mode", "vfr", "-c:v", "libwebp", "-quality", "80", `${OUT}/${FILM}-${name}.webp`); if (e.trim()) say("  frames", name, e.slice(0, 300)); };
  const at1 = (film: string, name: string, at: number[], h = 420) => { const e = ff("-v", "error", "-y", "-i", made[film]!, "-vf", `select='${at.map((x) => `eq(n,${Math.round(x * 30)})`).join("+")}',scale=-2:${h},tile=${at.length}x1:padding=4:color=white`, "-frames:v", "1", "-fps_mode", "vfr", "-c:v", "libwebp", "-quality", "82", `${OUT}/${FILM}-${name}.webp`); if (e.trim()) say("  frames", name, e.slice(0, 300)); };
  const hear = (film: string) => { const f = made[film]!; const l = ff("-i", f, "-af", "ebur128=peak=true", "-vn", "-f", "null", "-"); say("  loudness", (l.split("Summary:")[1] ?? "").replace(/\s+/g, " ").slice(0, 300)); say("  black or frozen", ff("-i", f, "-vf", "blackdetect=d=0.03:pix_th=0.08,freezedetect=n=0.0008:d=0.12", "-an", "-f", "null", "-").split("\n").filter((q) => /black_start|freeze_/.test(q)).map((q) => q.replace(/^.*\] ?/, "")).join("; ").slice(0, 800)); ff("-v", "error", "-y", "-i", f, "-filter_complex", "showwavespic=s=1800x260:split_channels=0:colors=0x1f6f54", "-frames:v", "1", `${OUT}/${FILM}-wave-${film}.png`); ff("-v", "error", "-y", "-i", f, "-lavfi", "showspectrumpic=s=1800x420:legend=0", `${OUT}/${FILM}-spectrum-${film}.png`); };
  void execFileSync;
  const ui = async (side: string, name: string, find = "") => { await ev(`show(${JSON.stringify(side)})`); await rest(500); if (find) { await ev(`(()=>{const i=document.querySelector("#left [data-shelf]");i.value=${JSON.stringify(find)};i.dispatchEvent(new Event("input",{bubbles:true}))})()`); } await rest(2200); await shot(t, `${FILM}-ui-${name}`); };

  /** The product ad: 15 seconds on a beat of 120. Cuts stand on beats (half seconds). */
  const ad = async () => {
    await bring(["lands.mp4", "turns.mp4", "shelf.mp4", "dips.mp4", "kiln.mp4", "pours.mp4", "rim.mp4", "packs.mp4", "song.mp3"]);
    if (FILM === "ad") {
      await step("the short way", async () => { await press(t, "Put them all in, in order"); await rest(1200); await c1("item.add", { src: ids.song, at: 0 }); await items("  all in"); await press(t, "Cuts to beats"); await rest(400); await items("  on beats"); await c1("join.everywhere", { types: ["whip", "zoomIn", "flash"] }); await c1("sound.toPicture"); await c1("sound.fit"); await ev("seek(0)"); await c1("text.add", { at: 0, dur: 2 }); await rest(2500); await shot(t, "ad-short-way"); });
      await look("ad-short-way-frames", [0.4, 1.2, 2, 2.9, 3.6, 4.2, 5.2, 6.4, 7.4, 8.4]);
      await ev("S.markers=[];S.items.length=0;changed()");
    }
    const sh: Record<string, string> = {};
    await step("the cut", async () => {
      const L: [string, string, number, number][] = [["hit", "lands", 0.95, 1.5], ["hero", "turns", 0.4, 1.5], ["walk", "shelf", 0.5, 1.5], ["dip", "dips", 0.9, 1.5], ["fire", "kiln", 1.2, 1], ["pour", "pours", 0.5, 2], ["close", "rim", 0.6, 1.5], ["b1", "shelf", 3.2, 0.5], ["b2", "dips", 2.2, 0.5], ["b3", "kiln", 2.8, 0.5], ["pack", "packs", 2.1, 1], ["end", "turns", 2.6, 2.5]];
      await c1("item.add", { src: ids.song, at: 0 });
      for (const [k, f, i, d] of L) sh[k] = await c1("item.add", { src: ids[f], in: i, dur: d, at: 1e9 });
      await c1("sound.fit", { out: 0.5 });
      // speed: fast into the pour, slow on it
      await c1("speed.ramp", { id: sh.pour, kind: "Hit" });
      await c1("speed.ramp", { id: sh.dip, kind: "Slow middle" });
      await items("  after speed");
      // punch-ins: the second half of a shot, closer
      await c1("item.closer", { at: 2.25 });
      await c1("item.closer", { at: 3.5 });
      await c1("graph.set", { id: sh.end, path: "scale", points: [{ t: 0, v: 1 }, { t: 2.5, v: 1.08 }] });
      await c1("join.put", { type: "whip", id: sh.walk }); await c1("join.put", { type: "whip", id: sh.close }); await c1("join.put", { type: "zoomIn", id: sh.fire }); await c1("join.put", { type: "flash", id: sh.end });
      await c1("sound.toPicture");
      await c1("text.add", { preset: "hookStop", text: "Made by hand", at: 0, dur: 1.5 });
      await c1("text.add", { preset: "socStack", at: 3, dur: 1.5 });
      await c1("text.add", { preset: "titleDeep", text: "Fired twice", at: 6, dur: 1 });
      await c1("text.add", { text: "Filled daily", at: 7.1, dur: 1.8 });
      await c1("text.add", { preset: "ctaShop", at: 13, dur: 2 });
      await rest(1500); await ev("seek(3.2)"); await rest(2500); await shot(t, `${FILM}-cut`);
      await items("  the cut");
      say("   on a beat?", await ev(`JSON.stringify(on("v1").map(i=>[+i.at.toFixed(3),+((nearBeat(i.at)??-9)-i.at).toFixed(3)]))`));
    });
    return sh;
  };
  if (FILM === "ad") {
    const sh = await ad(); void sh;
    const P = [0.3, 0.9, 1.7, 2.5, 3.1, 3.8, 4.8, 5.6, 6.3, 7.5, 8.6, 9.2, 10.8, 11.8, 13.2, 14.5];
    await look("ad-preview-a", P.slice(0, 8)); await look("ad-preview-b", P.slice(8));
    await ui("joins", "joins"); await ui("words", "words"); await ui("effects", "effects");
    await ev("pick(on('v1')[1].id)"); await rest(600); await shot(t, "ad-ui-settings");
    await exporting("ad", "reel");
    at1("ad", "file-a", P.slice(0, 8)); at1("ad", "file-b", P.slice(8)); frames("ad", "whip", 2.9, 24); frames("ad", "zoom", 5.9, 24); frames("ad", "pour", 6.9, 24, 2); frames("ad", "flash", 12.4, 24); frames("ad", "open", 0, 24); frames("ad", "end", 13, 24, 2); hear("ad"); const ed = ff("-v", "error", "-y", "-i", made.ad!, "-vf", "select=eq(n\\,160),crop=300:500:780:0", "-frames:v", "1", "-c:v", "libwebp", "-quality", "95", `${OUT}/ad-edge.webp`); if (ed.trim()) say(ed.slice(0, 200));
  }
  if (FILM === "wide") {
    await ad(); await c1("project.shape", { ratio: "16:9" }); await rest(2500); await shot(t, "wide-screen");
    const P = [0.3, 0.9, 1.7, 2.5, 3.1, 3.8, 4.8, 5.6, 6.3, 7.5, 8.6, 9.2, 10.8, 11.8, 13.2, 14.5];
    await look("wide-preview-a", P.slice(0, 8), 220); await look("wide-preview-b", P.slice(8), 220);
    await ev("undo()"); await rest(1000);
    await exporting("wide", "yt1080"); at1("wide", "file-a", P.slice(0, 8), 220); at1("wide", "file-b", P.slice(8), 220); hear("wide");
  }
  if (FILM === "tour") {
    await bring(["talks.mp4", "front.mp4", "shelf.mp4", "kiln.mp4", "dips.mp4", "packs.mp4", "logo.png"]);
    const SAID = [0.35, 3.4, 6.7, 9.9, 13.2, 16.6, 20, 23.2];
    await step("the tour", async () => {
      const talk = await c1("item.add", { src: ids.talks, in: 0, dur: 26, at: 0 });
      await c1("item.add", { src: ids.turns ?? ids.shelf, in: 0.5, dur: 4, at: 1e9 });
      const over = async (f: string, i: number, at: number, d: number) => c1("item.add", { src: ids[f], in: i, dur: d, at, tr: "v2" }, 'if(r)r.vol=.25');
      await over("front", 1, 3.4, 2.7); await over("shelf", 0.5, 6.7, 2.6); await over("dips", 0.6, 9.9, 2.8); await over("kiln", 1, 16.6, 2.8); await over("packs", 0.6, 20, 2.6);
      await c1("item.closer", { at: 13 });
      await c1("sound.clean", { id: talk }); await c1("sound.level", { id: talk });
      await c1("caption.make", { over: "speech", style: "green", text: "Come in, this is where every mug begins.\nWe opened on this street nine years ago.\nEach shelf is one week of work.\nThe glaze goes on by hand, twice.\nPeople ask why no two are the same.\nThis kiln runs all night at twelve hundred degrees.\nThen we wrap them and send them out.\nCome by on Friday and pick yours." });
      say("   captions begin", await ev(`JSON.stringify(txtCapsNow().map(i=>[+i.at.toFixed(2),+(i.at+i.dur).toFixed(2),i.text]))`)); say("   sentences begin", SAID, "heard", await ev("JSON.stringify(txtSpeech().map(a=>a.map(x=>+x.toFixed(2))))"));
      await c1("beat.make", { style: "music-acoustic" }); await rest(9000); await t.waitForFunction("S.items.some(i=>i.kind==='sound'&&src(i.src)?.music&&src(i.src).buf)", { timeout: 90000 }).catch(() => say("  the music isn't ready"));
      await c1("sound.duck"); await c1("sound.fit");
      const logo = await c1("item.add", { src: ids.logo, at: 0, dur: 26, tr: "v2" }); await c1("item.set", { id: logo, set: { fit: "fit", scale: 0.16, x: -0.36, y: -0.33 } });
      await c1("text.add", { preset: "nameBar", at: 0.6, dur: 2.6 }); await c1("text.add", { preset: "endShop", at: 26.2, dur: 3.8 });
      const logo2 = await c1("item.add", { src: ids.logo, at: 26.2, dur: 3.8, tr: "v2" }); await c1("item.set", { id: logo2, set: { fit: "fit", scale: 0.4, y: -0.2 } });
      await items("  the tour"); say("   music level graph", await ev(`JSON.stringify((S.items.find(i=>i.ducked)?.keys.vol||[]).map(k=>[+k.t.toFixed(2),+k.v.toFixed(2)]))`)); await ev("seek(1.5)"); await rest(3000); await shot(t, "tour-cut"); });
    const P = [0.5, 1.5, 2.6, 4, 5.5, 7.2, 8.8, 11, 12.4, 14, 15.4, 17.5, 19, 21, 24.5, 26.3, 27, 29.5];
    await look("tour-preview-a", P.slice(0, 9)); await look("tour-preview-b", P.slice(9));
    await ui("captions", "captions"); await ui("sounds", "sounds"); await ev(`work("sound")`); await rest(2500); await shot(t, "tour-ui-sound"); await ev(`work("edit")`);
    await exporting("tour", "reel");
    at1("tour", "file-a", P.slice(0, 9)); at1("tour", "file-b", P.slice(9)); frames("tour", "end", 25.8, 24, 3); frames("tour", "words", 1, 24, 2); frames("tour", "name", 0.5, 24, 1); hear("tour");
  }
  say("what the editor said", notes.join(" | "));
  say("errors", await ev("JSON.stringify(Pic.errors)"));
  await b.close();
}
(process.argv[2] === "drive" ? drive() : seed()).catch((e) => { console.error(e); process.exit(1); });
