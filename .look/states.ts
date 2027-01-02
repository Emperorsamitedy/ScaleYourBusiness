// Pictures of the clip editor: `states.ts` puts a filming list in the demo shop; `states.ts drive` signs in, edits and photographs.
import fs from "node:fs";
import path from "node:path";

const OUT = ".look/out";
async function seed() {
  const { and, eq } = await import("drizzle-orm");
  const { db } = await import("../db");
  const {
    businessProfiles,
    connections,
    contentItems,
    fieldRecords,
    modeDecisions,
  } = await import("../db/schema");
  const { createProposal } = await import("../lib/proposals/service");
  const [field] = await db
    .select()
    .from(fieldRecords)
    .where(eq(fieldRecords.value, "Fernhill Ceramics" as never))
    .limit(1)
    .catch(() => []);
  const profiles = await db.select().from(businessProfiles);
  const measured = await db
    .select()
    .from(connections)
    .where(
      and(
        eq(connections.provider, "shopify"),
        eq(connections.purpose, "measure"),
      ),
    );
  const account_id =
    (field
      ? profiles.find((p) => p.id === field.profile_id)?.account_id
      : undefined) ?? measured[0]!.account_id;
  const profile_id = profiles.find((p) => p.account_id === account_id)!.id;
  await db
    .insert(modeDecisions)
    .values({
      profile_id,
      mode: "instant",
      watch_weeks: null,
      inputs: { reasons: ["pictures"] },
      reasoning: "pictures",
      confidence: "0.900",
      review_at: new Date(Date.now() + 42 * 86_400_000).toISOString(),
    });
  const plan = await createProposal({
    profile_id,
    module: "content",
    action: {
      kind: "content_publishing",
      summary: "A plan",
      detail: { items: [] },
    },
    scenario: {} as never,
    reversibility: {
      level: "easy",
      if_you_change_your_mind: "drafts are drafts",
    },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  const [row] = await db
    .insert(contentItems)
    .values({
      profile_id,
      proposal_id: plan.id,
      kind: "shot_list",
      channel_label: "instagram",
      scheduled_for: new Date(Date.now() + 3 * 86_400_000)
        .toISOString()
        .slice(0, 10),
      title: "Film for instagram: The kiln opens on Friday",
      body: "1. The kiln door, closed.\n2. The first mug out.\n3. Forty mugs on the table.",
      disclosure: "Shot list prepared with AI assistance.",
      provenance: {},
    })
    .returning();
  fs.writeFileSync(".look/item.txt", row!.id);
  console.log("item", row!.id);
  process.exit(0);
}

async function drive() {
  const p = (await import("puppeteer-core" as string)).default;
  fs.mkdirSync(OUT, { recursive: true });
  const rep: string[] = [];
  const say = (...a: unknown[]) => {
    const s = a
      .map((x) => (typeof x === "string" ? x : JSON.stringify(x)))
      .join(" ")
      .slice(0, 900);
    rep.push(s);
    console.log(s);
    fs.writeFileSync(`${OUT}/report.txt`, rep.join("\n"));
  };
  const site = "http://app.localhost:3361";
  const link = (fs.readFileSync("link.txt", "utf8").match(/https?:\/\/\S+/) ||
    [])[0]!;
  const b = await p.launch({
    executablePath: "/usr/bin/google-chrome",
    args: [
      "--no-sandbox",
      "--hide-scrollbars",
      "--autoplay-policy=no-user-gesture-required",
      "--enable-unsafe-swiftshader",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--unsafely-treat-insecure-origin-as-secure=http://app.localhost:3361",
    ],
    protocolTimeout: 240000,
  });
  const c = await b.createBrowserContext();
  const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const page = async (w: number, h: number, warn = false) => {
    const t = await c.newPage();
    await t.setViewport({
      width: w,
      height: h,
      isMobile: w < 700,
      hasTouch: w < 900 || h === 820,
    });
    if (!warn)
      await t.evaluateOnNewDocument(() => {
        try {
          sessionStorage.setItem("clip-lacks", "1");
        } catch {}
      });
    t.on("pageerror", (e: Error) =>
      say("  PAGE ERROR", String(e.stack ?? e).slice(0, 300)),
    );
    t.on(
      "console",
      (m: { type(): string; text(): string }) =>
        ["error", "warn"].includes(m.type()) &&
        say("  console", m.text().slice(0, 220)),
    );
    return t;
  };
  const shot = (
    t: { screenshot(o: object): Promise<unknown> },
    name: string,
    full = false,
  ) =>
    t.screenshot({
      path: `${OUT}/${name}.webp`,
      type: "webp",
      quality: 72,
      fullPage: full,
    });
  const press = async (
    t: { evaluate(f: (s: string) => boolean, s: string): Promise<boolean> },
    label: string,
  ) => {
    const ok = await t.evaluate((s) => {
      const e = [
        ...document.querySelectorAll<HTMLElement>("button,a,summary"),
      ].find(
        (x) =>
          x.checkVisibility() &&
          (x.textContent!.trim() === s || x.getAttribute("aria-label") === s),
      );
      e?.click();
      return Boolean(e);
    }, label);
    if (!ok) say("  NO BUTTON", label);
    return ok;
  };
  const step = async (name: string, f: () => Promise<unknown>) => {
    try {
      const r = await f();
      say(name, "ok", r === undefined ? "" : (r as string));
    } catch (e) {
      say(name, "FAILED", String((e as Error).stack ?? e).slice(0, 500));
    }
  };
  const item = fs.readFileSync(".look/item.txt", "utf8").trim();

  {
    const t = await page(1440, 900);
    const r = await t.goto(`${site}/studio/editor/${item}`, {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    say("signed out goes to", t.url(), r.status());
    await t.close();
  }
  {
    const t = await page(1440, 900);
    await t
      .goto(link, { waitUntil: "networkidle2", timeout: 90000 })
      .catch((e: Error) => say("link", e.message));
    for (let k = 0; k < 6 && /login|verify|auth/.test(t.url()); k++) {
      await rest(2500);
      await t
        .evaluate(() => {
          const e = [
            ...document.querySelectorAll<HTMLElement>(
              "main button,form button,main a,label",
            ),
          ];
          (
            e.find((x) => /Fernhill/.test(x.textContent!)) ??
            e.find((x) => x.tagName === "BUTTON")
          )?.click();
        })
        .catch(() => {});
      await rest(5000);
    }
    say("signed in at", t.url());
    await t.close();
  }
  const SIZES = (
    process.env.EDLOOK_SIZES ||
    "1920x1080,1440x900,1280x800,1180x820,1024x768,820x1180,390x844"
  )
    .split(",")
    .map((x) => x.split("x").map(Number) as [number, number]);
  const findings: Record<string, Record<string, string[]>> = {};
  // Runs in the page: everything that can be measured about what is on screen now.
  const AUDIT = `(() => {
    const out = [], W = innerWidth, H = innerHeight, dlg = document.querySelector("#dlg").open ? document.querySelector("#dlg") : null, menu = document.querySelector(".menu");
    const roots = dlg ? [dlg] : menu ? [menu] : [document.body];
    const name = (e) => (e.id ? "#" + e.id : e.tagName.toLowerCase() + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\\s+/).join(".") : "")) ;
    const where = (e) => { const p = e.parentElement; return (p && !e.id ? name(p) + ">" : "") + name(e); };
    const words = (e) => (e.getAttribute("aria-label") || e.innerText || e.value || "").trim().replace(/\\s+/g, " ").slice(0, 40);
    const lum = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
    const rgb = (s) => { const m = s.match(/[\\d.]+/g); return m ? [+m[0], +m[1], +m[2], m[3] == null ? 1 : +m[3]] : [0, 0, 0, 0]; };
    const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const back = (e) => { const L = []; for (let q = e; q; q = q.parentElement) { const s = getComputedStyle(q), c = rgb(s.backgroundColor); if (s.backgroundImage !== "none") return null; if (c[3]) L.push(c); if (c[3] === 1) break; } let c = [8, 16, 11, 1]; for (const x of L.reverse()) c = over(x, c); return c; };
    const box = (e) => e.getBoundingClientRect();
    const clip = (e) => { let r = { l: 0, t: 0, r: W, b: H }; for (let q = e.parentElement; q; q = q.parentElement) { const s = getComputedStyle(q); if (s.overflowX !== "visible" || s.overflowY !== "visible") { const b = box(q); r = { l: Math.max(r.l, b.left), t: Math.max(r.t, b.top), r: Math.min(r.r, b.right), b: Math.min(r.b, b.bottom) }; } if (s.position === "fixed") break; } return r; };
    const scrolls = (e, x) => { for (let q = e.parentElement; q; q = q.parentElement) { const s = getComputedStyle(q); if (/auto|scroll/.test(x ? s.overflowX : s.overflowY)) return true; if (s.position === "fixed") return false; } return false; };
    if (document.documentElement.scrollWidth > W) out.push(["page wider than screen", document.documentElement.scrollWidth + "/" + W]);
    const touch = matchMedia("(pointer: coarse)").matches;
    for (const root of roots) for (const e of [root, ...root.querySelectorAll("*")]) {
      if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest("svg") || e.tagName === "OPTION") continue;
      const r = box(e), s = getComputedStyle(e); if (!r.width || !r.height) continue;
      const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      const press = e.matches("button,a[href],input:not([type=file]),select,textarea,summary,[role=button],[role=slider],label.ck,label.pick");
      const c = clip(e), cut = { w: Math.min(r.right, c.r) - Math.max(r.left, c.l), h: Math.min(r.bottom, c.b) - Math.max(r.top, c.t) };
      if (text && e.scrollWidth > e.clientWidth + 1 && s.overflowX !== "visible" && e.clientWidth) out.push(["text cut", where(e) + " | " + words(e) + " | " + e.scrollWidth + ">" + e.clientWidth]);
      if (text && s.display !== "inline" && s.overflowX === "visible" && e.scrollWidth > e.clientWidth + 2) out.push(["text spills", where(e) + " | " + words(e) + " | " + e.scrollWidth + ">" + e.clientWidth]);
      if (text && e.scrollHeight > e.clientHeight + 3 && /hidden|clip/.test(s.overflowY)) out.push(["text cut below", where(e) + " | " + words(e)]);
      if (press && ((cut.w < r.width - 3 && !scrolls(e, true)) || (cut.h < r.height - 3 && !scrolls(e, false)))) out.push(["out of reach", where(e) + " | " + words(e) + " | " + [r.left, r.top, r.right, r.bottom].map(Math.round)]);
      if (press && !e.disabled && cut.w > 6 && cut.h > 6) { const x = (Math.max(r.left, c.l) + Math.min(r.right, c.r)) / 2, y = (Math.max(r.top, c.t) + Math.min(r.bottom, c.b)) / 2, hit = document.elementFromPoint(x, y); if (hit && hit !== e && !e.contains(hit) && !hit.contains(e) && !(hit.tagName === "LABEL" || hit.closest("label")?.contains(e))) out.push(["covered", where(e) + " | " + words(e) + " | by " + where(hit)]); }
      if (press && touch && (r.width < 39.5 || r.height < 39.5)) { const l = e.closest("label.ck,label.sl,label.pick"), lr = l && box(l), h = lr ? Math.max(lr.height, r.height) : r.height, w = lr ? Math.max(lr.width, r.width) : r.width; if (w < 39.5 || h < 39.5) out.push(["small", where(e).replace(/\\.(on|has|now)\\b/g, "") + " | " + Math.round(w) + "x" + Math.round(h) + " | " + words(e)]); }
      if (text && !e.closest(":disabled,[aria-disabled=true]") && cut.h > 2 && cut.w > 2) { const b = back(e); if (b) { let f = rgb(s.color), o = 1; for (let q = e; q; q = q.parentElement) o *= +getComputedStyle(q).opacity; f[3] *= o; const a = lum(over(f, b)), d = lum(b), k = (Math.max(a, d) + 0.05) / (Math.min(a, d) + 0.05), big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && +s.fontWeight >= 700); if (k < (big ? 3 : 4.5)) out.push(["weak text", where(e) + " | " + words(e) + " | " + k.toFixed(2)]); } }
      if (press && e.querySelector("svg") && !text && !e.innerText?.trim() && !e.disabled) { const b = back(e), g = e.querySelector("svg"); if (b && g) { let f = rgb(getComputedStyle(g).color); for (let q = g; q; q = q.parentElement) f[3] *= +getComputedStyle(q).opacity; const a = lum(over(f, b)), d = lum(b), k = (Math.max(a, d) + 0.05) / (Math.min(a, d) + 0.05); if (k < 3) out.push(["weak icon", where(e) + " | " + words(e) + " | " + k.toFixed(2)]); } }
      if (press && !words(e) && !e.title && !e.labels?.length && !e.closest("label")) out.push(["no name", where(e)]);
      if (parseFloat(s.fontSize) < 11 && text) out.push(["tiny text", where(e) + " | " + s.fontSize]);
    }
    for (const id of ["#left", "#right", "#sheet", "#deck", "#page"]) { const e = document.querySelector(id); if (e.checkVisibility() && !e.innerText.trim() && !e.querySelector("input")) out.push(["empty panel", id + " " + (e.dataset.panel || "")]); }
    return JSON.stringify(out);
  })()`;
  const sheets: Record<string, string[]> = {};
  const look = async (t: any, size: string, name: string) => {
    await rest(450);
    const file = `${OUT}/${size}-${name}.webp`;
    await t.screenshot({ path: file, type: "webp", quality: 78 });
    (sheets[size] ??= []).push(file);
    const L = JSON.parse(await t.evaluate(AUDIT)) as [string, string][];
    for (const [k, v] of L) {
      const q = ((findings[k] ??= {})[v] ??= []);
      const at = `${size}:${name}`;
      if (!q.includes(at)) q.push(at);
    }
    fs.writeFileSync(`${OUT}/findings.json`, JSON.stringify(findings));
  };
  let href = "";
  await step("project", async () => {
    const t = await page(1440, 900);
    await t.goto(`${site}/content?item=${item}&focus=ct-open`, {
      waitUntil: "networkidle2",
      timeout: 120000,
    });
    await rest(3000);
    await press(t, "Edit in the clip editor");
    await t.waitForFunction("window.READY", { timeout: 90000 });
    href = t.url();
    await rest(1000);
    await look(t, "1440", "00-empty");
    await t.close();
    for (const [w, h] of SIZES) {
      if (w === 1440) continue;
      const s = await page(w, h);
      await s.goto(href, { waitUntil: "load", timeout: 90000 });
      await s.waitForFunction("window.READY", { timeout: 60000 });
      await rest(900);
      await look(s, String(w), "00-empty");
      if (w === 390) {
        await press(s, "Clips");
        await look(s, String(w), "00-empty-clips");
      }
      await s.close();
    }
    const u = await page(1440, 900);
    await u.goto(href, { waitUntil: "load", timeout: 90000 });
    await u.waitForFunction("window.READY", { timeout: 60000 });
    const input = (await u.$("#file"))!;
    await input.uploadFile(
      ...["one.mp4", "two.mp4", "photo.jpg", "song.mp3"].map((f) =>
        path.resolve(".look/clips", f),
      ),
    );
    await rest(900);
    await look(u, "1440", "01-sending");
    await u.waitForFunction(
      "media.length===4 && media.every(m=>m.status==='ready'&&!m.up&&m.url)",
      { timeout: 180000 },
    );
    await rest(1500);
    await look(u, "1440", "02-clips-in");
    await u.evaluate(
      `ACT["all-in"](); run("item.add",{src:media.find(m=>m.kind==="audio").id,at:0}); run("text.add",{text:"The kiln is open",at:0.2,dur:2.2}); seek(1)`,
    );
    await rest(800);
    await u
      .evaluate(
        `(()=>{const c=S.items.find(i=>i.kind==="clip"); pick(c.id); run("fx.add",{type:Object.keys(FX)[0]}); run("shape.add",{shape:Object.keys(TXT_SHAPES)[0]}); run("item.adjust"); })()`,
      )
      .catch((e: Error) => say("  extra", e.message.slice(0, 200)));
    await rest(600);
    await u.waitForFunction("Store.state==='saved'", { timeout: 30000 });
    const k = await u.evaluate(
      `JSON.stringify([S.items.map(i=>i.kind), Object.values(PANELS).map(p=>[p.id,p.where])])`,
    );
    await u.close();
    return k;
  });
  await step("warning", async () => {
    for (const [w, h] of [
      [390, 844],
      [1280, 800],
    ] as const) {
      const t = await page(w, h, true);
      await t.goto(href, { waitUntil: "load", timeout: 90000 });
      await t.waitForFunction("window.READY", { timeout: 60000 });
      await rest(2500);
      await look(t, String(w), "00-warning");
      await t.close();
    }
  });
  const ESC = async (t: any) => {
    await t.keyboard.press("Escape");
    await t.evaluate(
      `document.querySelector("#dlg").open && document.querySelector("#dlg").close(); closeMenu()`,
    );
    await rest(120);
  };
  for (const [w, h] of SIZES)
    await step(`size ${w}`, async () => {
      const t = await page(w, h),
        z = String(w),
        L = (n: string) => look(t, z, n);
      await t.goto(href, { waitUntil: "load", timeout: 90000 });
      await t.waitForFunction("window.READY", { timeout: 60000 });
      await rest(2500);
      const at = async (n: string, js: string, ms = 0) => {
        try {
          await t.evaluate(`(async()=>{${js}})()`);
          if (ms) await rest(ms);
          await L(n);
        } catch (e) {
          say("  ", z, n, "FAILED", String((e as Error).message).slice(0, 200));
        }
      };
      const open = (id: string) =>
        `if (wide.matches) show("${id}"); else if (UI.sheet !== "${id}") show("${id}");`;
      await L("10-start");
      await at("11-clips", open("clips"), 800);
      for (const p of [
        "words",
        "stickers",
        "captions",
        "effects",
        "joins",
        "sounds",
        "looks",
      ])
        await at(
          `12-${p}`,
          `const p=Object.values(PANELS).find(p=>p.where==="left"&&(p.id==="${p}"||false)); if(!p) throw Error("no panel "+Object.keys(PANELS)); if (wide.matches) show(p.id); else if (UI.sheet!==p.id) show(p.id);`,
          1500,
        );
      say(
        "   shelf keeps its place",
        z,
        await t.evaluate(
          `(async()=>{const e=document.querySelector(innerWidth<=700?"#sheet .cats":wide.matches?"#left .cats":"#right .cats"); e.scrollLeft=9999; const was=e.scrollLeft; [...e.children].at(-1).click(); await new Promise(r=>setTimeout(r,300)); return was+" "+document.querySelector(innerWidth<=700?"#sheet .cats":wide.matches?"#left .cats":"#right .cats").scrollLeft})()`,
        ),
      );
      await at(
        "12b-none-found",
        `UI.shelf[Object.keys(UI.shelf).at(-1)].q="qqq"; changed()`,
      );
      await t.evaluate(
        `for (const s of Object.values(UI.shelf)) s.q=""; changed()`,
      );
      for (const k of ["clip", "text", "sound", "shape", "adjust"]) {
        await at(
          `13-set-${k}`,
          `const a=S.items.find(i=>i.kind==="${k}"); if(!a) throw Error("none"); pick(a.id); seek(a.at+0.3); ${open("set")}`,
          700,
        );
        if (w === 1440 || w === 390 || w === 820)
          for (let n = 1; n < 7; n++) {
            const more = await t.evaluate(
              `(()=>{const e=document.querySelector(innerWidth<=700?"#sheet":"#right"); const was=e.scrollTop; e.scrollTop+=e.clientHeight-40; return e.scrollTop>was+20})()`,
            );
            if (!more) break;
            await L(`13-set-${k}-${n}`);
          }
      }
      await at("14-set-none", `S.sel=[]; ${open("set")} changed()`);
      await at(
        "15-graph",
        `const a=S.items.find(i=>i.kind==="clip"); pick(a.id); S.lane="scale"; run("graph.point",{id:a.id,path:"scale"}); changed()`,
      );
      await t.evaluate(`S.lane=""; changed()`);
      await at("16-history", open("history"), 900);
      await t.evaluate(`if(!wide.matches){UI.sheet=null; changed()}`);
      for (const m of ["File", "Edit", "Clip", "View", "Help"]) {
        const ok = await t.evaluate(
          `(()=>{const b=document.querySelector('[data-menu="${m}"]'); if(!b.checkVisibility()) return false; b.click(); return true})()`,
        );
        if (!ok) {
          say("  ", z, "menus can't be seen");
          break;
        }
        await L(`20-menu-${m}`);
        await ESC(t);
      }
      await at("21-menu-guides", `document.querySelector("#guides").click()`);
      await ESC(t);
      await at(
        "22-menu-clip",
        `${open("clips")} await new Promise(r=>setTimeout(r,500)); document.querySelector('[data-act="clip-menu"]').click()`,
      );
      await ESC(t);
      await at(
        "23-menu-here",
        `if(!wide.matches){UI.sheet=null; changed(); await new Promise(r=>setTimeout(r,400))} const r=tl.getBoundingClientRect(); const a=S.items.find(i=>i.kind==="clip"); pick(a.id); tl.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:r.left+60,clientY:r.top+r.height*0.45}))`,
      );
      await ESC(t);
      await at("24-dlg-find", `run("help.find")`);
      await ESC(t);
      await at("25-dlg-keys", `run("help.keys")`);
      await ESC(t);
      await at("26-dlg-track", `ACT["add-track"]()`);
      await ESC(t);
      await at("27-dlg-plain", `makeDialog()`);
      await ESC(t);
      await at("28-dlg-phone", `phoneDialog()`);
      await ESC(t);
      await at("29-dlg-name", `ACT["keep-version"]()`);
      await ESC(t);
      await at("30-dlg-saved", `await ACT["saved"]()`, 900);
      await ESC(t);
      await at("31-dlg-text-find", `ACT["txt-find"]()`);
      await ESC(t);
      await at(
        "32-dlg-left",
        `Store.left=[{id:"x",title:"The kiln opens on Friday",hour:1,at:Date.now(),text:"{}"}]; leftDialog()`,
      );
      await ESC(t);
      await t.evaluate(`Store.left=[]`);
      await at(
        "33-dlg-clash",
        `const s=Store.state; clash({version:9,updated_at:new Date().toISOString()}); window.__s=s`,
      );
      await ESC(t);
      await at("33b-clash-shut", ``);
      await t.evaluate(
        `clashed=null; Store.state=window.__s||"saved"; paintSaved()`,
      );
      await at(
        "34-state-offline",
        `window.__p=Store.state; Store.state="offline"; paintSaved(); note(T("Undone: {1}", "Put them all in"))`,
      );
      await t.evaluate(`Store.state="kept"; paintSaved()`);
      await L("34b-state-kept");
      await t.evaluate(`Store.state=window.__p; paintSaved()`);
      await at(
        "35-lost",
        `window.__m=media.map(m=>({...m})); const v=media.filter(m=>m.kind==="video"); v[0].lost=true; v[0].why="This file isn't here. Add it again"; v[1].up={k:0.42}; const im=media.find(m=>m.kind==="image"); im.up={k:0,no:"This business has no more room for clips. Delete an old project first"}; media.find(m=>m.kind==="audio").busy="Making it"; ${open("clips")} changed()`,
        700,
      );
      await at("35b-full", `Store.limits.month_full=true; changed()`);
      await at("35c-grid", `lib.grid=true; changed()`, 500);
      await t.evaluate(
        `lib.grid=false; Store.limits.month_full=false; media.forEach((m,i)=>{for(const k of ["lost","why","up","busy"]) m[k]=window.__m[i][k]}); changed()`,
      );
      await t.evaluate(`if(!wide.matches){UI.sheet=null} changed()`);
      await at(
        "40-colour",
        `const a=S.items.find(i=>i.kind==="clip"); pick(a.id); seek(a.at+0.3); work("colour")`,
        1200,
      );
      const tabs = JSON.parse(
        await t.evaluate(
          `JSON.stringify([...document.querySelectorAll('#deck [role=tab][data-act="gr-tab"]')].map(b=>b.dataset.id))`,
        ),
      ) as string[];
      for (const g of tabs)
        await at(
          `41-colour-${g.replace(":", "-")}`,
          `document.querySelector('#deck [data-id="${g}"]')?.click()`,
        );
      if (w < 1100)
        for (let n = 1; n < 6; n++) {
          const more = await t.evaluate(
            `(()=>{const e=document.querySelector("#deck"); const was=e.scrollTop; e.scrollTop+=e.clientHeight-40; return e.scrollTop>was+20})()`,
          );
          if (!more) break;
          await L(`42-colour-down-${n}`);
        }
      await at("43-colour-none", `S.sel=[]; seek(1e3); changed()`);
      await t.evaluate(`seek(0.5)`);
      await at("45-sound", `work("sound")`, 1200);
      await at(
        "45b-sound-pick",
        `const a=S.items.find(i=>i.kind==="sound"); pick(a.id); document.querySelectorAll("#deck .snm")[1]?.click()`,
        400,
      );
      if (w < 1100)
        for (let n = 1; n < 6; n++) {
          const more = await t.evaluate(
            `(()=>{const e=document.querySelector("#deck"); const was=e.scrollTop; e.scrollTop+=e.clientHeight-40; return e.scrollTop>was+20})()`,
          );
          if (!more) break;
          await L(`46-sound-down-${n}`);
        }
      await at("50-export", `work("export")`, 2200);
      if (w < 1100)
        for (let n = 1; n < 9; n++) {
          const more = await t.evaluate(
            `(()=>{const e=document.querySelector("#page"); const was=e.scrollTop; e.scrollTop+=e.clientHeight-60; return e.scrollTop>was+20})()`,
          );
          if (!more) break;
          await L(`51-export-down-${n}`);
        }
      await at("52-export-none-found", `EX.q="qqq"; changed()`);
      await t.evaluate(`EX.q=""; changed()`);
      await at("53-dlg-export-keep", `ACT["exp-keep"]()`);
      await ESC(t);
      if (w === 1024 || w === 390) {
        await step(`  made ${w}`, async () => {
          await t.evaluate(`run("export.add",{}); run("export.start",{})`);
          await rest(1500);
          await t.evaluate(
            `document.querySelector(".exp-que").scrollIntoView()`,
          );
          await L("54-export-making");
          await t.waitForFunction(
            "EX.jobs.length && EX.jobs.every(j=>j.state!=='working'&&j.state!=='waiting')",
            { timeout: 230000 },
          );
          await rest(800);
          await t.evaluate(
            `document.querySelector(".exp-que").scrollIntoView()`,
          );
          await L("55-export-made");
          await t.evaluate(`expWatch(EX.jobs[0])`);
          await rest(900);
          await L("56-dlg-watch");
          await ESC(t);
          await t.evaluate(
            `EX.jobs[0].state="failed"; EX.jobs[0].err="This browser stopped packing the picture. Try 720p, or close other pages first"; changed()`,
          );
          await L("57-export-failed");
        });
      }
      await at(
        "60-look-only",
        `work("edit"); Store.can.edit=false; document.body.classList.add("look"); Store.state="look"; paintSaved(); changed()`,
        500,
      );
      await t.evaluate(
        `Store.can.edit=true; document.body.classList.remove("look")`,
      );
      await at("61-dlg-gone", `Store.state="shut"; gone({status:404,data:{}})`);
      await t.close({ runBeforeUnload: false });
    });
  await step("keys", async () => {
    const t = await page(1440, 900);
    await t.goto(href, { waitUntil: "load", timeout: 90000 });
    await t.waitForFunction("window.READY", { timeout: 60000 });
    await rest(1500);
    const NOW = `(()=>{const e=document.activeElement,s=getComputedStyle(e),r=e.getBoundingClientRect();return [e.id||e.getAttribute("aria-label")||e.innerText?.trim().slice(0,24)||e.tagName, s.outlineStyle+" "+s.outlineWidth+" "+s.outlineColor, Math.round(r.left)+","+Math.round(r.top)+" "+Math.round(r.width)+"x"+Math.round(r.height)].join(" | ")})()`;
    const list: string[] = [];
    for (let n = 0; n < 190; n++) {
      await t.keyboard.press("Tab");
      list.push((await t.evaluate(NOW)) as string);
    }
    fs.writeFileSync(`${OUT}/tabs.txt`, list.join("\n"));
    say(
      "  no ring:",
      [...new Set(list.filter((x) => / \| none /.test(x)))].slice(0, 20),
      "stops",
      new Set(list).size,
    );
    const key = async (label: string, js: string, keys: string[]) => {
      await t.evaluate(js);
      await rest(200);
      for (const k of keys) {
        await t.keyboard.press(k);
        await rest(150);
      }
      say(
        "  ",
        label,
        "->",
        (await t.evaluate(NOW)) as string,
        "menu",
        String(await t.evaluate("!!menu")),
        "dialog",
        String(await t.evaluate(`document.querySelector("#dlg").open`)),
      );
    };
    await key(
      "File then Escape",
      `document.querySelector('[data-menu="File"]').focus(); document.activeElement.click()`,
      ["Escape"],
    );
    await key(
      "File then Tab",
      `document.querySelector('[data-menu="File"]').focus(); document.activeElement.click()`,
      ["Tab"],
    );
    await key(
      "File then Right",
      `closeMenu(); document.querySelector('[data-menu="File"]').focus(); document.activeElement.click()`,
      ["ArrowRight"],
    );
    await key(
      "Guides",
      `closeMenu(); document.querySelector("#guides").focus(); document.activeElement.click()`,
      [],
    );
    await key("Guides, Escape", ``, ["Escape"]);
    await key("More of a clip", `closeMenu(); show("clips")`, []);
    await key(
      "More of a clip",
      `document.querySelector('[data-act="clip-menu"]').focus(); document.activeElement.click()`,
      [],
    );
    await key("..Escape", ``, ["Escape"]);
    await key(
      "Find",
      `document.querySelector("#finder").focus(); document.activeElement.click()`,
      [],
    );
    await key("..Escape", ``, ["Escape"]);
    await key("Keys page shift F2", `document.activeElement.blur()`, []);
    await t.keyboard.down("Shift");
    await t.keyboard.press("F3");
    await t.keyboard.up("Shift");
    await rest(900);
    await look(t, "keys", "sound-focus");
    await t.evaluate(`work("edit")`);
    await rest(500);
    for (const [n, sel] of [
      ["fold", "#right summary"],
      ["card", "#left .face"],
      ["slider", "#right input[type=range]"],
      ["tl", "#tl"],
      ["rail", "#rail button"],
      ["tab", "#rtabs button"],
    ] as const) {
      await t.evaluate(`document.querySelector("#tools button").focus()`);
      await t.keyboard.press("Tab");
      await t.evaluate(
        `document.querySelector(${JSON.stringify(sel)})?.focus({focusVisible:true})`,
      );
      await look(t, "keys", `focus-${n}`);
    }
    await t.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
    say(
      "  reduced motion:",
      await t.evaluate(
        `JSON.stringify([...document.querySelectorAll("*")].filter(e=>{const s=getComputedStyle(e);return (s.transitionDuration!=="0s"&&s.transitionProperty!=="none")||(s.animationName!=="none")}).map(e=>e.id||e.className).slice(0,20))`,
      ),
    );
    await t.close();
  });
  await step("sheets", async () => {
    const sharp = (await import("sharp")).default;
    for (const [z, files] of Object.entries(sheets)) {
      const w = Number(z) || 1440,
        cols = w < 700 ? 5 : w < 900 ? 4 : 2,
        cw = w < 700 ? 390 : w < 900 ? 492 : 984,
        per = w < 700 ? 10 : w < 900 ? 8 : 6;
      for (let n = 0; n * per < files.length; n++) {
        const L = files.slice(n * per, n * per + per),
          parts = await Promise.all(
            L.map(async (f) => {
              const im = await sharp(f)
                .resize({ width: cw })
                .toBuffer({ resolveWithObject: true });
              return { f, b: im.data, h: im.info.height };
            }),
          );
        const rh = Math.max(...parts.map((q) => q.h)) + 26,
          rows = Math.ceil(L.length / cols);
        await sharp({
          create: {
            width: cols * (cw + 8),
            height: rows * rh,
            channels: 3,
            background: "#ffffff",
          },
        })
          .composite(
            parts.flatMap((q, i) => [
              {
                input: q.b,
                left: (i % cols) * (cw + 8),
                top: Math.floor(i / cols) * rh + 24,
              },
              {
                input: Buffer.from(
                  `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="24"><text x="4" y="17" font-family="sans-serif" font-size="15" fill="#000">${path.basename(q.f, ".webp")}</text></svg>`,
                ),
                left: (i % cols) * (cw + 8),
                top: Math.floor(i / cols) * rh,
              },
            ]),
          )
          .webp({ quality: 80 })
          .toFile(`${OUT}/sheet-${z}-${String(n + 1).padStart(2, "0")}.webp`);
      }
    }
    const R: string[] = [];
    for (const [k, v] of Object.entries(findings)) {
      R.push(`== ${k} (${Object.keys(v).length})`);
      for (const [x, at] of Object.entries(v))
        R.push(`${x}   [${at.length}] ${at.slice(0, 5).join(" ")}`);
    }
    fs.writeFileSync(`${OUT}/findings.txt`, R.join("\n"));
  });

  await b.close();
}
(process.argv[2] === "drive" ? drive() : seed()).catch((e) => {
  console.error(e);
  process.exit(1);
});
