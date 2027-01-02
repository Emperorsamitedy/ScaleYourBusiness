// Tries the clip editor under real use. `drive.ts seed` readies the made-up shop; `drive.ts <part>` measures one part.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
/* eslint-disable */
const OUT = ".look/out", SITE = "http://app.localhost:3361", part = process.argv[2]!;
const FF = path.resolve("node_modules/ffmpeg-static/ffmpeg");
async function seed() {
  const { and, eq } = await import("drizzle-orm");
  const { db } = await import("../db");
  const { businessProfiles, connections, fieldRecords, modeDecisions } = await import("../db/schema");
  const [field] = await db.select().from(fieldRecords).where(eq(fieldRecords.value, "Fernhill Ceramics" as never)).limit(1).catch(() => []);
  const profiles = await db.select().from(businessProfiles);
  const measured = await db.select().from(connections).where(and(eq(connections.provider, "shopify"), eq(connections.purpose, "measure")));
  const account_id = (field ? profiles.find((p) => p.id === field.profile_id)?.account_id : undefined) ?? measured[0]!.account_id;
  const profile_id = profiles.find((p) => p.account_id === account_id)!.id;
  await db.insert(modeDecisions).values({ profile_id, mode: "instant", watch_weeks: null, inputs: { reasons: ["pictures"] }, reasoning: "pictures", confidence: "0.900", review_at: new Date(Date.now() + 42 * 86_400_000).toISOString() });
  process.exit(0);
}
const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rep: string[] = [];
const say = (...a: unknown[]) => { const s = `${new Date().toISOString().slice(11, 19)} ` + a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ").slice(0, 2600); rep.push(s); console.log(s); fs.writeFileSync(`${OUT}/report.txt`, rep.join("\n")); };
type T = any;
const EARLY = `(() => {
  window.__made = { video: 0 }; const ce = Document.prototype.createElement; Document.prototype.createElement = function (n, ...r) { if (String(n).toLowerCase() === "video") window.__made.video++; return ce.call(this, n, ...r); };
  const all = []; if (window.WebGL2RenderingContext) { const P = WebGL2RenderingContext.prototype, B = { texImage2D: P.texImage2D, texImage3D: P.texImage3D, deleteTexture: P.deleteTexture, bindTexture: P.bindTexture, activeTexture: P.activeTexture };
    const st = (g) => { let s = g.__st; if (!s) { s = g.__st = { unit: 0, on: {}, size: new Map() }; all.push(g); } return s; };
    P.activeTexture = function (u) { st(this).unit = u; return B.activeTexture.call(this, u); };
    P.bindTexture = function (k, t) { const s = st(this); s.on[s.unit + ":" + k] = t; return B.bindTexture.call(this, k, t); };
    P.deleteTexture = function (t) { st(this).size.delete(t); return B.deleteTexture.call(this, t); };
    P.texImage2D = function (...a) { const s = st(this), t = s.on[s.unit + ":" + a[0]], e = a[a.length - 1]; let w = a[3], h = a[4]; if (a.length === 6) { w = e?.videoWidth || e?.naturalWidth || e?.displayWidth || e?.width || 0; h = e?.videoHeight || e?.naturalHeight || e?.displayHeight || e?.height || 0; } const f = a[2]; if (t) s.size.set(t, w * h * (f === 0x881a ? 8 : 4)); return B.texImage2D.apply(this, a); };
    P.texImage3D = function (...a) { const s = st(this), t = s.on[s.unit + ":" + a[0]]; if (t) s.size.set(t, a[3] * a[4] * a[5] * 8); return B.texImage3D.apply(this, a); };
    window.__gpu = () => all.map((g) => [...g.__st.size.values()].reduce((x, y) => x + y, 0)); window.__gls = all; }
})()`;
const kind = part.startsWith("firefox") ? "firefox" : part.startsWith("webkit") ? "webkit" : "chromium";
const bypass = process.argv[3] === "bypass";
/** The page forbids eval, so waiting is asking again and again. */
const until = async (t: T, expr: string, ms: number) => { const end = Date.now() + ms; for (;;) { if (await t.evaluate(expr).catch(() => false)) return; if (Date.now() > end) throw new Error(`waited ${ms} ms for ${expr.slice(0, 60)}`); await rest(150); } };
async function start(o: { phone?: boolean; early?: string; hu?: boolean } = {}) {
  const pw = await import("playwright" as string);
  fs.mkdirSync(OUT, { recursive: true });
  const mac = process.platform === "darwin";
  const b = await pw[kind].launch(kind === "chromium"
    ? { channel: "chrome", headless: false, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required", ...(mac ? [] : ["--enable-unsafe-swiftshader"]), "--enable-precise-memory-info", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--unsafely-treat-insecure-origin-as-secure=${SITE}`] }
    : { headless: kind === "webkit", ...(kind === "firefox" ? { firefoxUserPrefs: { "media.autoplay.default": 0, "webgl.force-enabled": true, "webgl.disable-fail-if-major-performance-caveat": true } } : {}) });
  const c = await b.newContext({ viewport: o.phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, ...(o.phone && kind !== "firefox" ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}), bypassCSP: bypass, acceptDownloads: true });
  await c.addInitScript(EARLY); if (o.early) await c.addInitScript(o.early);
  const page = async () => { const t = await c.newPage(); t.on("pageerror", (e: Error) => say("  PAGE ERROR", String(e.stack ?? e).slice(0, 400))); t.on("crash", () => say("  THE PAGE CRASHED")); let n = 0; t.on("console", (m: T) => ["error", "warning"].includes(m.type()) && n++ < 60 && say("  console", m.text().slice(0, 260))); return t; };
  const t = await page(); const link = (fs.readFileSync("link.txt", "utf8").match(/https?:\/\/\S+/) || [])[0]!;
  await t.goto(link, { waitUntil: "load", timeout: 120000 }).catch((e: Error) => say("link", e.message));
  for (let k = 0; k < 6 && /login|verify|auth/.test(t.url()); k++) { await rest(2500); await t.evaluate(() => { const e = [...document.querySelectorAll<HTMLElement>("main button,form button,main a,label")]; (e.find((x) => /Fernhill/.test(x.textContent!)) ?? e.find((x) => x.tagName === "BUTTON"))?.click(); }).catch(() => {}); await rest(5000); }
  say("signed in at", t.url(), b.version());
  const project = async () => { await t.goto(`${SITE}/studio`, { waitUntil: "load", timeout: 120000 }); const r = await t.evaluate(async () => (await fetch("/api/clips", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Kiln day", ratio: "9:16" }) })).json()); if (!r.id) say("no project", r); return `${SITE}/studio/editor/${r.id}`; };
  const open = async (t: T, href: string, ready = true) => { const a = Date.now(); await t.goto(href, { waitUntil: "load", timeout: 120000 }); if (!ready) return Date.now() - a; await until(t, "!!window.READY", 120000); const ms = Date.now() - a; await t.evaluate(fs.readFileSync(".look/page.js", "utf8")); return ms; };
  const put = async (t: T, files: string[], ms = 900000) => { const a = Date.now(), before = Number(await t.evaluate("media.length")); await t.setInputFiles("#file", files.map((f) => path.resolve(".look/clips", f))); await until(t, `media.length>=${before + files.length} && media.every(m=>m.refused||m.lost||(m.status==='ready'&&!m.up&&m.url))`, ms).catch((e: Error) => say("  files not all ready", e.message.slice(0, 80))); await rest(1500); return { s: (Date.now() - a) / 1000, files: JSON.parse(await t.evaluate("JSON.stringify(media.map(m=>[m.name,m.status,+(m.dur||0).toFixed(2),m.w,m.h,m.refused?'refused':'',m.why||m.busy||'']))")) }; };
  const saved = (t: T) => until(t, "Store.state==='saved' && docNow().text+titleNow()===Store.saved", 90000).catch(async () => say("  NOT SAVED", await t.evaluate("[Store.state,Store.why]")));
  return { b, c, t, page, project, open, put, saved };
}
const shot = (t: T, n: string) => t.screenshot({ path: `${OUT}/${n}.jpg`, type: "jpeg", quality: 70 }).catch((e: Error) => say("no picture", n, e.message.slice(0, 100)));
const step = async (n: string, f: () => Promise<unknown>) => { const a = Date.now(); try { const r = await f(); say(n, "ok", `(${((Date.now() - a) / 1000).toFixed(1)}s)`, r ?? ""); return r as T; } catch (e) { say(n, "FAILED", String((e as Error).stack ?? e).slice(0, 700)); } };
/** Memory of the whole browser, and of its largest page and graphics processes, in MB. */
const ram = () => { const r = spawnSync("ps", ["-eo", "rss=,args="], { encoding: "utf8", maxBuffer: 1e8 }).stdout.split("\n").filter((l) => /chrom|firefox|webkit|WebKit/i.test(l) && !/drive\.ts|next/.test(l)).map((l) => [Number(l.trim().split(/\s+/)[0]) / 1024, l] as const); const big = (re: RegExp) => Math.round(Math.max(0, ...r.filter((x) => re.test(x[1])).map((x) => x[0]))); return { all: Math.round(r.reduce((a, x) => a + x[0], 0)), page: big(/type=renderer/), graphics: big(/type=gpu/) }; };
const ALL = ["flash.mp4", "tall1.mp4", "wide1.mp4", "photo48.jpg", "song.mp3", "phone.mov", "tall60.mp4", "silent.mp4", "odd1.mp4", "odd2.mp4", "life.mp4", "long1.mp4", "long2.mp4", "wide60.mp4", "four5.mp4", "cell.mp4", "tri.mp4", "bars.mp4"];
const exporting = async (t: T, set: object, name: string, ms = 5400000) => {
  const a = Date.now(); await t.evaluate(`EX.jobs.length=0; run("export.add",{set:${JSON.stringify(set)}}); run("export.start",{})`);
  let top = 0; const end = Date.now() + ms; let j: T;
  for (;;) { await rest(1500); j = JSON.parse(await t.evaluate("JSON.stringify(EX.jobs.map(j=>({state:j.state,stage:j.stage,k:+(j.k||0).toFixed(3),err:j.err,warn:j.warn,fps:j.fps,loud:j.loud,peak:j.peak,codec:j.codec,heard:j.heard,took:j.took,late:j.late,rate:j.o.mb,files:(j.files||[]).map(f=>[f.name,f.size,f.seconds])}))[0]||{})")); top = Math.max(top, ram().all); if (!["working", "waiting"].includes(j.state)) break; if (Date.now() > end) { say("  still at", j); break; } }
  say("  export", name, { ...j, wall_s: Math.round((Date.now() - a) / 1000), ram_top: top });
  if (j.state !== "done") return null;
  const d = t.waitForEvent("download", { timeout: 60000 }); await t.evaluate(`run("export.save",{})`); const f = `/tmp/${name}.mp4`; await (await d).saveAs(f); return f;
};
/** What is really in a finished file: frames, their numbers, flashes against beeps, black and repeated pictures, loudness. */
function look(f: string, plan?: [number, number, number][], skip?: (t: number) => boolean) {
  const W = 108, H = 192, r = spawnSync(FF, ["-v", "error", "-i", f, "-f", "rawvideo", "-vf", `scale=${W}:${H}:flags=area`, "-pix_fmt", "gray", "-"], { maxBuffer: 2e9 }), px = r.stdout, n = Math.floor(px.length / (W * H));
  const at = (k: number, x: number, y: number) => px[k * W * H + y * W + x]!;
  const num = (k: number) => { let v = 0; for (let b = 0; b < 12; b++) if (at(k, Math.round(b * 9 + 4), 8) > 128) v |= 1 << b; return v; };
  const black: number[] = [], same: number[] = [], flash: number[] = []; let lit = false;
  for (let k = 0; k < n; k++) { let s = 0, d = 0; for (let i = 0; i < W * H; i += 3) { s += px[k * W * H + i]!; if (k) d += Math.abs(px[k * W * H + i]! - px[(k - 1) * W * H + i]!); } if (s / (W * H / 3) < 3) black.push(k); if (k && d === 0) same.push(k); const on = at(k, 54, 94) > 200 && at(k, 15, 94) < 60; if (on && !lit) flash.push(k); lit = on; }
  const out: T = { frames: n, black: black.length, black_at: black.slice(0, 20), repeated: same.length, repeated_at: same.slice(0, 20) };
  if (plan) { const wrong: T[] = []; for (const [a, d, i] of plan) for (let k = Math.round(a * 30); k < Math.round((a + d) * 30); k++) { const want = Math.round(i * 30) + k - Math.round(a * 30), got = num(k); if (got !== want) wrong.push([k, want, got]); } out.wrong_pictures = wrong.length; out.wrong = wrong.slice(0, 24); const diff: T = {}; for (const w of wrong) diff[w[2] - w[1]] = (diff[w[2] - w[1]] || 0) + 1; out.off_by = diff; }
  const au = spawnSync(FF, ["-v", "error", "-i", f, "-af", "highpass=f=2000,lowpass=f=4500", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 2e9 }).stdout, s = new Float32Array(au.buffer, au.byteOffset, Math.floor(au.length / 4)), beeps: number[] = []; let quiet = 1e9;
  for (let k = 0; k + 24 < s.length; k += 24) { let m = 0; for (let i = k; i < k + 24; i++) m = Math.max(m, Math.abs(s[i]!)); if (m > 0.08) { if (quiet > 200) beeps.push(k / 48000); quiet = 0; } else quiet++; }
  const pairs = flash.map((k) => { const t = k / 30, b = beeps.reduce((x, y) => (Math.abs(y - t) < Math.abs(x - t) ? y : x), 1e9); return [+t.toFixed(3), Math.round((b - t) * 1000)]; }).filter((p) => Math.abs(p[1]!) < 240);
  const third = (a: number, b: number) => { const L = pairs.filter((p) => p[0]! >= a && p[0]! < b).map((p) => p[1]!); return L.length ? { n: L.length, from: Math.min(...L), to: Math.max(...L) } : null; }, total = n / 30;
  out.sound_after_picture_ms = { start: third(0, total * 0.2), middle: third(total * 0.35, total * 0.65), end: third(total * 0.8, 1e9) }; out.sound_s = s.length / 48000; out.flashes = flash.length;
  const e = spawnSync(FF, ["-hide_banner", "-i", f, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1e9 }).stderr; out.loud = (e.slice(e.lastIndexOf("Summary")).match(/(I:|LRA:|Peak:)\s+\S+/g) || []).join(" "); out.streams = (e.match(/Stream #.*/g) || []).slice(0, 2).map((x) => x.slice(0, 150)); out.mb = +(fs.statSync(f).size / 1e6).toFixed(2);
  return out;
}
const parts: Record<string, () => Promise<void>> = {
  async big() {
    const { t, c, b, page, project, open, put, saved } = await start(); const href = await project(); say("empty opens in", await open(t, href), "ms", ram());
    await step("18 files in", () => put(t, ALL)); await shot(t, "01-files"); say("with files", ram(), await t.evaluate("ET.els()"));
    await step("big project", () => t.evaluate("ET.big()")); await saved(t); await rest(4000); await shot(t, "02-big"); say("built", ram(), await t.evaluate("ET.els()"));
    await step("open it", async () => { await t.goto("about:blank"); await rest(3000); const empty = ram(); const ms = await open(t, href); const first = await t.evaluate("ET.seekTime(0.5)"); await rest(6000); return { ready_ms: ms, first_picture_ms_after: first, empty, ram: ram(), els: await t.evaluate("ET.els()") }; }); await shot(t, "03-opened");
    await step("seek 30 places", () => t.evaluate("(async()=>{const L=[];for(let k=0;k<30;k++)L.push(Math.round(await ET.seekTime((k*37.77)%89)));return {median:ET.mid(L),p90:ET.mid(L,.9),max:ET.mid(L,1),all:L}})()"));
    for (const from of [0, 30, 62]) await step("play", () => t.evaluate(`ET.play(${from},15)`)); await shot(t, "04-played"); say("after playing", ram(), await t.evaluate("ET.els()"));
    await step("drag on the timeline", async () => {
      await t.evaluate("S.px=60;S.sx=600;S.magnet=true;S.dirty=true;ET.rest(600)"); const box = await t.evaluate("(()=>{const r=tl.getBoundingClientRect(),q=rows.v2,a=on('v2').find(i=>X(i.at)>80&&X(i.at+i.dur)<r.width-200);return a&&[r.left+X(a.at)+40,r.top+q.y+q.h/2,a.id,a.at]})()") as T; if (!box) return "nothing to drag";
      await t.evaluate("ET.clear();window.__mv=[];tl.addEventListener('pointermove',e=>__mv.push([e.timeStamp,performance.now()]))"); await t.mouse.move(box[0], box[1]); await t.mouse.down(); for (let k = 1; k <= 60; k++) { await t.mouse.move(box[0] + k * 3, box[1]); await rest(12); } const lag = await t.evaluate("(()=>{const D=ET.Q.tl.map(d=>d[0]+d[1]);return __mv.slice(4).map(m=>{const d=D.find(x=>x>m[1]);return d?d-m[0]:null}).filter(x=>x!=null)})()") as number[]; await t.mouse.up(); await rest(300); lag.sort((a, b) => a - b); return { moves: lag.length, lag_ms_median: Math.round(lag[lag.length >> 1]!), lag_ms_95: Math.round(lag[Math.floor(lag.length * 0.95)]!), moved: await t.evaluate(`item(${JSON.stringify(box[2])}).at-${box[3]}`) }; }); await shot(t, "05-dragged");
    await step("trim on the main track", async () => { const box = await t.evaluate("(()=>{const r=tl.getBoundingClientRect(),q=rows.v1,a=on('v1').find(i=>X(i.at)>80);return [r.left+X(a.at+a.dur)-3,r.top+q.y+q.h/2,a.id,a.dur]})()") as T; await t.evaluate("ET.clear()"); await t.mouse.move(box[0], box[1]); await t.mouse.down(); for (let k = 1; k <= 40; k++) { await t.mouse.move(box[0] - k, box[1]); await rest(12); } await t.mouse.up(); await rest(300); return await t.evaluate(`({shorter:${box[3]}-item(${JSON.stringify(box[2])}).dur,timeline_ms:ET.mid(ET.Q.tl.map(d=>d[1])),paint_ms:ET.mid(ET.Q.paints.map(d=>d[1]))})`); });
    await saved(t);
    await step("open and close 5 projects", async () => { const L = []; for (let k = 0; k < 5; k++) { const p = await page(); const ms = await open(p, href); await p.evaluate("ET.play(10,4)"); const during = ram(); await p.close(); await rest(2500); L.push([ms, during.all, ram().all]); } return L; });
    await b.close();
  },
  async memory() {
    const { t, b, project, open, put, saved } = await start(); const href = await project(); await open(t, href); await step("files", () => put(t, ALL)); await step("big", () => t.evaluate("ET.big()")); await saved(t); await open(t, href);
    const end = Date.now() + 600000; let k = 0;
    while (Date.now() < end) { await step("minute " + k, async () => { await t.evaluate(`ET.play(${(k * 17) % 70},20)`); for (let n = 0; n < 8; n++) { await t.evaluate(`ET.seekTime(${(n * 23.3 + k) % 88})`); await t.evaluate(`run("item.split",{id:shotAt(S.t)?.id,at:S.t}); run("text.add",{text:"a",at:S.t,dur:1}); undo()`); } return { ram: ram(), els: await t.evaluate("ET.els()") }; }); k++; }
    await shot(t, "after"); await t.evaluate("ET.play(0,10)").then((r: T) => say("play after", r)); await b.close();
  },
  async export() {
    const { t, b, project, open, put, saved } = await start(); const href = await project(); await open(t, href); await step("files", () => put(t, ["flash.mp4"])); const P = await step("clean", () => t.evaluate("ET.clean(60,1.5)")) as T; await saved(t);
    say("can write", await t.evaluate("expCanDo()")); let f = await exporting(t, {}, "whole"); if (f) say("whole", look(f, P.plan)); await shot(t, "01-made");
    await step("stop half way", async () => { await t.evaluate(`EX.jobs.length=0; run("export.add",{}); run("export.start",{})`); await until(t, "EX.jobs[0].k>0.3", 900000); const a = Date.now(); await t.evaluate(`run("export.stop",{})`); await until(t, "EX.jobs[0].state==='stopped' && !EX.on", 60000); await shot(t, "02-stopped"); return { stopped_after_ms: Date.now() - a, players: await t.evaluate("expMine.size"), els: await t.evaluate("ET.els()") }; });
    f = await exporting(t, { quality: "size", mb: 8, sr: 48000 }, "second"); if (f) say("second, 8 MB", look(f, P.plan));
    f = await exporting(t, { size: "720", quality: "rate", mbps: 3, lufs: -14 }, "third"); if (f) say("third, 3 Mbit and -14 LUFS", look(f, P.plan)); say("state", await t.evaluate("ET.els()"), ram());
    await b.close();
  },
  async exportbig() {
    const { t, b, project, open, put, saved } = await start(); const href = await project(); await open(t, href); await step("files", () => put(t, ALL)); await step("big", () => t.evaluate("ET.big()")); await saved(t); await open(t, href);
    const f = await exporting(t, {}, "big"); if (f) { say("big", look(f)); execFileSync(FF, ["-v", "error", "-y", "-i", f, "-vf", "fps=1/3,scale=150:-2,tile=10x3", "-frames:v", "1", `${OUT}/big-sheet.jpg`]); } say("after", await t.evaluate("ET.els()"), ram()); await b.close();
  },
  async fuzz() {
    const { t, b, project, open, put, saved } = await start(); const href = await project(); await open(t, href); await step("files", () => put(t, ["tall1.mp4", "wide1.mp4", "song.mp3", "photo48.jpg"]));
    await step("ground", () => t.evaluate(`(()=>{hold("g");for(let k=0;k<6;k++)call("item.add",{src:media[k%media.length].id,at:k<5?1e9:1});call("caption.make",{text:"one two three four five six seven eight nine ten"});call("shape.add",{shape:Object.keys(TXT_SHAPES)[0],at:1,dur:2});keep();return S.items.length})()`)); await saved(t); await t.evaluate(fs.readFileSync(".look/fuzz.js", "utf8"));
    const { checkDocument } = await import("../lib/clips/document"); const refused: Record<string, [number, string, string]> = {}, undoBad: T[] = []; let states = 0; const threw: Record<string, number> = {};
    for (let s = 1; s <= 12; s++) await step("seed " + s, async () => { const r = await t.evaluate(`FUZZ(${s * 7919},200)`) as T; for (const [k, n] of Object.entries(r.threw)) threw[k] = (threw[k] || 0) + (n as number); let bad = false; for (const [c, a, text] of r.states) { states++; const doc = JSON.parse(text), files = new Set<string>(JSON.parse(text, (k, v) => v) && [...text.matchAll(/"src":"([^"]+)"/g)].map((m: T) => m[1])); try { checkDocument(doc, files); bad = false; } catch { if (!bad) { const why = whyBad(doc); const k = `${c} -> ${why.replace(/[\d.e-]+/g, "#").slice(0, 90)}`; refused[k] = [(refused[k]?.[0] || 0) + 1, a, why]; } bad = true; } } for (const u of [...r.undoBad, ...r.redoBad.map((x: T) => ["redo", x])]) undoBad.push(u); return { done: r.done, changed: r.states.length, undone: r.undone, backToStart: r.backToStart, forward: r.forwardToEnd, undoBad: r.undoBad.length, redoBad: r.redoBad.length }; });
    say("states checked by the server's own check", states, "refused first by", refused); say("undo that differs", undoBad.slice(0, 14)); say("said no", threw); fs.writeFileSync(`${OUT}/fuzz.json`, JSON.stringify({ refused, undoBad, threw }, null, 1)); await b.close();
  },
  async faults() {
    const go = async (name: string, early: string, f: (h: T, t: T, href: string) => Promise<void>, o = {}) => { say("==", name); try { const h = await start({ early, ...o }); const href = await h.project(); await f(h, h.t, href); await h.b.close(); } catch (e) { say(name, "FAILED", String((e as Error).stack).slice(0, 500)); } };
    const words = (t: T) => t.evaluate("document.querySelector('#note:not([hidden])')?.textContent+' | '+[...document.querySelectorAll('dialog[open]')].map(d=>d.innerText).join(' ').slice(0,400)+' | empty: '+(document.querySelector('#empty')?.innerText||'').slice(0,160)");
    await go("no WebCodecs", "delete window.VideoEncoder;delete window.VideoDecoder;delete window.AudioEncoder;delete window.AudioDecoder;", async (h, t, href) => { await h.open(t, href); say("on opening it says", await words(t)); await h.put(t, ["tall1.mp4"]); await t.evaluate("run('item.add',{src:media[0].id,dur:3})"); await t.evaluate("work('export')"); await rest(4000); await shot(t, "nocodecs"); say("export page", (await t.evaluate("document.querySelector('#page').innerText") as string).slice(0, 1200)); say("made", await exporting(t, {}, "nocodecs", 60000)); say("then", await words(t)); });
    await go("no WebGL2", "const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){return k==='webgl2'?null:g.call(this,k,...a)};", async (h, t, href) => { await h.open(t, href); say("on opening it says", await words(t)); await h.put(t, ["tall1.mp4"]); await t.evaluate("run('item.add',{src:media[0].id,dur:3})"); await rest(1500); await shot(t, "nogl"); say("after a clip", await words(t)); say("made", await exporting(t, {}, "nogl", 60000)); await h.saved(t); say("saved", await t.evaluate("Store.state")); });
    await go("graphics lost", "", async (h, t, href) => {
      await h.open(t, href); await h.put(t, ["tall1.mp4", "wide1.mp4"]); await t.evaluate("run('item.add',{src:ET.V('tall1').id,dur:6});run('fx.add',{id:S.items[0].id,type:Object.keys(FX)[3]});run('text.add',{text:'Words',at:0,dur:5})"); await t.evaluate("ET.seekTime(1)"); const mean = "(()=>{const d=Pic.probe(40).data;let s=0;for(let i=0;i<d.length;i+=4)s+=d[i]+d[i+1]+d[i+2];return Math.round(s/(d.length/4*3))})()";
      say("light before", await t.evaluate(mean)); await t.evaluate("(window.__x=Pic.gl.getExtension('WEBGL_lose_context')).loseContext()"); await rest(1500); await shot(t, "gl-lost"); say("lost", await t.evaluate(mean), await words(t)); await t.evaluate("try{__x.restoreContext()}catch(e){}"); await rest(2500); await t.evaluate("seek(1.2)"); await rest(2000); await shot(t, "gl-back"); say("back", await t.evaluate(mean), await words(t), await t.evaluate("[S.items.length,Pic.errors.slice(0,3)]"));
      await t.evaluate(`EX.jobs.length=0;run("export.add",{set:{size:"720"}});run("export.start",{})`); await until(t, "EX.jobs[0].k>0.15", 120000); await t.evaluate("for(const g of __gls) if(g!==Pic.gl&&!g.isContextLost()){const x=g.getExtension('WEBGL_lose_context');x.loseContext();setTimeout(()=>{try{x.restoreContext()}catch{}},1500)}"); await until(t, "EX.jobs[0].state!=='working'", 180000).catch(() => {}); say("export when it is lost", await t.evaluate("JSON.stringify(EX.jobs.map(j=>[j.state,j.err,j.warn,j.k,(j.files||[]).map(f=>f.size)]))")); await shot(t, "gl-export");
      if (await t.evaluate("EX.jobs[0].state==='done'")) { const d = t.waitForEvent("download"); await t.evaluate(`run("export.save",{})`); await (await d).saveAs("/tmp/lost.mp4"); say("that file", look("/tmp/lost.mp4")); } const f = await exporting(t, { size: "720" }, "afterlost", 240000); if (f) say("the next file", look(f));
    });
    await go("connection and crash", "", async (h, t, href) => {
      await h.open(t, href); await h.put(t, ["tall1.mp4", "wide1.mp4"]); await t.evaluate("run('item.add',{src:ET.V('tall1').id,dur:6})"); await h.saved(t); await h.c.setOffline(true); await t.evaluate("run('text.add',{text:'Offline words',at:1,dur:2})"); await rest(5000); say("offline", await t.evaluate("[document.querySelector('#saved').textContent,Store.state,Store.why]"), await words(t)); await t.evaluate("ET.seekTime(3)"); await shot(t, "offline");
      await t.setInputFiles("#file", [path.resolve(".look/clips/photo48.jpg")]); await rest(5000); say("a file put in offline", await t.evaluate("media.map(m=>[m.name,m.status,m.up&&m.up.state,m.busy])")); await t.evaluate("run('item.add',{src:media.find(m=>m.kind==='image').id})"); await rest(3000);
      await h.c.setOffline(false); await until(t, "Store.state==='saved'&&media.every(m=>!m.up)", 90000).catch(() => say("  not saved after the line came back")); say("line back", await t.evaluate("[Store.state,S.items.length]"));
      await t.evaluate("run('text.add',{text:'Just before the crash',at:2,dur:1})"); await rest(2600); const cdp = await h.c.newCDPSession(t); cdp.send("Page.crash").catch(() => {}); await rest(3000); const n = await h.page(); await h.open(n, href); await rest(2000); say("after a crash", await n.evaluate("[S.items.length,S.items.some(i=>i.text==='Just before the crash'),Store.state]"), await words(n)); await n.evaluate("run('text.add',{text:'Half a second before',at:2,dur:1})"); await rest(500); const cd2 = await h.c.newCDPSession(n); cd2.send("Page.crash").catch(() => {}); await rest(3000); const m = await h.page(); await h.open(m, href); await rest(1000); say("half a second after a change", await m.evaluate("S.items.some(i=>i.text==='Half a second before')"));
    });
    await go("files that don't open", "", async (h, t, href) => { await h.open(t, href); for (const f of ["broken.mp4", "phone.mov", "toolong.mp4", "photo48.jpg"]) { const r = h.put(t, [f], 120000); await rest(2500); say(f, "says at once", await words(t), await t.evaluate("media.map(m=>[m.name,m.busy,m.why,m.lost])")); say(f, "in the end", await r, await words(t)); } await shot(t, "files"); await t.evaluate("run('item.add',{src:media.find(m=>m.name==='photo48').id,dur:4});run('item.add',{src:media.find(m=>m.name==='phone').id,dur:4,at:1e9})"); say("photo of 48 MP", await t.evaluate("ET.seekTime(1)"), await t.evaluate("ET.play(0,6)"), await t.evaluate("ET.els()")); await shot(t, "photo"); });
    await go("memory runs out", "", async (h, t, href) => { await h.open(t, href); await h.put(t, ["tall1.mp4"]); await t.evaluate("run('item.add',{src:media[0].id,dur:6})"); await h.saved(t); await t.evaluate("window.__d=AudioContext.prototype.decodeAudioData;AudioContext.prototype.decodeAudioData=()=>Promise.reject(new RangeError('Array buffer allocation failed'));media.forEach(m=>{m.buf=null})"); await exporting(t, { size: "720" }, "nosound", 90000); await shot(t, "nosound"); await t.evaluate("AudioContext.prototype.decodeAudioData=__d;media.forEach(m=>{m.deaf=false;m.slow=0});window.__u=window.VideoFrame;let n=0;window.VideoFrame=function(...a){if(++n>30)throw new RangeError('Out of memory');return new __u(...a)}"); await exporting(t, { size: "720" }, "noroom", 90000); await shot(t, "noroom"); await t.evaluate("window.VideoFrame=__u"); await exporting(t, { size: "720" }, "again", 90000); await h.saved(t); say("kept", await t.evaluate("[S.items.length,Store.state]")); });
  },
  async small() {
    const h = await start(); const { t, b, project, open, put, saved } = h; say("has", await t.evaluate("({VideoDecoder:typeof VideoDecoder,VideoEncoder:typeof VideoEncoder,AudioDecoder:typeof AudioDecoder,AudioEncoder:typeof AudioEncoder,webgl2:!!document.createElement('canvas').getContext('webgl2'),idb:!!window.indexedDB,worklet:typeof AudioWorkletNode,ua:navigator.userAgent})"));
    const href = await project(); await step("open", () => open(t, href)); await rest(1000); await shot(t, "01-empty"); await step("files", () => put(t, ["tall1.mp4", "wide1.mp4", "photo48.jpg", "song.mp3", "phone.mov", "flash.mp4"], 300000)); await shot(t, "02-files");
    await step("edit", () => t.evaluate(`(()=>{run("item.add",{src:ET.V("flash").id,in:0,dur:4});run("item.add",{src:ET.V("tall1").id,in:1,dur:3,at:1e9});run("item.add",{src:ET.V("wide1").id,in:1,dur:3,at:1e9});run("item.add",{src:ET.V("photo48").id,dur:2,at:1e9});run("item.add",{src:ET.V("song").id,at:0,dur:12});run("fx.add",{id:S.items[1].id,type:Object.keys(FX)[2]});run("join.set",{id:S.items[2].id,type:Object.keys(JOINS)[2]});run("look.set",{id:S.items[1].id,look:Object.keys(LOOKS)[3]});run("text.add",{text:"The kiln is open",at:5,dur:3});return S.items.length})()`));
    for (const s of [1, 5.5, 8, 11]) { say("seek", s, await t.evaluate(`ET.seekTime(${s})`)); await rest(300); await shot(t, `03-at-${s}`); } await step("play", () => t.evaluate("ET.play(0,11)")); say("state", await t.evaluate("ET.els()"), await t.evaluate("audio().state")); await saved(t); say("saved", await t.evaluate("Store.state")); await t.evaluate("work('export')"); await rest(5000); await shot(t, "04-export"); say("export page", (await t.evaluate("document.querySelector('#page').innerText") as string).slice(0, 1500)); say("can write", await step("asks", () => t.evaluate("expCanDo()")));
    const f = await step("export", () => exporting(t, { size: "720" }, "small", 600000)); if (f) say("file", look(f)); await shot(t, "05-made"); say("says", await t.evaluate("JSON.stringify(EX.jobs.map(j=>[j.state,j.err,j.warn]))")); await b.close();
  },
};
parts.firefox = parts.webkit = parts.chrome = parts.small!;
/** Why lib/clips/document.ts says no, in words: the same rules, read again one by one. */
function whyBad(d: T): string {
  const R: T = { scale: [0, 20], x: [-20, 20], y: [-20, 20], rot: [-36000, 36000], op: [0, 1], speed: [0.01, 32], vol: [0, 10], pan: [-1, 1] }, tr = new Map(d.tracks.map((t: T) => [t.id, t.kind])), ids = new Set();
  for (const i of d.items) { if (ids.has(i.id)) return "two items with id " + i.id; ids.add(i.id); if (!tr.has(i.tr)) return "no track " + i.tr; if ((i.kind === "sound") !== (tr.get(i.tr) === "audio")) return `a ${i.kind} on a ${tr.get(i.tr)} track`; for (const k of ["at", "dur", "in"]) if (i[k] !== undefined && typeof i[k] !== "number") return `${k} is ${i[k]}`; if (i.at < 0) return "at below 0: " + i.at; if (!(i.dur >= 1 / 120)) return "dur too short: " + i.dur; if (i.at + i.dur > 1800) return "past 30 minutes"; if (i.in < -1) return "in below -1: " + i.in; for (const k in R) { if (i[k] !== undefined && !(typeof i[k] === "number" && i[k] >= R[k][0] && i[k] <= R[k][1])) return `${k} = ${i[k]}`; for (const p of i.keys?.[k] || []) if (!(p.v >= R[k][0] && p.v <= R[k][1])) return `graph ${k} = ${p.v}`; } for (const k in i.keys || {}) for (const p of i.keys[k]) if (typeof p.t !== "number") return `graph ${k} t = ${p.t}`; if (i.kind === "clip" && !i.src) return "a clip with no file"; }
  let bad = ""; const walk = (v: T, at: string, n: number) => { if (bad) return; if (n > 14) bad = "too deep at " + at; if (typeof v === "string" && v.length > 20000) bad = "long text at " + at; if (v && typeof v === "object") for (const k in v) walk(v[k], at + "." + k, n + 1); }; walk(d, "", 0); return bad || "something else: " + JSON.stringify({ ...d, items: d.items.length, presets: d.presets?.length }).slice(0, 300);
}
fs.mkdirSync(OUT, { recursive: true });
if (part === "seed") seed().catch((e) => { console.error(e); process.exit(1); });
else parts[part]!().then(() => process.exit(0)).catch((e) => { say("DRIVER", String(e.stack ?? e).slice(0, 1500)); process.exit(0); });
