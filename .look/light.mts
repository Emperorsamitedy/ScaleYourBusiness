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

// 2. sizes
const weigh = async (path: string, lang: string, cookie = "") => {
  const r = await fetch(B + path, { redirect: "manual", headers: { cookie: [`syb_lang=${lang}`, cookie].filter(Boolean).join("; "), host: "app.localhost:3361" } });
  const h = Buffer.from(await r.arrayBuffer());
  return `${r.status} raw ${h.length} gz ${zlib.gzipSync(h).length} br ${zlib.brotliCompressSync(h, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }).length}`;
};
for (const lang of ["en", "de-DE", "ru-RU"]) for (const path of ["/", "/login", "/signup", "/intake", "/pricing", "/idea", "/check"]) await step(path, async () => say(`size ${lang} ${path} ${await weigh(path, lang)}`));
await step("none", async () => { const r = await fetch(B + "/intake"); const h = Buffer.from(await r.arrayBuffer()); say(`size first-step /intake raw ${h.length} gz ${zlib.gzipSync(h).length}`); });
for (const path of ["/start", "/grow", "/home", "/chat", "/connections", "/studio"]) await step(path, async () => say(`size en ${path} ${await weigh(path, "en", jar)}`));
await step("words", async () => { for (const of of ["later", "all"]) say(`size /api/words?of=${of} ${await weigh("/api/words?of=" + of, "en", jar)}`); });

// 3. chosen before the page works
const held = async (path: string, act: (t: any) => Promise<void>, then: (t: any, errs: string[]) => Promise<void>) => {
  const x = await b.createBrowserContext(); const t = await x.newPage(); const errs = errsOf(t);
  await t.setViewport({ width: 1211, height: 860 }); await t.setRequestInterception(true);
  let open = false; const queue: any[] = [];
  t.on("request", (r: any) => { if (!open && r.resourceType() === "script") queue.push(r); else r.continue().catch(() => {}); });
  await t.goto(B + path, { waitUntil: "domcontentloaded", timeout: 45000 }).catch((e: any) => say("held goto " + e.message));
  await wait(800); await act(t); open = true; for (const r of queue) r.continue().catch(() => {});
  await wait(4500); await then(t, errs); await x.close();
};
await step("held intake", () => held("/intake", async (t) => {
  await t.select("select.lp-select", "HUF"); await t.evaluate(() => (document.querySelector('input[type=radio][value="de-DE"]') as HTMLInputElement).click());
}, async (t, errs) => {
  const s = await t.evaluate(() => ({ cur: (document.querySelector("select.lp-select") as HTMLSelectElement).value, lang: (document.querySelector("input[type=radio]:checked") as HTMLInputElement)?.value, off: (document.querySelector("button.ax-primary") as HTMLButtonElement).disabled }));
  say(`held /intake shows ${s.cur} ${s.lang}, Continue ${s.off ? "OFF" : "on"}; errors ${errs.join(" / ") || "none"}`); await shot(t, "held-intake");
  if (!s.off) { await t.click("button.ax-primary"); await wait(5000); say("held /intake after Continue: lang " + await t.evaluate(() => document.documentElement.lang) + ", question " + await t.evaluate(() => document.querySelector(".ix-prompt")?.textContent?.slice(0, 60))); }
}));
await step("held login", () => held("/login", async (t) => { await t.evaluate(() => { (document.querySelector("#ax-email") as HTMLInputElement).focus(); }); await t.keyboard.type("someone@example.com"); }, async (t, errs) => {
  let body = "none"; t.on("request", (r: any) => { if (r.url().includes("/api/auth/login")) body = r.postData() ?? ""; });
  await t.click("form button.ax-primary"); await wait(1500); say(`held /login sends ${body}; errors ${errs.join(" / ") || "none"}`);
}));
await step("held idea", () => held("/idea", async (t) => { await t.evaluate(() => { const s = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.value === "HU"))!; s.value = "HU"; }); }, async (t, errs) => {
  say(`held /idea money ${await t.evaluate(() => document.querySelector(".idea-unit")?.textContent)}; errors ${errs.join(" / ") || "none"}`);
}));

// 4. the option tiles
const skipTo = async (t: any, lang: string) => { const skip = words(lang).intake.question?.skip ?? words(lang).intake.skip;
  for (let k = 0; k < 9; k++) { await t.waitForSelector(".ix-prompt", { timeout: 15000 }); await wait(900);
    if (await t.evaluate(() => document.querySelectorAll(".ix-opt-label").length > 12 && document.querySelectorAll(".fc").length + 1 > 0 && !!document.querySelector(".ix-opts.keyless, .ix-opts"))) { const has = await t.evaluate(() => document.querySelectorAll(".ix-opt").length); if (has < 60) return has; }
    const hit = await t.evaluate((w: string) => { const e = [...document.querySelectorAll<HTMLElement>(".ix-navlink")].find((x) => x.textContent?.trim().startsWith(w)); e?.click(); return !!e; }, skip); if (!hit) { await t.evaluate(() => (document.querySelectorAll<HTMLElement>(".ix-navlink")[0])?.click()); } await wait(1400); }
  return 0; };
const broken = (t: any) => t.evaluate(() => { const bad: string[] = []; let most = 0; for (const l of document.querySelectorAll(".ix-opt-label")) { const n = l.firstChild; if (!n) continue; const s = n.textContent ?? ""; for (const m of s.matchAll(/[^\s\-–—]+/g)) { if (/\p{Script=Han}/u.test(m[0])) continue; const r = document.createRange(); r.setStart(n, m.index!); r.setEnd(n, m.index! + m[0].length); const tops = new Set([...r.getClientRects()].map((q) => Math.round(q.top))); if (tops.size > 1) bad.push(m[0]); } } const o = document.querySelector(".ix-opts")!; const cs = getComputedStyle(o); most = cs.gridTemplateColumns.split(" ").length; return `${document.querySelectorAll(".ix-opt").length} tiles, ${most} across of ${Math.round(o.getBoundingClientRect().width)}px, tile ${cs.gridTemplateColumns.split(" ")[0]}, longest ${cs.getPropertyValue("--tile-word")}; cut: ${bad.join(" ") || "none"}; wider ${document.documentElement.scrollWidth > innerWidth}`; });
for (const lang of ["en", "de-DE", "hu-HU", "ru-RU", "fr-FR", "es-ES", "zh-Hans"]) await step("tiles " + lang, async () => {
  const x = await b.createBrowserContext(); await x.setCookie({ name: "syb_lang", value: lang, domain: "app.localhost", path: "/" } as any, { name: "syb_currency", value: "EUR", domain: "app.localhost", path: "/" } as any);
  const t = await x.newPage(); const errs = errsOf(t); await t.setViewport({ width: 1211, height: 860 }); await t.goto(B + "/intake", { waitUntil: "networkidle2", timeout: 45000 }); await wait(1500);
  const n = await skipTo(t, lang); say(`tiles ${lang} question "${await t.evaluate(() => document.querySelector(".ix-prompt")?.textContent?.slice(0, 50))}" ${n}`);
  for (const w of [1211, 1440, 1024, 768, 375, 320]) { await t.setViewport({ width: w, height: w < 700 ? 812 : 860, isMobile: w < 700, hasTouch: w < 700 }); await wait(700); say(`tiles ${lang} ${w}: ${await broken(t)}`); if ((w === 1211 || w === 375) && /^(en|de|ru|hu)/.test(lang)) await shot(t, `intake-${lang}-${w}`); }
  if (errs.length) say(`tiles ${lang} ERR ${errs.slice(0, 3).join(" / ")}`);
  // How wide the words of every list really are, against what the tiles allow for.
  const r = await import("../components/intake/record"); const est = (r as any).longestWordEm; if (est) { const voc = lang === "en" ? [] : Object.values(JSON.parse(fs.readFileSync(`specs/question-bank-v1.${lang}.json`, "utf8")).vocabularies).flatMap((v: any) => Object.values(v)).filter((v) => typeof v === "string") as string[];
    const all = [...new Set(voc.flatMap((v) => v.split(/\s+|(?<=[-–—])/)))].filter((w) => w.length > 5 && !/\p{Script=Han}/u.test(w)); const real = await t.evaluate((ws: string[]) => { const g = document.createElement("canvas").getContext("2d")!; const cs = getComputedStyle(document.querySelector(".ix-opt-label")!); g.font = `${cs.fontWeight} 16px ${cs.fontFamily}`; return ws.map((w) => g.measureText(w).width / 16); }, all);
    const q = all.map((w, i) => [w, real[i]! / est([w])] as const).sort((a, b) => b[1] - a[1]); if (q.length) say(`words ${lang} ${q.length}: nearest to too wide ${q.slice(0, 4).map(([w, v]) => `${w} ${v.toFixed(2)}`).join(", ")}; middle ${q[q.length >> 1]![1].toFixed(2)}`); }
  await x.close();
});

// 5. /login as a visitor
for (const lang of ["en", "de-DE"]) for (const w of [1440, 375]) await step("login", async () => { const x = await b.createBrowserContext(); await x.setCookie({ name: "syb_lang", value: lang, domain: "app.localhost", path: "/" } as any); const t = await x.newPage(); const errs = errsOf(t); await t.setViewport({ width: w, height: w < 700 ? 812 : 900, isMobile: w < 700, hasTouch: w < 700 }); await t.goto(B + "/login", { waitUntil: "networkidle2" }); await wait(1200); await shot(t, `login-${lang}-${w}`); say(`login ${lang} ${w} ${errs.join(" / ") || "no errors"}`); await x.close(); });

// 6. visitor moves between pages inside the app, no reload
await step("visitor moves", async () => { const x = await b.createBrowserContext(); await x.setCookie({ name: "syb_lang", value: "en", domain: "app.localhost", path: "/" } as any); const t = await x.newPage(); const errs = errsOf(t); await t.setViewport({ width: 1211, height: 860 }); await t.goto(B + "/", { waitUntil: "networkidle2" }); await t.evaluate(() => { (window as any).same = 1; });
  const go = async (path: string) => { await t.evaluate((q: string) => { const a = [...document.querySelectorAll<HTMLAnchorElement>("a")].find((e) => new URL(e.href).pathname === q); a?.click(); }, path); await wait(3000); say(`moves to ${new URL(t.url()).pathname} same ${await t.evaluate(() => (window as any).same === 1)} "${(await t.evaluate(() => (document.querySelector("main")?.innerText ?? "").replace(/\s+/g, " ").slice(0, 70)))}"`); };
  for (const q of ["/login", "/", "/pricing", "/", "/check"]) await go(q); say(`moves errors ${errs.join(" / ") || "none"}`);
  await t.goto(B + "/", { waitUntil: "networkidle2" }); await t.evaluate(() => document.querySelector<HTMLElement>('.lang-toggle button[lang="hu-HU"]')?.click()); await wait(5000); say(`front page to Hungarian: ${await t.evaluate(() => document.documentElement.lang + " " + document.querySelector("h1")?.textContent?.slice(0, 60))}`); await x.close(); });

// 7. every signed-in page in two languages: nothing missing, nothing shown as a key
const paths = ["/home", "/start", "/proposals", "/ladder", "/report", "/charts", "/watch", "/progress", "/cash", "/hours", "/team", "/patterns", "/payments", "/stock", "/blindspots", "/competitors", "/benchmarks", "/grow", "/plan", "/content", "/studio", "/growth", "/site", "/site/outside", "/simulate", "/customers", "/reviews", "/carts", "/pipeline", "/support", "/support/test", "/profile", "/connections", "/statement", "/history", "/mode", "/partner", "/billing", "/settings", "/settings/language", "/settings/team", "/settings/mandates", "/settings/data", "/chat", "/shadow", "/intake", "/intake/recon", "/idea", "/check", "/pricing", "/landing-v1"];
for (const lang of ["en", "hu-HU"]) { const q = [...paths]; await c.setCookie({ name: "syb_lang", value: lang, domain: "app.localhost", path: "/" } as any);
  const tops = Object.keys(words("en")).join("|"); const one = async () => { for (let path; (path = q.shift()); ) await step(path, async () => { const t = await c.newPage(); const errs = errsOf(t); let all = false; t.on("request", (r: any) => { if (r.url().includes("words?of=all")) all = true; }); await t.setViewport({ width: 1211, height: 860 }); await t.goto(B + path, { waitUntil: "networkidle2", timeout: 45000 }).catch(() => {}); await wait(700);
    await t.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
    const keys = await t.evaluate((re: string) => [...new Set((document.body.innerText + " " + [...document.querySelectorAll("[aria-label],[title],[placeholder]")].map((e) => `${e.getAttribute("aria-label") ?? ""} ${e.getAttribute("title") ?? ""} ${e.getAttribute("placeholder") ?? ""}`).join(" ")).match(new RegExp(`\\b(?:${re})\\.[a-z][A-Za-z_]+(?:\\.[A-Za-z_]+)*\\b`, "g")) ?? [])].slice(0, 5), tops);
    const miss = errs.filter((e) => /MISSING|INSUFFICIENT|INVALID|Hydration|hydrat|#4[12]/i.test(e)); say(`page ${lang} ${path} -> ${new URL(t.url()).pathname} ${miss.length || all || keys.length ? `BAD ${all ? "asked for all; " : ""}${keys.join(" ")} ${miss.slice(0, 2).join(" / ")}` : "ok"}${errs.length && !miss.length ? " (other: " + errs[0]!.slice(0, 90) + ")" : ""}`); await t.close(); }); };
  await Promise.all([one(), one()]); }

// 8. inside the frame: move by links, open Lex, a note, the language, the name
await step("frame", async () => { await c.setCookie({ name: "syb_lang", value: "en", domain: "app.localhost", path: "/" } as any); const t = await c.newPage(); const errs = errsOf(t); const asked: string[] = []; t.on("request", (r: any) => { if (r.url().includes("/api/words")) asked.push(r.url().split("?")[1]); });
  await t.setViewport({ width: 1440, height: 900 }); await t.goto(B + "/home", { waitUntil: "networkidle2" }); await t.evaluate(() => { (window as any).same = 1; });
  for (const path of ["/grow", "/content", "/profile", "/connections", "/proposals", "/report", "/home"]) { await t.evaluate((q: string) => document.querySelector<HTMLElement>(`a[href="${q}"]`)?.click(), path); await wait(3500); say(`frame to ${new URL(t.url()).pathname} same ${await t.evaluate(() => (window as any).same === 1)} "${await t.evaluate(() => (document.querySelector(".app-main h1,.app-main h2") as HTMLElement)?.innerText?.slice(0, 50))}"`); }
  await t.click(".sx-fab"); await wait(2500); say(`frame Lex open: ${await t.evaluate(() => (document.querySelector(".lx-pop") as HTMLElement)?.innerText?.replace(/\s+/g, " ").slice(0, 120) + " | box " + (document.querySelector("#lex-ask") as HTMLElement)?.getAttribute("aria-label"))}`); await shot(t, "frame-lex", false);
  await t.evaluate(() => document.querySelector<HTMLElement>('.lang-toggle button[lang="hu-HU"]')?.click()); await wait(5000); say(`frame Lex in Hungarian: ${await t.evaluate(() => document.documentElement.lang + " " + (document.querySelector(".sx-place") as HTMLElement)?.innerText + " | " + (document.querySelector("#lex-ask") as HTMLElement)?.getAttribute("aria-label") + " | " + (document.querySelector(".lx-pop") as HTMLElement)?.innerText?.replace(/\s+/g, " ").slice(0, 100))}`); await shot(t, "frame-lex-hu", false);
  say(`frame asked ${asked.join(", ")}; errors ${errs.filter((e) => !/404|401/.test(e)).slice(0, 4).join(" / ") || "none"}`);
  await t.evaluate(() => document.querySelector<HTMLElement>('.lang-toggle button[lang="en"]')?.click()); await wait(4000); await t.evaluate(() => document.querySelector<HTMLElement>(".sx-note")?.click()); await wait(1500); say(`frame note: ${await t.evaluate(() => (document.querySelector(".ui-sheet") as HTMLElement)?.innerText?.replace(/\s+/g, " ").slice(0, 120))}`);
  const put = await t.evaluate(async () => (await fetch("/api/assistant", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Nova" }) })).status); await t.goto(B + "/home", { waitUntil: "networkidle2" }); await wait(1500); await t.click(".sx-fab").catch(() => {}); await wait(2000); say(`frame named (${put}): button "${await t.evaluate(() => document.querySelector(".sx-fab")?.getAttribute("aria-label"))}", Lex's own: ${await t.evaluate(() => (document.querySelector(".lx-pop h2") as HTMLElement)?.textContent)}`);
  await t.evaluate(async () => { await fetch("/api/assistant", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "" }) }); });
  // The server cannot be reached for the words: Lex says so and can be asked again.
  await t.setRequestInterception(true); let down = true; t.on("request", (r: any) => (down && r.url().includes("/api/words") ? r.abort() : r.continue()).catch(() => {})); await t.goto(B + "/home", { waitUntil: "networkidle2" }); await t.click(".sx-fab").catch(() => {}); await wait(1500); say(`frame words not reached: ${await t.evaluate(() => (document.querySelector(".lx-pop") as HTMLElement)?.innerText?.replace(/\s+/g, " "))}`); await shot(t, "frame-lex-down", false); down = false; await t.evaluate(() => document.querySelector<HTMLElement>(".lx-pop .retry-line button")?.click()); await wait(2500); say(`frame asked again: ${await t.evaluate(() => !!document.querySelector("#lex-ask"))}`);
  await t.close(); });
fs.writeFileSync(".look/out/report.txt", rep.join("\n")); await b.close();
