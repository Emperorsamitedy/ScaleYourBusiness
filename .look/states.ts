// The clip editor as it runs in production: a built app behind HTTPS, and a stand-in for the file store at the store's own addresses.
// `social` and `count` look after the database before 0151, `seed` adds a filming list, `store` is the stand-in, `drive` is the person.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import https from "node:https";

const OUT = ".look/out", SITE = "https://scalex.test", STORE = "https://teststore.public.blob.vercel-storage.com";
const pool = async () => new (await import("pg")).default.Pool({ connectionString: process.env.DATABASE_URL });
const made = (o: Record<string, unknown>) => o;

async function social() {
  const p = await pool();
  const pr = (await p.query(`select id, account_id from business_profiles order by created_at limit 1`)).rows[0];
  const con = (await p.query(`insert into connections (account_id, provider, purpose, status) values ($1,'instagram','execute','connected') returning id`, [pr.account_id]).catch(async (e: Error) => { console.log("connection:", e.message); return p.query(`select id from connections where account_id=$1 limit 1`, [pr.account_id]); })).rows[0];
  await p.query(`insert into social_accounts (connection_id, account_id, profile_id, platform, service_account_id, account_key, service_profile_id, handle, areas) values ($1,$2,$3,'instagram','acc-1','key-1','prof-1','made.up','{"posting":"granted"}')`, [con.id, pr.account_id, pr.id]);
  const t = (await p.query(`insert into social_threads (account_id, profile_id, platform, kind, service_account_id, service_id) values ($1,$2,'instagram','comment','acc-1','c-1') returning id`, [pr.account_id, pr.id])).rows[0];
  await p.query(`insert into social_messages (thread_id, profile_id, platform, service_id, direction, words, sent_at) values ($1,$2,'instagram','m-1','in','Is the blue one back?', now())`, [t.id, pr.id]);
  const posted = await p.query(`update support_tickets set social_thread_id=$1 where id=(select id from support_tickets where profile_id=$2 limit 1)`, [t.id, pr.id]).catch((e: Error) => ({ rowCount: e.message }));
  console.log("rows in 0150's tables: account 1, thread 1, message 1, ticket", posted.rowCount);
  await p.end();
}
async function count() {
  const p = await pool();
  const { rows } = await p.query(`select tablename from pg_tables where schemaname='public' order by 1`);
  let all = 0;
  for (const { tablename: n } of rows) { const r = (await p.query(`select count(*)::int n, md5(coalesce(string_agg(t::text, '|' order by t::text), '')) h from "${n}" t`)).rows[0]; all += r.n; console.log(n, r.n, r.h); }
  const m = (await p.query(`select count(*)::int n from drizzle.__drizzle_migrations`)).rows[0];
  console.log("migrations", m.n); console.log("rows in all", all); await p.end();
}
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
  fs.writeFileSync(".look/item.txt", row!.id); console.log("item", row!.id); process.exit(0);
}

/* The store: what @vercel/blob 2.8.2 and the editor ask of it, with the store's own rules (a token for one path, type and size; nothing written over; parts of 5 MB or more). */
async function store() {
  const dir = "/tmp/store"; fs.mkdirSync(dir, { recursive: true });
  const kept = new Map<string, { file: string; size: number; type: string; at: string }>(), ups = new Map<string, { pathname: string; type: string; parts: Map<number, string>; most: number }>();
  const tally: Record<string, number> = {}; const add = (k: string, n = 1) => (tally[k] = (tally[k] || 0) + n);
  let port = 3000, no = 0;
  const safe = (p: string) => path.join(dir, Buffer.from(p).toString("base64url").slice(-120));
  const head = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "PUT,OPTIONS,POST,DELETE", "Access-Control-Max-Age": "86400", "Access-Control-Allow-Headers": "authorization,content-type,x-api-version,x-mpu-action,x-mpu-key,x-mpu-upload-id,x-mpu-part-number,x-content-type,x-proxy-through-alternative-api,x-api-blob-request-id,x-api-blob-request-attempt,x-content-length,x-vercel-blob-access,x-vercel-blob-store-kind,x-vercel-blob-store-id,x-vercel-blob-team-id,x-if-match" };
  const say = (res: http.ServerResponse, status: number, body: unknown) => { if (status >= 400) console.log("store says", status, JSON.stringify(body)); res.writeHead(status, { ...head, "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const bad = (res: http.ServerResponse, status: number, code: string, message: string) => say(res, status, { error: { code, message } });
  const toFile = (req: http.IncomingMessage, file: string) => new Promise<number>((ok, err) => { let n = 0; const w = fs.createWriteStream(file); req.on("data", (d: Buffer) => (n += d.length)); req.pipe(w).on("finish", () => ok(n)).on("error", err); req.on("error", err); });
  const leave = (req: http.IncomingMessage, pathname: string) => {
    const t = String(req.headers.authorization || "").replace("Bearer ", ""), type = String(req.headers["x-content-type"] || "");
    if (t.startsWith("vercel_blob_rw_teststore_")) return { who: "server", most: 5e12, type };
    if (!t.startsWith("vercel_blob_client_teststore_")) return null;
    const [, payload] = Buffer.from(t.slice("vercel_blob_client_teststore_".length), "base64").toString().split(".");
    const p = JSON.parse(Buffer.from(payload!, "base64").toString());
    if (p.pathname !== pathname || p.validUntil < Date.now() || !p.allowedContentTypes.includes(type)) return null;
    if (req.headers["x-vercel-blob-store-id"] !== "teststore") return null;
    return { who: "browser", most: p.maximumSizeInBytes as number, type };
  };
  const done = (pathname: string, file: string, size: number, type: string) => { kept.set(pathname, { file, size, type, at: new Date().toISOString() }); return { url: `${STORE}/${pathname}`, downloadUrl: `${STORE}/${pathname}?download=1`, pathname, contentType: type, contentDisposition: "inline", etag: `"${size}"` }; };
  const api = async (req: http.IncomingMessage, res: http.ServerResponse, u: URL) => {
    if (req.method === "OPTIONS") { res.writeHead(200, head); return res.end(); }
    if (u.pathname === "/__port") { port = Number(u.searchParams.get("to")); return say(res, 200, { port }); }
    if (u.pathname === "/__tally") return say(res, 200, { tally, held: [...kept].map(([k, v]) => [k.replace(/[0-9a-f-]{36}/g, "*").replace(/[0-9a-f]{32}/, "~"), v.size, v.type]) });
    const at = u.pathname.replace("/api/blob", "").replace(/\/$/, ""), pathname = u.searchParams.get("pathname") || "";
    if (req.method === "PUT" && at === "") {
      const l = leave(req, pathname); if (!l) return bad(res, 403, "forbidden", "no leave for this");
      if (kept.has(pathname)) return bad(res, 400, "bad_request", "This blob already exists");
      add(`${l.who} uploads`); const f = safe(pathname), n = await toFile(req, f);
      if (n > l.most) return bad(res, 400, "bad_request", "too large"); add(`${l.who} bytes in`, n);
      return say(res, 200, done(pathname, f, n, l.type));
    }
    if (req.method === "POST" && at === "/mpu") {
      const l = leave(req, pathname), what = req.headers["x-mpu-action"]; if (!l) return bad(res, 403, "forbidden", "no leave for this");
      add(`${l.who} uploads`);
      if (what === "create") { const id = `up${++no}`; ups.set(id, { pathname, type: l.type, parts: new Map(), most: l.most }); return say(res, 200, { key: pathname, uploadId: id }); }
      const up = ups.get(String(req.headers["x-mpu-upload-id"])); if (!up || decodeURIComponent(String(req.headers["x-mpu-key"])) !== pathname) return bad(res, 400, "bad_request", "no such upload");
      if (what === "upload") { const k = Number(req.headers["x-mpu-part-number"]), f = `${safe(pathname)}.${k}`, n = await toFile(req, f); up.parts.set(k, f); add(`${l.who} bytes in`, n); return say(res, 200, { etag: `"p${k}"` }); }
      let s = ""; for await (const d of req) s += d; const list = JSON.parse(s) as { etag: string; partNumber: number }[];
      const f = safe(pathname); fs.writeFileSync(f, ""); let n = 0;
      for (const [k, q] of list.entries()) { const b = fs.readFileSync(up.parts.get(q.partNumber)!); if (k < list.length - 1 && b.length < 5 * 1024 * 1024) return bad(res, 400, "bad_request", "part too small"); fs.appendFileSync(f, b); n += b.length; fs.rmSync(up.parts.get(q.partNumber)!); }
      if (n > up.most) return bad(res, 400, "bad_request", "too large");
      return say(res, 200, done(pathname, f, n, up.type));
    }
    if (!String(req.headers.authorization).startsWith("Bearer vercel_blob_rw_teststore_")) return bad(res, 403, "forbidden", "no leave for this");
    if (req.method === "GET" && u.searchParams.has("url")) { add("asked what landed"); const p = u.searchParams.get("url")!.replace(`${STORE}/`, ""), k = kept.get(p); return k ? say(res, 200, { ...done(p, k.file, k.size, k.type), size: k.size, uploadedAt: k.at, cacheControl: "public, max-age=2592000" }) : bad(res, 404, "not_found", "The requested blob does not exist"); }
    if (req.method === "POST" && at === "/delete") { let s = ""; for await (const d of req) s += d; for (const x of JSON.parse(s).urls as string[]) { const p = x.replace(`${STORE}/`, ""), k = kept.get(p); add(k ? "deleted" : "deleted, was gone"); if (k) fs.rmSync(k.file); kept.delete(p); } return say(res, 200, null); }
    return bad(res, 400, "bad_request", `unknown: ${req.method} ${u}`);
  };
  const read = (req: http.IncomingMessage, res: http.ServerResponse, u: URL) => {
    const k = kept.get(decodeURIComponent(u.pathname.slice(1))), who = req.headers.origin || req.headers["sec-fetch-site"] ? "browser" : "server";
    if (req.method === "OPTIONS") { res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type" }); return res.end(); }
    if (!k) { res.writeHead(404, { "Access-Control-Allow-Origin": "*" }); return res.end(); }
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || "")), a = m ? Number(m[1]) : 0, z = m && m[2] ? Math.min(Number(m[2]), k.size - 1) : k.size - 1;
    add(`${who} downloads`); res.writeHead(m ? 206 : 200, { "Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=2592000", "Content-Type": k.type, "Content-Length": z - a + 1, ...(m ? { "Content-Range": `bytes ${a}-${z}/${k.size}` } : {}) });
    const s = fs.createReadStream(k.file, { start: a, end: z }); s.on("data", (d) => add(`${who} bytes out`, d.length)); res.on("close", () => s.destroy()); s.pipe(res);
  };
  /* The app, with the body limits a function has on Vercel: 4.5 MB in, 4.5 MB out. */
  const app = (req: http.IncomingMessage, res: http.ServerResponse) => {
    const made1 = /^\/(api|studio\/editor)\b/.test(req.url!), most = 4.5e6;
    if (made1 && Number(req.headers["content-length"] || 0) > most) { console.log("413 in", req.url); res.writeHead(413); return res.end("FUNCTION_PAYLOAD_TOO_LARGE"); }
    const up = http.request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers: { ...req.headers, "x-forwarded-proto": "https", "x-forwarded-host": req.headers.host! } }, (r) => { let n = 0; res.writeHead(r.statusCode!, r.headers); r.on("data", (d: Buffer) => { n += d.length; if (made1 && n > most) { console.log("OVER 4.5 MB OUT", req.url); } }); r.pipe(res); });
    up.on("error", (e) => { console.log("app", e.message); res.writeHead(502); res.end(); }); req.pipe(up);
  };
  https.createServer({ key: fs.readFileSync(".look/key.pem"), cert: fs.readFileSync(".look/cert.pem") }, (req, res) => {
    const host = String(req.headers.host), u = new URL(req.url!, `https://${host}`);
    if (host === "vercel.com") void api(req, res, u).catch((e) => { console.log("store broke", e); bad(res, 500, "unknown", String(e)); });
    else if (host.startsWith("teststore.")) read(req, res, u); else app(req, res);
  }).listen(8443, () => console.log("store and app at 443"));
}

async function drive() {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  const p = (await import("puppeteer-core" as string)).default; const db = await pool();
  fs.mkdirSync(OUT, { recursive: true });
  const rep: string[] = [];
  const say = (...a: unknown[]) => { const s = a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ").slice(0, 1600); rep.push(s); console.log(s); fs.writeFileSync(`${OUT}/report.txt`, rep.join("\n")); };
  const link = (fs.readFileSync("link.txt", "utf8").match(/https?:\/\/\S+/) || [])[0]!;
  const b = await p.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox", "--hide-scrollbars", "--ignore-certificate-errors", "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"], protocolTimeout: 400000 });
  const c = await b.createBrowserContext();
  const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let down: Record<string, [number, number]> = {};
  const page = async (w: number, h: number) => {
    const t = await c.newPage(); await t.setViewport({ width: w, height: h, isMobile: w < 700, hasTouch: w < 900 });
    await t.evaluateOnNewDocument(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`POLICY ${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`)));
    t.on("pageerror", (e: Error) => say("  PAGE ERROR", String(e.stack ?? e).slice(0, 400)));
    t.on("console", (m: { type(): string; text(): string }) => (["error", "warn"].includes(m.type()) || /POLICY/.test(m.text())) && say("  console", m.text().slice(0, 300)));
    const d = await t.createCDPSession(); await d.send("Network.enable"); const at = new Map<string, string>();
    d.on("Network.responseReceived", (e: { requestId: string; response: { url: string; status: number; fromDiskCache: boolean } }) => { const u = new URL(e.response.url); at.set(e.requestId, u.protocol === "blob:" || u.protocol === "data:" ? "" : u.host.startsWith("teststore") ? "store" : u.host === "vercel.com" ? "sending" : /^\/clip-editor/.test(u.pathname) ? "editor files" : u.pathname.startsWith("/api") ? "api" : u.pathname.startsWith("/studio/editor") ? "page" : "other"); });
    d.on("Network.loadingFinished", (e: { requestId: string; encodedDataLength: number }) => { const k = at.get(e.requestId); if (k) { const q = (down[k] ||= [0, 0]); q[0]++; q[1] += e.encodedDataLength; } });
    return t;
  };
  const shot = (t: { screenshot(o: object): Promise<unknown> }, name: string) => t.screenshot({ path: `${OUT}/${name}.webp`, type: "webp", quality: 72 });
  const press = async (t: { evaluate(f: (s: string) => boolean, s: string): Promise<boolean> }, label: string) => { const ok = await t.evaluate((s) => { const e = [...document.querySelectorAll<HTMLElement>("button,a,summary")].find((x) => x.checkVisibility() && (x.textContent!.trim() === s || x.getAttribute("aria-label") === s)); e?.click(); return Boolean(e); }, label); if (!ok) say("  NO BUTTON", label); return ok; };
  const step = async (name: string, f: () => Promise<unknown>) => { const t0 = Date.now(); try { const r = await f(); say(name, `ok ${((Date.now() - t0) / 1000).toFixed(1)}s`, r === undefined ? "" : (r as string)); } catch (e) { say(name, "FAILED", String((e as Error).stack ?? e).slice(0, 600)); } };
  const tally = async () => (await (await fetch("https://vercel.com/__tally")).json()) as { tally: Record<string, number>; held: unknown[] };
  const month = async () => JSON.stringify((await db.query("select * from clip_store_months")).rows);
  const item = fs.readFileSync(".look/item.txt", "utf8").trim();
  const files = (...n: string[]) => n.map((f) => path.resolve(".look/clips", f));

  await step("signed in", async () => { const t = await page(1440, 900); await t.goto(link, { waitUntil: "networkidle2", timeout: 90000 }).catch((e: Error) => say("link", e.message));
    for (let k = 0; k < 6 && /login|verify|auth/.test(t.url()); k++) { await rest(2500); await t.evaluate(() => { const e = [...document.querySelectorAll<HTMLElement>("main button,form button,main a,label")]; (e.find((x) => /Fernhill/.test(x.textContent!)) ?? e.find((x) => x.tagName === "BUTTON"))?.click(); }).catch(() => {}); await rest(4000); } const u = t.url(); await t.close(); return u; });
  const t = await page(1440, 900); let href = "";
  await step("opens from the filming list", async () => { await t.goto(`${SITE}/content?item=${item}&focus=ct-open`, { waitUntil: "networkidle2", timeout: 120000 }); await rest(2500); down = {}; await press(t, "Edit in the clip editor"); await t.waitForFunction("window.READY", { timeout: 90000 }); href = t.url(); await rest(1500); await shot(t, "01-empty"); return `first opening: ${JSON.stringify(down)}`; });
  if (!href) { await b.close(); process.exit(1); }
  await step("its headers", async () => { const r = await t.evaluate(async () => { const a = await fetch(location.href), f = await fetch("/clip-editor/core.js"); return [a.headers.get("content-security-policy"), a.headers.get("permissions-policy"), a.headers.get("cache-control"), a.headers.get("x-frame-options"), "FILE", f.headers.get("cache-control"), f.headers.get("etag"), f.headers.get("content-encoding")].join(" | "); }); return r; });
  await step("clips go up", async () => { const input = (await t.$("#file"))!; await input.uploadFile(...files("one.mp4", "photo.jpg", "song.mp3")); await rest(700); await shot(t, "02-sending");
    await t.waitForFunction("media.length===3 && media.every(m=>m.status==='ready'&&!m.up&&m.url)", { timeout: 200000 }); await rest(5000); await shot(t, "03-ready"); return `${JSON.stringify((await tally()).tally)} counted ${await month()}`; });
  await step("a 4K clip in parts", async () => { const input = (await t.$("#file"))!; await input.uploadFile(...files("big.mp4")); await t.waitForFunction("media.length===4 && media.every(m=>!m.up)", { timeout: 200000 }); say("  sent", `${fs.statSync(files("big.mp4")[0]!).size} bytes`); await shot(t, "04-reading"); await t.waitForFunction("media.every(m=>m.status==='ready'||m.status==='failed')", { timeout: 380000 }); await rest(5000); await shot(t, "05-big");
    return `${await t.evaluate("JSON.stringify(media.map(m=>[m.name,m.status,m.dur,m.w,m.h,m.why]))")} ${JSON.stringify((await tally()).tally)} counted ${await month()}`; });
  await step("a recording", async () => { await t.evaluate(`void record("camera")`); await t.waitForFunction("Rec.on", { timeout: 20000 }); await rest(4000); await t.evaluate("Rec.on.stop()"); await t.waitForFunction("media.length===5 && media.every(m=>m.status==='ready'&&!m.up)", { timeout: 120000 }); await t.evaluate(`run("media.remove",{src:media.find(m=>m.bin==="Recorded").id})`); });
  await step("edit and save", async () => { await press(t, "Put them all in, in order"); await rest(1500); await t.evaluate(`run("item.add",{src:media.find(m=>m.kind==="audio").id,at:0}); run("text.add",{text:"The kiln is open",at:0.2,dur:2.2}); seek(1)`); await rest(3000); await shot(t, "06-edit"); await t.waitForFunction("Store.state==='saved'", { timeout: 30000 }); return t.evaluate("Store.state+' version '+Store.version+' length '+length()"); });
  await step("opened again", async () => { const was = await tally(); down = {}; await t.reload({ waitUntil: "load" }); await t.waitForFunction("window.READY", { timeout: 60000 }); await rest(6000); await shot(t, "07-again"); const now = await tally(); return `browser took ${JSON.stringify(down)}; from the store ${(now.tally["browser bytes out"] || 0) - (was.tally["browser bytes out"] || 0)} bytes`; });
  await step("the sound worker and a blur", async () => { await t.evaluate(`run("play.toggle")`).catch((e: Error) => say("  play", e.message)); await rest(2500); await t.evaluate(`run("play.toggle")`).catch(() => {}); return t.evaluate("String(now)").catch(() => ""); });
  await step("export", async () => { await press(t, "Export"); await rest(2500); await shot(t, "08-export"); await t.evaluate(`run("export.add",{}); run("export.start",{})`); await t.waitForFunction("EX.jobs.length && EX.jobs.every(j=>j.state!=='working'&&j.state!=='waiting')", { timeout: 380000 }); await rest(800); await shot(t, "09-made"); return t.evaluate("JSON.stringify(EX.jobs.map(j=>[j.state,j.err,j.warn,j.files&&j.files.map(f=>[f.name,f.size])]))"); });
  await step("use in ScaleX", async () => { await press(t, "Use in ScaleX"); await t.waitForFunction("EX.jobs.some(j=>j.used||j.useNo)", { timeout: 200000 }); await rest(800); await shot(t, "10-used"); return t.evaluate("JSON.stringify(EX.jobs.map(j=>[j.used,j.useNo]))"); });
  await step("the post", async () => { const to = (await t.evaluate("EX.jobs.find(j=>j.used).used.href")) as string, s = await page(1440, 900); await s.goto(SITE + to, { waitUntil: "networkidle2", timeout: 120000 }); await rest(3000); const e = await s.$(".ct-editor"); await e?.evaluate((x: Element) => x.scrollIntoView({ block: "center" })); await rest(800); await shot(s, "11-post"); await s.close(); return to; });
  await step("the daily round", async () => { const no = await fetch(`${SITE}/api/cron/render-footage`), r = await fetch(`${SITE}/api/cron/render-footage`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }); return `without the key ${no.status}; ${r.status} ${await r.text()}`; });
  await step("what the store holds", async () => { const q = await tally(); return `${JSON.stringify(q)} counted ${await month()} to go ${JSON.stringify((await db.query("select count(*)::int n, min(purge_after) from clip_removals")).rows)}`; });
  for (const [n, port] of [["no store", 3001], ["the month is full", 3002]] as const)
    await step(n, async () => { await fetch(`https://vercel.com/__port?to=${port}`); const s = await page(1440, 900); await s.goto(SITE + "/studio", { waitUntil: "networkidle2", timeout: 90000 }); const id = await s.evaluate(async () => (await (await fetch("/api/clips", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json()).href); await s.goto(SITE + id, { waitUntil: "load" }); await s.waitForFunction("window.READY", { timeout: 60000 }); await rest(1200); await shot(s, `12-${port}-before`); await (await s.$("#file"))!.uploadFile(...files("one.mp4")); await rest(6000); await shot(s, `12-${port}-after`); const r = await s.evaluate("JSON.stringify([Store.limits.upload,Store.limits.month_full,media.map(m=>[m.name,m.up&&m.up.no,m.why,m.status]),document.getElementById('note').textContent,document.getElementById('saved').textContent])"); await s.close(); return r; });
  await fetch("https://vercel.com/__port?to=3000");
  await step("in Hungarian", async () => { await c.setCookie({ name: "syb_lang", value: "hu-HU", domain: "scalex.test", path: "/" }); const s = await page(1440, 900); down = {}; await s.goto(href, { waitUntil: "load", timeout: 90000 }); await s.waitForFunction("window.READY", { timeout: 60000 }); await rest(4000); await shot(s, "13-hungarian"); await s.close(); return JSON.stringify(down); });
  await step("gone with the business's project", async () => { const id = href.split("/").pop()!; const s = await page(1440, 900); await s.goto(SITE + "/studio", { waitUntil: "load" }); const r = await s.evaluate(async (i: string) => (await fetch(`/api/clips/${i}`, { method: "DELETE" })).status, id); await rest(6000); const left = (await tally()).held; const lines = (await db.query("select pathname, purge_after > now() as waits from clip_removals")).rows as { pathname: string; waits: boolean }[]; return `${r}; still held ${JSON.stringify(left)}; waiting to go ${lines.filter((l) => l.waits).length}, due ${lines.filter((l) => !l.waits).length}`; });
  await b.close(); await db.end();
}
void made;
const mode = { drive, seed, store, social, count }[process.argv[2] as "drive"];
mode().catch((e: unknown) => { console.error(e); process.exit(1); });
