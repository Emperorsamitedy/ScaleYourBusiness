// The project on the server: its files going up and coming back, every save, and a copy on this device for when the line is gone.
// Nothing here is lost in silence: what isn't saved yet is said beside the name, and it is kept on this device until it is.
const Store = {
  id: PAGE.project,
  api: PAGE.api + "/" + PAGE.project,
  version: 0,
  /** "opening", "saved", "saving", "waiting" (files aren't known yet), "offline", "trying", "refused", "conflict", "shut" */
  state: "opening",
  why: "",
  can: { edit: true, use: true },
  limits: null,
  versions: null,
  saved: "",
};
/** One question to the server. Never throws: {ok, status, data}; status 0 is no line. */
async function ask(path, method = "GET", body, more = {}) {
  try {
    const r = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body && !(body instanceof FormData) ? { "content-type": "application/json" } : {},
      body: body && !(body instanceof FormData) ? JSON.stringify(body) : body,
      ...more,
    });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}
const restFor = (ms) => new Promise((r) => setTimeout(r, ms));
/** What a refusal says: the server's own words when it has them. */
const sayNo = (r) =>
  r.status === 0
    ? T("There is no connection")
    : r.status === 401
      ? T("You are signed out. Sign in again in another tab, then try again")
      : r.data.error || T("Something went wrong on our side");
/** A file the server never gave a name: nothing it keeps can point at it. */
const unnamed = (m) => String(m?.id ?? m).startsWith("new-");

/* ── The copy on this device ── */
const Shelf = {
  db: null,
  open() {
    return (Shelf.db ??= new Promise((ok) => {
      try {
        const q = indexedDB.open("scalex-clips", 1);
        // drafts: the document, one for each page that is open. files: clips that haven't arrived.
        // names: what such a clip is called on the server by now, apart from it, so a large file is written once.
        q.onupgradeneeded = () => {
          for (const s of ["drafts", "files", "names"])
            q.result
              .createObjectStore(s, { keyPath: "id" })
              .createIndex("project", "project", { unique: false });
        };
        q.onsuccess = () => ok(q.result);
        q.onerror = () => ok(null);
      } catch {
        ok(null);
      }
    }));
  },
  /** do(store, "put", value) and the like; null when this browser keeps nothing. */
  async do(name, how, ...args) {
    const db = await Shelf.open();
    if (!db) return null;
    return new Promise((ok) => {
      try {
        const t = db.transaction(name, /^(get|index)/.test(how) ? "readonly" : "readwrite"),
          s = t.objectStore(name),
          q = how === "indexAll" ? s.index(args[0]).getAll(args[1]) : s[how](...args);
        if (how === "put" || how === "delete") {
          t.oncomplete = () => ok(true);
          t.onerror = t.onabort = () => ok(null);
        } else {
          q.onsuccess = () => ok(q.result ?? null);
          q.onerror = () => ok(null);
        }
      } catch {
        ok(null);
      }
    });
  },
};

/** This page's own key for its copy of the document: two tabs never write over each other's. */
const TAB = Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
  DRAFT = Store.id + ":" + TAB;
// A page that is open holds a lock with its key for as long as it lives, so another can tell its copy from one left behind.
try {
  navigator.locks?.request("scalex-clips:" + DRAFT, () => new Promise(() => {}));
} catch {}
/** Is the page with this key still open? What it keeps on this device is its own business then. */
async function openPages() {
  const q = await Promise.resolve(navigator.locks?.query?.()).catch(() => null),
    L = new Set((q?.held || []).map((l) => l.name));
  return (key1) => key1 !== DRAFT && L.has("scalex-clips:" + key1);
}
/** The copies other pages of this project left on this device, the newest first. */
async function leftBehind() {
  const [L, open] = await Promise.all([
    Shelf.do("drafts", "indexAll", "project", Store.id),
    openPages(),
  ]);
  return (L || []).filter((d) => d.id !== DRAFT && !open(d.id)).sort((a, b) => b.at - a.at);
}

/* ── The document ── */
/** Marks the server keeps among a file's tags for the editor itself: which made sound it is, and that it is music or a voice. */
const MARK = /^~(sound|made|style):(.+)$/,
  marksOf = (m) => [
    ...(m.music ? ["~music"] : []),
    ...(m.voice ? ["~voice"] : []),
    ...["sound", "made", "style"].filter((k) => m[k]).map((k) => `~${k}:${m[k]}`),
  ];
/** A colour table from a .cube file as short text: 12 bits a value, 25 steps a side at most. */
function packCube({ n, d }) {
  const N = Math.min(25, n),
    out = new Uint8Array(Math.ceil((N * N * N * 3 * 3) / 2)),
    at = (x, c) => {
      const p = x.map((v) => (v / (N - 1)) * (n - 1)),
        a = p.map((v) => Math.min(n - 2, Math.floor(v))),
        f = p.map((v, i) => v - a[i]);
      let s = 0;
      for (let q = 0; q < 8; q++) {
        const b = [q & 1, (q >> 1) & 1, q >> 2];
        s +=
          b.reduce((w, v, i) => w * (v ? f[i] : 1 - f[i]), 1) *
          d[((a[2] + b[2]) * n * n + (a[1] + b[1]) * n + a[0] + b[0]) * 3 + c];
      }
      return s;
    };
  let k = 0;
  const put = (v) => {
    const q = Math.round(clamp(v, 0, 1) * 4095),
      i = Math.floor((k * 3) / 2);
    if (k++ % 2) {
      out[i] |= q >> 8;
      out[i + 1] = q & 255;
    } else {
      out[i] = q >> 4;
      out[i + 1] = (q & 15) << 4;
    }
  };
  for (let b = 0; b < N; b++)
    for (let g = 0; g < N; g++)
      for (let r = 0; r < N; r++) for (let c = 0; c < 3; c++) put(at([r, g, b], c));
  let s = "";
  for (const v of out) s += String.fromCharCode(v);
  return { n: N, parts: btoa(s).match(/.{1,16000}/g) };
}
function openCube({ n, parts }) {
  const s = atob(parts.join("")),
    d = new Float32Array(n * n * n * 3);
  for (let k = 0; k < d.length; k++) {
    const i = Math.floor((k * 3) / 2),
      a = s.charCodeAt(i),
      b = s.charCodeAt(i + 1);
    d[k] = (k % 2 ? ((a & 15) << 8) | b : (a << 4) | (b >> 4)) / 4095;
  }
  return { n, d };
}
/** What a person made their own goes along in the document, among the presets: colour tables, titles, grades, export settings, parts. */
function keptNow() {
  const L = [],
    cube = (packCube.made ??= new Map());
  for (const [id, c] of Object.entries(CUBES)) {
    if (!cube.has(id)) cube.set(id, packCube(c));
    L.push({ keep: "cube", id, name: T(LOOKS[id]?.name) || id, ...cube.get(id) });
  }
  for (const t of Object.values(TEXTS))
    if (t.kept) L.push({ keep: "title", id: t.id, name: t.name, set: t.kept });
  for (const s of stills.slice(0, 24)) L.push({ keep: "grade", pic: s.pic, grade: s.grade });
  for (const m of EX.mine)
    L.push({ keep: "export", name: m.name, set: m.set, limit: m.limit ?? null, cover: m.cover });
  for (const m of media)
    if (m.of)
      L.push({
        keep: "part",
        id: m.id,
        of: m.of,
        name: m.name,
        from: m.best[0][0],
        to: m.best[0][1],
      });
  return [...L, ...orphans.filter((k) => !src(k.id))];
}
/** Parts of a file that isn't here. They go along in the document until it is back. */
let orphans = [];
/** How many things of a person's own one document holds (lib/clips/document.ts COUNT.presets). */
const MOST_KEPT = 200;
/** Before one more is kept: a document that is full would lose it without a word. */
function roomToKeep() {
  if ((S.presets?.length || 0) + keptNow().length >= MOST_KEPT)
    throw new Error(
      T(
        "This project keeps {1} looks, titles, settings and parts, and that is the most",
        MOST_KEPT,
      ),
    );
}
function keptIn(L) {
  for (const k of L)
    try {
      if (k.keep === "cube" && !CUBES[k.id]) {
        CUBES[k.id] = openCube(k);
        look({
          id: k.id,
          name: own(k.name),
          cat: "Yours",
          sub: T("{1} points", k.n),
          node: { cube: k.id },
        });
      }
      if (k.keep === "title") keepTitle(k.id, k.name, k.set);
      if (k.keep === "grade" && !stills.some((s) => s.pic === k.pic))
        stills.push({ pic: k.pic, grade: k.grade });
      if (k.keep === "export" && !EX.mine.some((m) => m.name === k.name))
        EX.mine.push({
          id: "mine" + ++expKeyNo,
          name: k.name,
          cat: "My settings",
          why: "Saved by you",
          set: k.set,
          limit: k.limit,
          cover: k.cover || "edge",
        });
      if (k.keep === "part" && !src(k.id) && !partOf(k.of, k.from, k.to, k.name, k.id))
        orphans.push(k);
    } catch (e) {
      console.error("kept", k.keep, e);
    }
}
/** The document as the server keeps it. Files that only live in this browser so far are named in `waits`. */
function docNow() {
  const j = JSON.parse(expOwn ? expWith(expOwn, snap) : snap()),
    waits = [],
    kept = keptNow();
  // An item stays in the document when its file is gone: the server knows the file's name, and it can be
  // added again. Only what never had a name there can't be saved, and Saved says so.
  j.items = j.items.filter((i) => {
    if (!i.src) return true;
    const m = src(i.src);
    if (!m) return !unnamed(i.src);
    if (m.refused && unnamed(m)) return false;
    i.src = m.id;
    if (m.local) waits.push(m);
    return true;
  });
  // A picture inside letters is saved under the name every file has, so the server
  // knows it is used: it keeps it, and it counts for the label of the video.
  for (const i of j.items) {
    if (!i.style?.pic) continue;
    const m = src(i.style.pic),
      id = m?.id ?? i.style.pic;
    if (!unnamed(id) || (m && !m.refused)) {
      i.style.src = id;
      if (m?.local) waits.push(m);
    }
    delete i.style.pic;
  }
  j.presets = [...(j.presets || []), ...kept].slice(0, MOST_KEPT);
  let s = JSON.stringify(j);
  for (const m of media)
    for (const old of m.was || []) if (!m.local) s = s.replaceAll(`"${old}"`, `"${m.id}"`);
  return { text: s, waits };
}
/** Puts a document from the server on the desk. */
function docIn(doc) {
  const d = copyOf(doc),
    kept = (d.presets || []).filter((p) => p.keep);
  d.presets = (d.presets || []).filter((p) => !p.keep);
  for (const { style } of d.items || [])
    if (style?.src) {
      style.pic = style.src;
      delete style.src;
    }
  raiseIds(doc);
  missing(d.items || []);
  orphans = [];
  keptIn(kept);
  restore(JSON.stringify(d));
}
/** A file the document names and nobody has: it gets a place in the library, so what was done to it stays and it can be added again. */
function missing(items) {
  for (const i of items)
    for (const id of [i.src, i.style?.pic])
      if (id && !src(id))
        media.push({
          id,
          name: typeof i.name === "string" && i.src === id ? i.name : T("A missing file"),
          kind: id !== i.src ? "image" : i.kind === "sound" ? "audio" : "video",
          dur: i.src === id ? (i.in || 0) + (i.dur || 0) * 2 : 0,
          best: [],
          wave: null,
          bin: FOLDER.video,
          tags: [],
          rating: 0,
          added: 0,
          lost: true,
          refused: unnamed(id) || undefined,
          why: T("This file isn't here. Add it again"),
        });
}
/** Takes a file, and the parts of it, off the list. src() still finds it. */
function letOut(m) {
  for (const q of media.filter((q) => q === m || q.of === m.id)) {
    media.splice(media.indexOf(q), 1);
    takenOut.push(q);
  }
}
/** Undo brought an item back whose file was taken out: the file comes back too, sent again when it is still on this page. */
function backIn() {
  if (!takenOut.length) return;
  for (const m of [...takenOut]) {
    if (m.of || !timesUsed(m)) continue;
    for (const q of takenOut.filter((q) => q === m || q.of === m.id)) {
      takenOut.splice(takenOut.indexOf(q), 1);
      media.unshift(q);
    }
    const blob = m.file || m.blob;
    if (m.lost || m.refused) continue;
    if (blob || (m.buf && m.local)) {
      m.status = undefined;
      m.local = true;
      blob ? sendFile(m, blob) : sendSound(m);
    } else {
      m.lost = true;
      m.url = null;
      m.why = T("You took it out of the project. Add the file again");
      note(
        T(
          "{1} is back on the timeline, but its file was taken out. Add it again under Clips",
          m.name,
        ),
      );
    }
  }
}
onChange(backIn);

/* ── Saving ── */
let saveT = null,
  saving = null,
  saveWait = 2000;
/** Something may have changed: looks a moment later, so a drag is one save. */
let hereT = 0;
/** Keeps the work on this device at least every half second, also while someone goes on changing things without a pause. A page that crashes loses no more than that. */
const keepSoon = () => {
  hereT ||= setTimeout(() => {
    hereT = 0;
    if (["opening", "conflict", "shut"].includes(Store.state) || !Store.can.edit) return;
    const { text } = docNow();
    if (text + titleNow() !== Store.saved) keepHere(text, false);
  }, 400);
};
const soon = (ms = 1500) => {
  keepSoon();
  clearTimeout(saveT);
  saveT = setTimeout(() => saveNow(), ms);
};
const sayState = (state, why = "") => {
  if (Store.state === state && Store.why === why) return;
  Store.state = state;
  Store.why = why;
  paintSaved();
};
const stepName = () => String(past.at(-1)?.name || T("Changed")).slice(0, 80);
const titleNow = () => $("#name").value.trim().slice(0, 120) || T("My video");
/** Keeps the work on this device: the document, and with sendFile the files that haven't arrived. */
const keepHere = (text, sent) =>
  Shelf.do("drafts", "put", {
    id: DRAFT,
    project: Store.id,
    version: Store.version,
    text,
    title: titleNow(),
    files: Store.files,
    sent,
    at: Date.now(),
  });
/** Saves when there is something to save. name: keeps it as a version of its own in History. */
function saveNow(name) {
  if (Store.state === "conflict") return keepMine();
  if (["opening", "shut"].includes(Store.state) || !Store.can.edit) return Promise.resolve(false);
  return (saving = (saving || Promise.resolve()).then(() => saveOnce(name)));
}
/** While two devices disagree nothing is sent, but every change is still kept here, and the choice comes back. */
async function keepMine() {
  clearTimeout(saveT);
  const { text } = docNow();
  if (text + titleNow() !== keepMine.was && (await keepHere(text, false)))
    keepMine.was = text + titleNow();
  if (!$("#dlg").open && Date.now() - clash.at > 20_000) clash();
  return false;
}
async function saveOnce(name) {
  clearTimeout(saveT);
  if (Store.state === "conflict") return keepMine();
  if (Store.state === "shut") return false;
  const { text, waits } = docNow(),
    title = titleNow();
  if (text + title === Store.saved && !name) {
    sayState("saved");
    return true;
  }
  const safe = await keepHere(text, false);
  if (waits.length) {
    // A clip ScaleX has no room for right now: said as it is, not as if it were on its way.
    const no = waits.filter((m) => m.up?.no);
    if (no.length) sayState("kept", (safe ? "" : "!") + no[0].up.no);
    else {
      sayState("waiting");
      soon(1500);
    }
    return false;
  }
  sayState("saving");
  const r = await ask(Store.api, "PUT", {
    version: Store.version,
    doc: JSON.parse(text),
    title,
    name: (name || stepName()).slice(0, 80),
    ...(name ? { keep: true } : {}),
    by: "person",
  });
  if (r.ok || (r.status === 409 && (await mineAlready(text, r.data)))) {
    Store.version = r.data.version;
    Store.saved = text + title;
    Store.versions = null;
    saveWait = 2000;
    await keepHere(text, true);
    const left = media.filter((m) => m.refused && timesUsed(m)).length;
    sayState(
      "saved",
      left ? T("{1} on the timeline isn't kept, because its file was refused", left) : "",
    );
    return true;
  }
  if (r.status === 409 && r.data.version) return void clash(r.data);
  if (r.status === 0 || r.status >= 500 || r.status === 429 || r.status === 401) {
    sayState(r.status === 0 ? "offline" : "trying", (safe ? "" : "!") + sayNo(r));
    soon(saveWait);
    saveWait = Math.min(60_000, saveWait * 2);
    return false;
  }
  if (r.status === 404) {
    sayState("shut", sayNo(r));
    gone(r);
    return false;
  }
  sayState("refused", sayNo(r));
  return false;
}
/** The same thing in any order of keys: the database keeps an order of its own. */
const inOrder = (v) =>
  JSON.stringify(v, (k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );
/** A save whose answer was lost comes back as "changed": when what is there is what was sent, it was ours. */
async function mineAlready(text, d) {
  const r = await ask(Store.api);
  if (!r.ok || inOrder(r.data.project.doc) !== inOrder(JSON.parse(text))) return false;
  d.version = r.data.project.version;
  return true;
}
const SAVED = {
  opening: ["Opening", ""],
  saved: ["Saved", "Everything is saved. You can close this page and go on from any device."],
  saving: ["Saving", "Saving your last change."],
  waiting: [
    "Saving",
    "Your last clips are being named on the server. Everything is kept on this device until then.",
  ],
  kept: [
    "Kept here only",
    "A clip couldn't go to ScaleX, so this edit is kept on this device only. Take the clip off the timeline, or try again later.",
  ],
  offline: [
    "Offline, kept here",
    "There is no connection. Go on working: every change is kept on this device and saved when the connection is back.",
  ],
  trying: [
    "Not saved yet",
    "The last save didn't arrive. Every change is kept on this device, and it is tried again by itself.",
  ],
  refused: ["Not saved", "The last change couldn't be saved. It is kept on this device."],
  conflict: ["Changed elsewhere", "This video was changed on another device."],
  look: ["Look only", "Your role can look at this project and play it, not change it."],
  shut: ["Closed", "This project isn't there any more."],
};
function paintSaved() {
  const b = $("#saved");
  b.textContent = T(SAVED[Store.state][0]);
  b.dataset.state = Store.state;
}
act("saved", async () => {
  if (Store.state === "conflict") return clash();
  await saveNow();
  const [a, b] = SAVED[Store.state],
    lost = Store.why.startsWith("!"),
    up = media.filter((m) => m.up && !m.up.no).length;
  dialog(
    `<h2>${esc(T(a))}</h2><p>${esc(lost ? T("The last save didn't arrive, and this browser keeps no copy. Leave this page open until it says Saved.") : T(b))}</p>${Store.why.replace("!", "") ? `<p class="fact">${esc(Store.why.replace("!", ""))}</p>` : ""}${up ? `<p class="fact">${esc(up === 1 ? T("One file is still being sent.") : T("{1} files are still being sent.", up))}</p>` : ""}${Store.state === "kept" ? `<div class="row"><button class="go" data-act="up-again">${T("Try again")}</button></div>` : ""}${Store.left?.length ? `<div class="row"><button data-act="left">${T("Other changes kept on this device")}</button></div>` : ""}`,
  ).className = "";
});
onChange(() => soon());
document.addEventListener("input", (e) => e.target.id === "name" && soon());
addEventListener("online", () => {
  saveWait = 2000;
  soon(200);
  pushUp();
});
/** Another try for what ScaleX had no room for. */
const upAgain = () => {
  for (const m of media) if (m.up?.no) m.up.no = "";
  changed();
  pushUp();
};
act("up-again", () => {
  $("#dlg").close();
  upAgain();
  soon(300);
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveNow();
  else if (Store.version) lookAgain();
});
addEventListener("pagehide", () => saveNow());
addEventListener("beforeunload", (e) => {
  if (!Store.version || Store.state === "shut" || !Store.can.edit) return;
  const open = docNow().text + titleNow() !== Store.saved;
  if (open) saveNow();
  if (open || media.some((m) => m.up)) e.preventDefault();
});

/* ── Two devices ── */
/** Another device saved first. Nothing is overwritten: both stay, and the person says which one goes on. */
let clashed = null;
function clash(d = clashed) {
  clashed = d;
  clash.at = Date.now();
  sayState("conflict");
  const x = dialog(
    `<h2>${T("This video was changed on another device")}</h2><p>${esc(d?.updated_at ? T("The other one was saved at {1}. Yours is kept on this device. Which one do you go on with?", hour(d.updated_at)) : T("Yours is kept on this device. Which one do you go on with?"))}</p><div class="row"><button class="go" data-act="clash-theirs">${T("Use theirs")}</button><button data-act="clash-mine">${T("Keep mine as a copy")}</button></div><p class="fact">${T("With a copy, both are in History, and the other one stays open here.")}</p>`,
  );
  x.className = "";
}
const openLatest = async () => {
  const r = await ask(Store.api);
  if (!r.ok) {
    note(sayNo(r));
    return null;
  }
  filesIn(r.data.files);
  return r.data.project;
};
act("clash-theirs", async () => {
  const p = await openLatest();
  if (!p) return;
  hold(T("Theirs, from the other device"));
  docIn(p.doc);
  keep();
  theirs(p);
  $("#dlg").close();
  note(T("This is the one from the other device. Undo brings yours back"));
});
const theirs = (p) => {
  Store.version = p.version;
  $("#name").value = p.title;
  Store.saved = docNow().text + titleNow();
  Store.versions = null;
  clashed = null;
  Store.state = "";
  sayState("saved");
  keepHere(docNow().text, true);
};
act("clash-mine", async () => {
  const mine = docNow(),
    no = mine.waits.find((m) => m.up?.no);
  if (no) return note(T("{1}: {2}", no.name, no.up.no));
  if (mine.waits.length)
    return note(T("Your last clips are still being named. Try again in a moment"));
  const p = await openLatest();
  if (!p) return;
  const r = await ask(Store.api, "PUT", {
    version: p.version,
    doc: JSON.parse(mine.text),
    name: T("My copy, {1}", hour(Date.now())),
    keep: true,
    by: "person",
  });
  if (!r.ok) return note(sayNo(r));
  const b = await ask(Store.api + "/versions", "POST", { version: p.version });
  if (!b.ok) return note(sayNo(b));
  const now = await openLatest();
  if (!now) return;
  hold(T("Theirs, from the other device"));
  docIn(now.doc);
  keep();
  theirs(now);
  $("#dlg").close();
  UI.right = "history";
  note(T("Your copy is in History"));
  changed();
});
/** Back on this page after a while: says at once when another device went on with it. */
async function lookAgain() {
  const r = await ask(Store.api + "/files");
  if (r.status === 404) return gone(r);
  if (r.ok) filesIn(r.data.files);
  if (!r.ok || !(r.data.version > Store.version) || ["conflict", "shut"].includes(Store.state))
    return;
  // Asked again after each answer: a change made here in between must not be written over.
  const clean = () => docNow().text + titleNow() === Store.saved;
  if (!clean()) return void saveNow();
  const p = await openLatest();
  if (!p || p.version <= Store.version) return;
  if (!clean() || held != null) return clash({ version: p.version, updated_at: p.updated_at });
  hold(T("Theirs, from the other device"));
  docIn(p.doc);
  keep();
  theirs(p);
  note(T("This is the one from the other device. Undo brings yours back"));
}
function gone(r) {
  Store.state = "shut";
  paintSaved();
  const x = dialog(
    `<h2>${esc(r.status === 401 ? T("You are signed out") : T("This project isn't here"))}</h2><p>${esc(sayNo(r))}</p><div class="row"><a class="button go" href="${esc(PAGE.home)}">${T("To Ads and videos")}</a></div>`,
  );
  x.className = "";
}

/* ── Versions ── */
async function loadVersions() {
  if (loadVersions.on) return;
  loadVersions.on = true;
  const r = await ask(Store.api + "/versions");
  loadVersions.on = false;
  Store.versions = r.ok ? r.data.versions || [] : [];
  Store.versionsNo = r.ok ? "" : sayNo(r);
  changed();
}
async function openVersion(n) {
  if (!(await saveNow())) return note(T("Save this one first. It isn't saved yet"));
  const r = await ask(Store.api + "/versions", "POST", { version: n });
  if (!r.ok) return note(sayNo(r));
  const p = await openLatest();
  if (!p) return;
  hold(T("Version {1}", n));
  docIn(p.doc);
  keep();
  theirs(p);
  note(T("Brought back. The one you had is in this list too"));
  changed();
}

/* ── Files ── */
/** Kept on the page under a name of their own until the server has given one. */
const newId = () => "new-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const TYPES = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
};
const typeOf = (f) =>
  (f.type || "").split(";")[0].toLowerCase() ||
  TYPES[/\.([a-z0-9]+)$/i.exec(f.name || "")?.[1]?.toLowerCase()] ||
  "";
/** Why nothing new can come in this month, or "". It stands above the place where files are picked. */
const noneNow = () =>
  Store.limits?.month_full
    ? T(
        "ScaleX takes no new clips until the 1st of next month: this month's room for sending them is used up. What is here already works as before",
      )
    : "";
/** Why a file can't come in, or null. Said before anything is sent. */
function refuse(f, kind, dur) {
  const L = Store.limits?.[kind],
    name = (f.name || T("New file")).slice(0, 60);
  if (!Store.can.edit) return T("You can look at this project, not change it");
  if (noneNow()) return noneNow();
  if (/\.(heic|heif)$/i.test(f.name || "") || /hei[cf]/.test(f.type || ""))
    return T("{1} is a HEIC photo. Send it as a JPEG", name);
  if (!typeOf(f) || !/^(video|image|audio)\//.test(typeOf(f)))
    return T("{1} isn't a video, a picture or a sound that opens here", name);
  if (/gif|svg/.test(typeOf(f))) return T("{1}: use an MP4, a JPEG or a PNG", name);
  if (!L) return null;
  if (f.size > L.bytes)
    return T("{1} is too large. {2} MB is the most", name, Math.floor(L.bytes / 1048576));
  if (dur && L.seconds && dur > L.seconds + 1)
    return T("{1} is too long. {2} minutes is the most", name, Math.round(L.seconds / 60));
  if (media.filter((m) => !m.of && !m.refused).length >= Store.limits.files)
    return T("This project holds {1} files, and that is the most", Store.limits.files);
  return null;
}
/** What a person said about a file, and what the editor found out by reading it. */
const saidOf = (m) => ({
  name: m.name,
  bin: m.bin,
  rating: m.rating || 0,
  ai: !!m.ai,
  tags: [...m.tags, ...marksOf(m)],
});
/** Hands a file to the server: it gets its name there at once, then its bytes go up, two files at a time.
    have: the name of its copy on this device, when there is one already. asked: it may be there already, so ask first. */
async function sendFile(m, blob, have, asked = false) {
  m.local = unnamed(m) || !have;
  m.blob = blob;
  m.up = { state: "wait", k: 0, asked };
  m.shelf = have || m.id;
  changed();
  if (!have)
    Shelf.do("files", "put", {
      id: m.id,
      project: Store.id,
      page: DRAFT,
      blob,
      type: typeOf(blob),
      kind: m.kind,
      ...saidOf(m),
      added: m.added,
    });
  else noteShelf(m);
  pushUp();
}
/** What is known by now of a clip whose bytes are on this device: its name on the server, its folder, its marks. */
const noteShelf = (m) =>
  m.shelf &&
  m.up &&
  Shelf.do("names", "put", {
    id: m.shelf,
    project: Store.id,
    page: DRAFT,
    file_id: unnamed(m) ? null : m.id,
    looked: !!m.looked,
    ...saidOf(m),
  });
/** It is at the server, or it won't go: the copy here can go. */
const offShelf = (m) => {
  const id = m.shelf || m.id;
  Shelf.do("files", "delete", id);
  Shelf.do("names", "delete", id);
};
/** Tells the server what the editor found out about a file by reading it. */
function tellMarks(m) {
  noteShelf(m);
  if (!unnamed(m) && !m.local && Store.can.edit)
    ask(Store.api + "/files", "POST", {
      action: "set",
      file_id: m.id,
      set: { tags: [...m.tags, ...marksOf(m)] },
    });
}
const naming = new Set();
/** Asks for a place to send a file to. True when it has one or was refused for good, false when asking again may help. */
async function grant(m) {
  const r = await ask(Store.api + "/files", "POST", {
    action: "grant",
    name: m.name,
    content_type: typeOf(m.blob) || TYPES.mp4,
    bytes: m.blob.size,
    bin: m.bin,
  });
  if (r.status === 0 || r.status >= 500 || r.status === 429 || r.status === 401) {
    // No room, or enough for today: the next file may fit, and the person hears why this one waits.
    m.up.no = r.data.error && r.status !== 401 && r.status !== 500 ? sayNo(r) : "";
    m.up.line = r.status === 0 || r.status === 401;
    return false;
  }
  m.up.no = "";
  if (!r.ok && !r.data.direct) {
    m.refused = true;
    m.local = false;
    m.up = null;
    m.why = sayNo(r);
    offShelf(m);
    note(T("{1}: {2}", fileName(m), m.why));
    changed();
    return true;
  }
  const old = m.id;
  if (r.data.file_id) named(m, r.data.file_id);
  // The place it had before held nothing.
  if (old !== m.id && !unnamed(old))
    ask(Store.api + "/files", "POST", { action: "remove", file_id: old });
  m.up.grant = r.data;
  m.up.until = r.data.valid_until ? Date.parse(r.data.valid_until) : Infinity;
  return true;
}
/** The file's name on the server takes the place of the one it had here, wherever it is used. */
function named(m, id) {
  if (m.id === id) return;
  (m.was ||= []).push(m.id);
  const old = m.id;
  // The list of the server may have brought it in already, as a file from another device.
  const twin = media.findIndex((q) => q !== m && q.id === id);
  if (twin >= 0) media.splice(twin, 1);
  m.id = id;
  m.local = false;
  for (const i of S.items) {
    if (i.src === old) i.src = id;
    if (i.style?.pic === old) i.style.pic = id;
  }
  for (const p of players.values()) if (p.src === old) p.src = id;
  for (const q of media) if (q.of === old) q.of = id;
  if (lib.pick === old) lib.pick = id;
  noteShelf(m);
  for (const map of [posters, fxFrames])
    if (map.has(old)) {
      map.set(id, map.get(old));
      map.delete(old);
    }
  ask(Store.api + "/files", "POST", {
    action: "set",
    file_id: id,
    set: { ...saidOf(m), name: m.name || undefined },
  });
  changed();
  soon(300);
}
let lanes = 0;
/** Names every waiting file, one after the other, then sends two at a time. */
async function pushUp() {
  for (const m of [...media])
    if (m.up && !m.up.grant && !m.up.no && m.up.state === "wait" && !naming.has(m)) {
      const up = m.up;
      naming.add(m);
      // Sent before this page was closed? Then it is there, and only nobody said so.
      const there = up.asked && (await confirmed(m).catch(() => null)),
        ok = there || (await grant(m).catch(() => false));
      naming.delete(m);
      up.asked = false;
      if (there) arrived(m, there);
      if (m.up !== up) continue;
      changed();
      if (ok) continue;
      if (up.no) {
        soon(200);
        setTimeout(upAgain, 15 * 60_000);
        continue;
      }
      up.tries = (up.tries || 0) + 1;
      setTimeout(pushUp, Math.min(60_000, 2000 * 2 ** up.tries));
      // No line, or signed out: the next one would hear the same.
      if (up.line) break;
    }
  while (lanes < 2) {
    const m = [...media].reverse().find((q) => q.up?.grant && q.up.state === "wait");
    if (!m) return;
    lanes++;
    m.up.state = "going";
    goUp(m).finally(() => {
      lanes--;
      pushUp();
    });
  }
}
/** What the server has of a file that was sent, or null when it has nothing. */
async function confirmed(m) {
  const r = await ask(Store.api + "/files", "POST", { action: "confirm", file_id: m.id });
  return r.ok ? r.data.file || r.data : null;
}
async function goUp(m) {
  const up = m.up;
  for (let n = 0; m.up === up; n++) {
    if (Date.now() > up.until - 60_000) {
      // The place to send to has closed: a new one, under a new name.
      up.grant = null;
      if (!(await grant(m)) || m.refused) {
        if (m.refused) return;
        // Back in the row with the others, which says why it waits and when it is tried again.
        up.state = "wait";
        return;
      }
    }
    try {
      if (up.grant.token) {
        // Sent once is enough: after that only the question whether it landed is asked again.
        if (!up.sent) await toStore(up.grant, m.blob, (k) => going(m, k));
        up.sent = true;
      } else {
        const r = await through(Store.api + "/files", m, (k) => going(m, k));
        if (r.file_id || r.id) named(m, r.file_id || r.id);
        return arrived(m, r.id ? r : r.file || null);
      }
      const r = await ask(Store.api + "/files", "POST", { action: "confirm", file_id: m.id });
      if (r.ok) return arrived(m, r.data.file || r.data);
      if (r.status && r.status < 500 && r.status !== 401 && r.status !== 429 && r.status !== 409) {
        m.refused = true;
        m.up = null;
        m.why = sayNo(r);
        note(T("{1}: {2}", fileName(m), m.why));
        changed();
        return;
      }
      if (r.status === 409) up.sent = false;
      throw new Error(sayNo(r));
    } catch (e) {
      up.why = e.message;
      // The store refuses this place: another one, three times at most.
      if (e.status && e.status < 500 && e.status !== 429) {
        up.until = 0;
        up.sent = false;
        if ((up.refusals = (up.refusals || 0) + 1) > 3) e.stop = true;
      }
      if (e.stop) {
        m.refused = true;
        m.up = null;
        m.why = e.message;
        note(T("{1}: {2}", fileName(m), m.why));
        changed();
        return;
      }
      up.held = true;
      changed();
      if (navigator.onLine === false)
        await new Promise((ok) => addEventListener("online", ok, { once: true }));
      else await restFor(Math.min(60_000, 1500 * 2 ** Math.min(n, 6)));
      up.held = false;
    }
  }
}
function arrived(m, f) {
  m.up = null;
  m.blob = null;
  offShelf(m);
  // The answer may be older than what was said about the file on its way.
  if (f?.id) fileIn({ ...f, ...saidOf(m), ai: m.ai || f.ai_marked });
  changed();
  soon(300);
  watchFiles();
}
let goingT = 0;
function going(m, k) {
  if (!m.up) return;
  m.up.k = k;
  if (performance.now() - goingT < 400) return;
  goingT = performance.now();
  changed();
}

/* Straight to the file store, in the way its own library does it (version 13 of its interface): one piece for a small file, 32 MB parts for a large one: the store counts every part as an upload. */
const STORE_URL = "https://vercel.com/api/blob",
  PART = 32 * 1024 * 1024;
/** One request that tells how far it is. Errors that trying again can't mend carry stop. */
const sendXhr = (method, url, headers, body, tell) =>
  new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open(method, url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    if (tell) x.upload.onprogress = (e) => tell(e.loaded);
    x.timeout = 10 * 60_000;
    x.onload = () => {
      let d = {};
      try {
        d = JSON.parse(x.responseText);
      } catch {}
      if (x.status >= 200 && x.status < 300) return ok(d);
      const e = new Error(
        typeof d.error === "string" ? d.error : T("The file store answered {1}", x.status),
      );
      e.status = x.status;
      no(e);
    };
    x.onerror = x.ontimeout = () => no(new Error(T("The connection broke")));
    x.send(body);
  });
async function toStore(g, blob, tell) {
  const store = g.token.split("_")[3] || "",
    at = `${STORE_URL}/?pathname=${encodeURIComponent(g.pathname)}`,
    base = {
      authorization: "Bearer " + g.token,
      "x-api-version": "13",
      "x-vercel-blob-store-id": store,
      "x-vercel-blob-access": "public",
      "x-content-type": g.content_type,
    },
    call1 = async (method, url, more, body, told) => {
      for (let n = 0; ; n++)
        try {
          return await sendXhr(
            method,
            url,
            {
              ...base,
              "x-api-blob-request-id": `${store}:${Date.now()}:${Math.random().toString(16).slice(2)}`,
              "x-api-blob-request-attempt": String(n),
              ...more,
            },
            body,
            told,
          );
        } catch (e) {
          if (n >= 4 || (e.status && e.status < 500 && e.status !== 429)) throw e;
          await restFor(800 * 2 ** n);
        }
    };
  if (blob.size <= PART * 2) {
    await call1("PUT", at, {}, blob, (n) => tell(n / blob.size));
    return;
  }
  const mpu = `${STORE_URL}/mpu?pathname=${encodeURIComponent(g.pathname)}`,
    { key: k, uploadId } = await call1("POST", mpu, { "x-mpu-action": "create" }),
    same = { "x-mpu-key": encodeURIComponent(k), "x-mpu-upload-id": uploadId },
    parts = [];
  for (let i = 0; i * PART < blob.size; i++) {
    const { etag } = await call1(
      "POST",
      mpu,
      { ...same, "x-mpu-action": "upload", "x-mpu-part-number": String(i + 1) },
      blob.slice(i * PART, (i + 1) * PART),
      (n) => tell((i * PART + n) / blob.size),
    );
    parts.push({ etag, partNumber: i + 1 });
  }
  await call1(
    "POST",
    mpu,
    { ...same, "x-mpu-action": "complete", "content-type": "application/json" },
    JSON.stringify(parts),
  );
}
/** Where files are kept on ScaleX's own disk (a developer's computer), they go through ScaleX. */
function through(url, m, tell) {
  const form = new FormData();
  form.append("file", new File([m.blob], m.name, { type: typeOf(m.blob) }));
  form.append("bin", m.bin || "");
  return sendXhr("POST", url, {}, form, (n) => tell(Math.min(1, n / m.blob.size))).catch((e) => {
    if (e.status && e.status < 500) e.stop = true;
    throw e;
  });
}

/* ── What the server knows about a file ── */
const FOLDER = { audio: "Sound", image: "Pictures", video: "Shoot" };
function fileIn(f) {
  let m = media.find((q) => q.id === f.id);
  if (!m) {
    // A name a file had before it was sent again, or one that was just taken out: nothing new.
    if (src(f.id)) return src(f.id);
    m = { id: f.id, best: [], wave: null, added: Date.parse(f.created_at) || 0, local: false };
    media.push(m);
  }
  const tags = f.tags || [];
  m.kind = f.kind;
  m.name = f.name;
  m.dur = f.dur || m.dur || 0;
  m.w = f.w || m.w;
  m.h = f.h || m.h;
  m.fps = f.fps || m.fps;
  m.size = f.bytes || m.size;
  m.bin = f.bin || m.bin || FOLDER[f.kind];
  m.tags = tags.filter((t) => !t.startsWith("~"));
  m.rating = f.rating || 0;
  m.colour = f.colour || undefined;
  m.note = f.shows || undefined;
  m.ai = !!f.ai;
  m.aiMarked = !!f.ai_marked;
  m.status = f.status;
  for (const t of tags) {
    if (t === "~music") m.music = true;
    if (t === "~voice") m.voice = true;
    const k = MARK.exec(t);
    if (k) m[k[1]] = k[2];
  }
  const gone1 = f.status === "released" || f.status === "failed";
  m.full = f.full || null;
  m.small = f.small || null;
  const at = f.small || f.full || null;
  if (!m.url && at && !m.coming) comeIn(m, at);
  m.lost = gone1 && !m.blob;
  m.why =
    f.status === "released"
      ? T("Taken away because this project wasn't opened for 30 days. Add the file again")
      : f.note || "";
  m.busy =
    m.up || m.url || gone1 || m.making
      ? null
      : m.coming
        ? T("Getting it ready")
        : f.status === "issued"
          ? T("Not here yet. It's being sent from another device")
          : f.status === "ready"
            ? null
            : T("Getting it ready");
  // Known only once the file has been read; until then the editor tries.
  m.quiet = f.status === "ready" ? !f.has_sound : undefined;
  if (f.wave?.length && !(m.wave && m.buf)) m.wave = f.has_sound === false ? null : f.wave;
  if (f.strip && !m.strip && !m.stripping) {
    m.stripping = true;
    image(f.strip.url).then(
      (img) => {
        m.strip = { img, tw: f.strip.tw, n: f.strip.n, step: f.strip.step };
        if (m.kind === "video") readMove(m);
        changed();
      },
      () => (m.stripping = false),
    );
  }
  picIn(m);
  return m;
}
function picIn(m) {
  if (m.kind !== "image" || !m.url || m.el || m.pic1) return;
  m.pic1 = image(m.url).then(
    (img) => {
      m.el = img;
      m.w ||= img.naturalWidth;
      m.h ||= img.naturalHeight;
      if (!m.strip) still(m, img, true);
      changed();
    },
    () => (m.pic1 = null),
  );
}

/* ── Small copies stay on this device ── */
/** A small copy never changes, and every download counts at the file store: it is fetched once, and read from here from then on. */
const COPIES = "scalex-clip-copies",
  copies = () =>
    typeof caches === "undefined" ? Promise.resolve(null) : caches.open(COPIES).catch(() => null);
const comingIn = [];
let comers = 0;
function comeIn(m, at) {
  if (typeof caches === "undefined") {
    m.url = at;
    return;
  }
  m.coming = at;
  comingIn.push(m);
  // After the whole list is known, so what is on the timeline comes first.
  queueMicrotask(nextIn);
}
async function nextIn() {
  while (comers < 3 && comingIn.length) {
    const used1 = comingIn.findIndex((m) => timesUsed(m)),
      m = comingIn.splice(Math.max(0, used1), 1)[0];
    comers++;
    copyOfSmall(m)
      // Kept nowhere (a full disk, a private window): then it plays from where it is.
      .catch(() => (fetchedOne(m, "small"), m.coming))
      .then((url) => {
        m.coming = null;
        m.busy = m.up ? m.busy : null;
        if (!m.url) m.url = url;
        picIn(m);
        S.dirty = true;
        changed();
        comers--;
        nextIn();
      });
  }
}
/** The file store's month is counted for all of ScaleX: the server is told which copies were fetched from it. */
let told = [];
function fetchedOne(m, copy) {
  if (Store.limits?.upload !== "client" || !Store.can.edit || unnamed(m)) return;
  told.push({ file: m.id, copy });
  if (told.length > 1) return;
  setTimeout(() => {
    const got = told.splice(0, 200);
    ask(Store.api + "/files", "POST", { action: "fetched", got });
  }, 4000);
}
async function copyOfSmall(m, at = m.coming || m.small) {
  const box = await copies();
  if (!box) return at;
  let r = await box.match(at);
  if (!r) {
    r = await fetch(at);
    if (!r.ok) throw new Error(String(r.status));
    fetchedOne(m, "small");
    try {
      await box.put(at, r.clone());
    } catch {
      // No room here. This one is used for now, and fetched again another time.
    }
  }
  return URL.createObjectURL(await r.blob());
}
const dropCopy = (m) =>
  m.small &&
  copies()
    .then((box) => box?.delete(m.small))
    .catch(() => {});
/** What belongs to projects nobody opened here for a month, or to clips that are gone, goes. Every address names its project. */
async function tidyCopies() {
  const box = await copies();
  if (!box) return;
  let seen1 = {};
  try {
    seen1 = JSON.parse(localStorage.getItem("scalex-clip-opened")) || {};
  } catch {}
  seen1[Store.id] = Date.now();
  for (const [id, t] of Object.entries(seen1)) if (Date.now() - t > 30 * 864e5) delete seen1[id];
  try {
    localStorage.setItem("scalex-clip-opened", JSON.stringify(seen1));
  } catch {}
  const mine = new Set(media.map((m) => m.small && new URL(m.small, location.href).href));
  for (const q of await box.keys()) {
    const id = Object.keys(seen1).find((p) => q.url.includes("/" + p + "/"));
    if (!id || (id === Store.id && !mine.has(q.url))) await box.delete(q);
  }
}
function filesIn(L = []) {
  Store.files = L;
  for (const f of L) fileIn(f);
  const ids = new Set(L.map((f) => f.id));
  for (let i = media.length - 1; i >= 0; i--) {
    const m = media[i];
    if (m.of || m.local || m.up || m.refused || ids.has(m.id)) continue;
    // Still on the timeline: it stays in the list as missing, with its name, so it can be added again.
    if (timesUsed(m)) {
      if (!m.lost) m.why = T("This file isn't here. Add it again");
      m.lost = true;
    } else media.splice(i, 1);
  }
  changed();
  watchFiles();
}
let filesT = null;
/** Asks again every few seconds, but only while a file is being read, or while the phone dialog is open. */
function watchFiles(force) {
  clearTimeout(filesT);
  if (
    !force &&
    !watchFiles.open &&
    !media.some((m) => !m.up && ["issued", "uploaded", "reading"].includes(m.status))
  )
    return;
  filesT = setTimeout(async () => {
    if (document.visibilityState === "hidden") return watchFiles(true);
    const r = await ask(Store.api + "/files");
    if (r.ok) filesIn(r.data.files);
    else watchFiles(true);
  }, 4000);
}
/** Rating, tags, folder, name, colour: kept with the file. */
function setFile(m, set) {
  noteShelf(m);
  if (m.of && "ai" in set) setFile(src(m.of), { ai: set.ai });
  if (m.of || m.local || m.refused) return soon();
  const out = {};
  for (const k of ["rating", "bin", "name", "colour", "ai"]) if (k in set) out[k] = set[k];
  if ("note" in set) out.note = set.note;
  if ("tags" in set) out.tags = [...m.tags, ...marksOf(m)];
  ask(Store.api + "/files", "POST", { action: "set", file_id: m.id, set: out }).then(
    (r) => !r.ok && note(T("Not kept: {1}", sayNo(r))),
  );
}
async function removeFile(m) {
  if (m.up) m.up = null;
  offShelf(m);
  dropCopy(m);
  if (m.of || m.local || m.refused) return soon();
  // The server looks at the saved document: it has to know first that the file is off the timeline.
  await saveNow();
  const r = await ask(Store.api + "/files", "POST", { action: "remove", file_id: m.id });
  if (!r.ok && r.status !== 404) {
    note(T("{1} is still in the library: {2}", fileName(m), sayNo(r)));
    const l = await ask(Store.api + "/files");
    if (l.ok) filesIn(l.data.files);
  }
}
/** A part of a clip under its own name. It is the same file, so nothing is sent. */
function partOf(of, from, to, name, id = "part-" + newId()) {
  const m = src(of);
  if (!m) return null;
  const p = {
    get strip() {
      return m.strip;
    },
    get wave() {
      return m.wave;
    },
    get move() {
      return m.move;
    },
    get url() {
      return m.url;
    },
    get el() {
      return m.el;
    },
    get buf() {
      return m.buf;
    },
    get lost() {
      return m.lost;
    },
    get why() {
      return m.why;
    },
    get coming() {
      return m.coming;
    },
    get dur() {
      return m.dur;
    },
    // Who made it is said of the whole file.
    get ai() {
      return m.ai;
    },
    set ai(v) {
      m.ai = v;
    },
    get aiMarked() {
      return m.aiMarked;
    },
    id,
    of: m.id,
    name,
    kind: m.kind,
    w: m.w,
    h: m.h,
    music: m.music,
    best: [[from, to]],
    bin: "Parts",
    tags: [],
    rating: 0,
    added: Date.now(),
  };
  media.unshift(p);
  return p;
}
/** A file that was taken away or couldn't be read gets a new one in its place, and everything done to it stays. */
act("again", (el) => {
  const m = src(el.dataset.id),
    i = Object.assign(document.createElement("input"), {
      type: "file",
      accept: { video: "video/*", image: "image/*", audio: "audio/*" }[m.kind],
    });
  i.onchange = async () => {
    if (!i.files[0]) return;
    const n = await importFile(i.files[0], { bin: m.bin });
    if (!n || n.lost || n.refused) return;
    if (n.kind !== m.kind) return note(T("That is another kind of file"));
    hold(T("Put {1} back", fileName(m)));
    for (const q of S.items)
      if (q.src === m.id) {
        q.src = n.id;
        if (n.dur && q.kind !== "text") fitFile(q);
      } else if (q.style?.pic === m.id) q.style.pic = n.id;
    keep();
    const said = { name: m.name, rating: m.rating, tags: m.tags, ai: !!m.ai };
    Object.assign(n, said);
    setFile(n, said);
    media.splice(media.indexOf(m), 1);
    removeFile(m);
    note(T("{1} is back in its place", fileName(m)));
  };
  i.click();
});

/* ── Sound, when it is needed ── */
const SOUND_ROOM = phone.matches ? 180e6 : 700e6;
let soundKeep = false;
/** The samples of a file's sound. Fetched and decoded the first time something needs them; the ones not heard for longest go when it gets full. */
function soundOf(m) {
  if (!m) return Promise.resolve(null);
  if (m.of) return soundOf(src(m.of));
  if (m.kind === "image" || m.quiet) return Promise.resolve(null);
  m.heard = performance.now();
  if (m.making) return m.making.then(() => m.buf);
  if (m.buf || m.lost || m.deaf) return Promise.resolve(m.buf || null);
  // Of a large film only the small copy is read whole, once the server has made it.
  const from =
    m.sound && SOUNDS[m.sound]
      ? "shelf"
      : m.file && m.file.size > EAR && m.small
        ? "small"
        : m.file
          ? "file"
          : m.url
            ? "url"
            : null;
  if (!from) return Promise.resolve(null);
  return (m.hearing ??= (async () => {
    try {
      let b;
      if (from === "shelf") b = await sndSoon(m.sound);
      else {
        const raw =
          from === "file"
            ? await m.file.arrayBuffer()
            : await fetch(from === "small" ? await copyOfSmall(m) : m.url).then((r) => {
                if (!r.ok) throw new Error(String(r.status));
                return r.arrayBuffer();
              });
        b = await audio().decodeAudioData(raw);
      }
      m.buf = b;
      if (!m.wave) m.wave = peaks(b);
      if (m.kind === "audio" && !m.beats) {
        m.beats = b.beats || beats(b.getChannelData(0), b.sampleRate);
        m.bpm = b.bpm || tempo(m.beats);
      }
      m.ready = true;
      soundRoom(m);
    } catch (e) {
      console.warn("sound", m.name, e);
      m.slow = (m.slow || 0) + 1;
      if (m.slow > 2) m.deaf = true;
    }
    m.hearing = null;
    changed();
    return m.buf || null;
  })());
}
function soundRoom(last) {
  if (soundKeep) return;
  const L = media
    .filter((m) => m.buf && !m.of && (m.url || m.sound) && m !== last && !m.finish)
    .sort((a, b) => (a.heard || 0) - (b.heard || 0));
  let sum = media.reduce(
    (s, m) => s + (m.of || !m.buf ? 0 : m.buf.length * 4 * m.buf.numberOfChannels),
    0,
  );
  for (const m of L) {
    if (sum < SOUND_ROOM) return;
    sum -= m.buf.length * 4 * m.buf.numberOfChannels;
    m.buf = null;
  }
}
/** Music on the timeline is read quietly after opening, because its beats are drawn there. */
async function hearMusic() {
  for (const m of [...media])
    if (m.music && !m.buf && timesUsed(m)) {
      await soundOf(m);
      await restFor(200);
    }
}

/* ── Full copies, for the finished video ── */
const noFull = (m) =>
  m?.full && !m.lost && (m.kind === "image" ? !m.fullEl : m.kind === "video" && !m.fullUrl);
/** Brings the full copy of every file a project uses to this device. tell(0..1). Returns the names of those that stayed small. */
const fullCopies = (P, tell, stop) =>
  bringFull([...new Set(P.items.map((i) => src(i.src)))].filter(noFull), tell, stop);
/** On a phone a clip's full copy is here only around the time it is drawn: all of them at once are more than its memory holds. */
async function fullNear(P, t, job) {
  if (!phone.matches) return;
  const near = (i, a) => !i.off && i.at < t + a && i.at + i.dur > t - 3,
    L = [...new Set(P.items.filter((i) => near(i, 0.5)).map((i) => src(i.src)))].filter(
      (m) => noFull(m) && !job.soft?.includes(m.name),
    );
  freeFull((m) => P.items.some((i) => src(i.src) === m && near(i, 3)));
  if (!L.length) return;
  const was = job.stage,
    small = await bringFull(
      L,
      (k) => {
        job.stage = T("Getting your clips, {1}%", Math.round(k * 100));
        job.show = true;
      },
      () => job.stop,
    );
  job.stage = was;
  (job.soft ??= []).push(...small);
}
/** Lets go of full copies: they are large, and only a file being made needs them. */
function freeFull(keepIt = () => false) {
  for (const m of media)
    if (!m.of && (m.fullUrl || m.fullEl) && !keepIt(m)) {
      if (m.fullUrl) URL.revokeObjectURL(m.fullUrl);
      m.fullUrl = m.fullEl = null;
    }
}
async function bringFull(L, tell, stop) {
  const small = [];
  for (const [n, m] of L.entries()) {
    let ok = false;
    for (let t = 0; t < 3 && !ok; t++) {
      if (stop?.()) return small;
      try {
        if (m.kind === "image") m.fullEl = await image(m.full);
        else {
          const r = await fetch(m.full);
          if (!r.ok || !r.body) throw new Error(String(r.status));
          const all = Number(r.headers.get("content-length")) || 0,
            got = [],
            g = r.body.getReader();
          let have = 0;
          for (;;) {
            const { done, value } = await g.read();
            if (done) break;
            if (stop?.()) {
              g.cancel();
              return small;
            }
            got.push(value);
            have += value.length;
            tell((n + (all ? have / all : 0.5)) / L.length);
          }
          m.fullUrl = URL.createObjectURL(new Blob(got, { type: "video/mp4" }));
        }
        ok = true;
        fetchedOne(m, "full");
      } catch {
        await restFor(900 * (t + 1));
      }
    }
    if (!ok) small.push(m.name);
    tell((n + 1) / L.length);
  }
  return small;
}

/* ── The finished video goes to ScaleX ── */
/** Why this finished file can't go to a post, or "". */
function useNo(j) {
  const f = j.files[0],
    L = Store.limits?.finish;
  if (!f?.video || f.ext !== "mp4") return T("Only an MP4 video can go on a post");
  if (!Store.can.use) return T("Your role can edit, but not put a video on a post");
  if (!L) return "";
  if (f.size > L.bytes)
    return T("A post takes {1} MB at most. Make a smaller file", Math.floor(L.bytes / 1048576));
  if (f.seconds < L.min_seconds - 0.05 || f.seconds > L.max_seconds + 0.05)
    return T("A post takes {1} to {2} seconds", L.min_seconds, L.max_seconds);
  if (Math.max(f.W, f.H) > L.max_side)
    return T("A post takes {1} dots on the long side. Choose 1080p", L.max_side);
  if (Math.min(f.W, f.H) < L.min_side) return T("This file is too small for a post");
  return "";
}
async function useInScaleX(j) {
  const no = useNo(j);
  if (no) return note(no);
  if (j.sending) return;
  const f = j.files[0];
  j.sending = { k: 0 };
  j.used = null;
  changed();
  const fail = (why) => {
    j.sending = null;
    j.useNo = why;
    note(why);
    changed();
  };
  if (!j.version) {
    if (!(await saveNow())) return fail(T("Save the project first. It isn't saved yet"));
    j.version = Store.version;
  }
  const g = await ask(Store.api + "/finish", "POST", {
    action: "grant",
    bytes: f.size,
    content_type: "video/mp4",
    version: j.version,
  });
  if (!g.ok && !g.data.direct) return fail(sayNo(g));
  let done;
  try {
    const tell = (k) => {
      j.sending.k = k;
      changed();
    };
    if (g.data.token) {
      await toStore({ content_type: "video/mp4", ...g.data }, f.blob, tell);
      // "wait" is a check still at work; any other refusal gets two more tries.
      for (let n = 0, no = 0; n < 60 && no < 3; n++) {
        done = await ask(Store.api + "/finish", "POST", {
          action: "confirm",
          finish_id: g.data.finish_id,
        });
        if (done.status !== 0 && done.status !== 409 && done.status !== 503) break;
        if (!done.data.wait) no++;
        await restFor(3000);
      }
      if (!done.ok) return fail(sayNo(done));
      done = done.data;
    } else {
      const form = new FormData();
      form.append("file", new File([f.blob], "video.mp4", { type: "video/mp4" }));
      form.append("version", String(j.version));
      done = await sendXhr("POST", Store.api + "/finish", {}, form, (n) => tell(n / f.size));
    }
  } catch (e) {
    return fail(T("It didn't arrive: {1}. Press it again", e.message));
  }
  j.sending = null;
  j.useNo = "";
  j.used = done;
  changed();
  dialog(
    `<h2>${T("Your video is on the post")}</h2><p>${T("It is a draft like any other: read it over, then say yes to post it.")}</p><div class="row"><a class="button go" href="${esc(done.href)}">${T("Open the post")}</a><button data-act="shut">${T("Stay here")}</button></div>`,
  ).className = "";
}
act("use-it", (el) => {
  const j = EX.jobs.find((x) => x.id === el.dataset.id);
  if (j) useInScaleX(j);
});

/* ── From the phone ── */
act("copy-link", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    note(T("Copied"));
  } catch {
    $("#link").select();
  }
});
function phoneDialog() {
  const d = dialog(
    `<h2>${T("From your phone")}</h2><p>${T("Open this page on your phone, signed in to ScaleX, and add your clips there. They arrive in this list by themselves.")}</p><div class="row"><input id="link" type="text" readonly value="${esc(location.href)}" aria-label="${T("Address of this page")}"><button class="go" data-act="copy-link">${T("Copy the address")}</button></div><p class="fact">${T("It is also in your list under Ads and videos, Edit your own clips.")}</p>`,
  );
  d.className = "";
  watchFiles.open = true;
  watchFiles();
  d.addEventListener("close", () => (watchFiles.open = false), { once: true });
}

/* ── Opening ── */
/** Clips that hadn't arrived when a page was closed, with what was known of each by then. */
async function sleepers(project) {
  const [files, names, open] = await Promise.all([
      Shelf.do("files", "indexAll", "project", project),
      Shelf.do("names", "indexAll", "project", project),
      openPages(),
    ]),
    by = new Map((names || []).map((n) => [n.id, n]));
  // Another page that is still open is sending its own.
  return (files || []).map((f) => ({ ...f, ...by.get(f.id) })).filter((f) => !open(f.page));
}
/** A copy left by another page is taken over: it is this page's own from now on. */
async function takeOver(d) {
  if (await keepHere(docNow().text, false)) await Shelf.do("drafts", "delete", d.id);
}
/** Changes kept on this device that are in no save: one line each, to put on the timeline or to throw away. */
function leftDialog() {
  const L = Store.left || [];
  if (!L.length) return;
  dialog(
    `<h2>${T("Changes that were never saved")}</h2><p>${T("They were made in another window and are kept on this device. Putting one here makes it a new step, so Undo and History still have the one you see now.")}</p><ul class="left">${L.map((d) => `<li><span>${esc(T("{1}, kept at {2}", d.title, hour(d.at)))}</span><button class="tog" data-act="left-use" data-id="${esc(d.id)}">${T("Put it here")}</button><button class="tog" data-act="left-drop" data-id="${esc(d.id)}">${T("Throw it away")}</button></li>`).join("")}</ul>`,
  ).className = "";
}
act("left", leftDialog);
act("left-use", async (el) => {
  const d = Store.left.find((q) => q.id === el.dataset.id);
  if (!d) return;
  // What is here now gets its place in History first.
  if (!(await saveNow())) return note(T("Save this one first. It isn't saved yet"));
  hold(T("Changes from another window"));
  docIn(JSON.parse(d.text));
  keep();
  await takeOver(d);
  Store.left = Store.left.filter((q) => q !== d);
  $("#dlg").close();
  note(T("They are on the timeline now. Undo brings the other one back"));
});
act("left-drop", async (el) => {
  await Shelf.do("drafts", "delete", el.dataset.id);
  Store.left = Store.left.filter((q) => q.id !== el.dataset.id);
  Store.left.length ? leftDialog() : $("#dlg").close();
});
async function openProject() {
  const [r, left, files] = await Promise.all([ask(Store.api), leftBehind(), sleepers(Store.id)]);
  if (!r.ok) {
    const draft = left[0];
    if (r.status === 0 && draft) {
      // No line, but the work is here: open it, and save when the line is back.
      $("#name").value = draft.title;
      for (const f of draft.files || []) fileIn(f);
      Store.files = draft.files || null;
      for (const f of files) wake(f);
      docIn(JSON.parse(draft.text));
      Store.version = draft.version;
      if (!draft.sent) await takeOver(draft);
      sayState("offline");
      soon(5000);
      later();
      return;
    }
    $("#load").textContent = sayNo(r);
    if (r.status === 0) {
      const again = document.createElement("button");
      again.textContent = T("Try again");
      again.onclick = () => location.reload();
      $("#load").append(" ", again);
    } else gone(r);
    return false;
  }
  const { project, files: known, limits, can } = r.data;
  Store.limits = limits || null;
  Store.can = can || Store.can;
  $("#name").value = project.title;
  $("#name").readOnly = !Store.can.edit;
  Store.files = known;
  for (const f of known) fileIn(f);
  for (const f of files)
    wake(
      f,
      known.find((k) => k.id === f.file_id),
    );
  Store.version = project.version;
  const unsent = left.filter(
      (d) => !d.sent && Store.can.edit && inOrder(JSON.parse(d.text)) !== inOrder(project.doc),
    ),
    draft = unsent[0],
    mine = !!draft;
  Store.left = unsent.slice(1);
  for (const d of left)
    if (Store.can.edit && !unsent.includes(d)) Shelf.do("drafts", "delete", d.id);
  if (mine && draft.version >= project.version) {
    docIn(JSON.parse(draft.text));
    $("#name").value = draft.title;
    Store.saved = "";
    await takeOver(draft);
    sayState("saving");
    soon(400);
    note(T("Your last changes were kept on this device. They are back"));
  } else if (mine) {
    docIn(JSON.parse(draft.text));
    Store.version = draft.version;
    await takeOver(draft);
    clash({ version: project.version, updated_at: project.updated_at });
  } else {
    docIn(project.doc);
    Store.saved = docNow().text + titleNow();
    sayState(Store.can.edit ? "saved" : "look");
  }
  watchFiles();
  const lost = new Set(S.items.map((i) => i.src && src(i.src)).filter((m) => m?.lost)).size;
  if (lost)
    note(
      T(
        "Files missing from this video: {1}. They are striped on the timeline. Press Add it again beside each one under Clips",
        lost,
      ),
    );
  if (Store.left.length && !clashed) leftDialog();
  later();
  tidyCopies().catch(() => {});
}
/** A file that hadn't arrived when the page was closed goes on from here. known: what the server has under the name it gave it. */
function wake(f, known) {
  if (known && !["issued", "released"].includes(known.status)) return offShelf({ shelf: f.id });
  if (known) {
    // It has its place already: the bytes go back to it, so it isn't there twice.
    const m = src(known.id);
    Object.assign(m, {
      url: URL.createObjectURL(f.blob),
      file: f.blob,
      size: f.blob.size,
      lost: false,
      busy: null,
      why: "",
      coming: null,
    });
    (m.was ||= []).push(f.id);
    sendFile(m, f.blob, f.id, known.status === "issued");
    readFile(m, f.blob);
    return;
  }
  const m = {
    // Its place ran out: the document may say either name.
    id: f.file_id || f.id,
    was: f.file_id ? [f.id] : [],
    name: f.name,
    kind: f.kind,
    dur: 0,
    url: URL.createObjectURL(f.blob),
    file: f.blob,
    size: f.blob.size,
    best: [],
    wave: null,
    bin: f.bin,
    tags: (f.tags || []).filter((t) => !t.startsWith("~")),
    rating: f.rating || 0,
    ai: !!f.ai,
    added: f.added,
    // Not looked at yet when the page was closed: then reading it decides.
    music: f.tags?.includes("~music") || (f.looked ? false : undefined),
    voice: f.tags?.includes("~voice"),
  };
  for (const t of f.tags || []) {
    const k = MARK.exec(t);
    if (k) m[k[1]] = k[2];
  }
  media.unshift(m);
  sendFile(m, f.blob, f.id);
  readFile(m, f.blob);
}
const later = () => {
  fit();
  warmUp();
  setTimeout(hearMusic, 1500);
};
