// The left side: your files, and the viewer that picks the part of a clip to use.
const lib = {
  q: "",
  bin: "All",
  sort: "added",
  grid: false,
  only: "all",
  pick: null,
  in: 0,
  out: 2,
};
const SORTS = {
  added: ["Newest", (a, b) => b.added - a.added],
  name: ["Name", (a, b) => a.name.localeCompare(b.name)],
  dur: ["Longest", (a, b) => (b.dur || 0) - (a.dur || 0)],
  rating: ["Best rated", (a, b) => b.rating - a.rating],
  move: [
    "Most movement",
    (a, b) => Math.max(0, ...(b.move || [])) - Math.max(0, ...(a.move || [])),
  ],
  light: ["Brightest", (a, b) => (b.light ?? 0) - (a.light ?? 0)],
};
const KINDS = [
  ["all", "Everything"],
  ["video", "Videos"],
  ["image", "Pictures"],
  ["audio", "Sound"],
  ["unused", "Not used yet"],
  ["best", "4 stars and up"],
];
const timesUsed = (m) =>
  S.items.filter(
    (i) =>
      (i.src === (m.of || m.id) &&
        (!m.of || (i.in >= m.best[0][0] - 0.05 && i.in < m.best[0][1]))) ||
      i.style?.pic === m.id,
  ).length;
const libList = () => {
  const q = foldText(lib.q);
  return media
    .filter(
      (m) =>
        (lib.bin === "All" || m.bin === lib.bin) &&
        (lib.only === "all" ||
          m.kind === lib.only ||
          (lib.only === "unused" && !timesUsed(m)) ||
          (lib.only === "best" && m.rating > 3)) &&
        (!q ||
          foldText(
            `${fileName(m)} ${m.tags.join(" ")} ${m.bin} ${T(m.bin)} ${m.note || ""}`,
          ).includes(q)),
    )
    .sort(SORTS[lib.sort][1]);
};
const starsOf = (m) =>
  `<span class="rate" role="group" aria-label="${T("Rating")}">${[1, 2, 3, 4, 5].map((n) => `<button data-run="media.set" data-args="${attr({ src: m.id, set: { rating: m.rating === n ? 0 : n } })}" class="${m.rating >= n ? "on" : ""}" aria-label="${T("{1} stars", T(n))}">${I.star}</button>`).join("")}</span>`;
const SOURCES = [
  ["phone", "Phone", "phone"],
  ["voice", "Voice", "mic"],
  // Phones can't record their screen from a page, so they aren't offered it.
  ...(CAN_SCREEN ? [["screen", "Screen", "screen"]] : []),
  ["camera", "Camera", "camera"],
  ["make", "Plain|video", "made"],
];
function clipCard(m) {
  const facts = m.busy
      ? esc(m.busy)
      : m.lost
        ? esc(m.why || T("This file couldn't be read"))
        : [
            m.up?.no
              ? T("Only on this device: {1}", esc(m.up.no))
              : m.up
                ? T("Sending, {1}%", Math.round(m.up.k * 100))
                : "",
            m.w
              ? T(m.w > m.h ? "Wide|video" : m.w === m.h ? "Square" : "Tall|video") +
                (m.h >= 1000 || m.w >= 1000 ? " " + Math.min(m.w, m.h) + "p" : "")
              : "",
            m.kind === "audio"
              ? m.bpm
                ? T("{1} beats a minute", m.bpm)
                : ""
              : m.kind === "image"
                ? ""
                : m.wave || m.quiet === false
                  ? T("sound")
                  : m.unheard && m.quiet === undefined
                    ? ""
                    : T("no sound"),
            timesUsed(m) ? T("used {1}x", timesUsed(m)) : "",
          ]
            .filter(Boolean)
            .join(", "),
    r = m.best[0] || [0, Math.min(3, m.dur || 3)];
  return `<li class="clip${lib.pick === m.id ? " on" : ""}" draggable="true" data-drag="${attr({ cmd: "item.add", args: m.kind === "video" ? { src: m.id, in: r[0], dur: r[1] - r[0] } : { src: m.id } })}"><button class="thumb" data-act="open" data-id="${m.id}" aria-label="${T("Open {1}", esc(fileName(m)))}"><canvas data-clip="${m.id}"></canvas>${m.dur ? `<span>${fmt(m.dur)}</span>` : ""}</button><div class="about"><b>${esc(fileName(m))}</b><small${m.lost || m.up?.no ? ' class="why"' : ` title="${facts}"`}>${facts}</small>${m.ai ? `<small>${T("Made by AI")}</small>` : ""}${lib.grid ? "" : m.move ? `<canvas class="move" data-move="${m.id}"></canvas>` : ""}${m.lost && !m.of ? `<button class="tog" data-act="again" data-id="${m.id}">${T("Add it again")}</button>` : m.up?.no ? `<button class="tog" data-act="up-again">${T("Try again")}</button>` : starsOf(m)}</div>${m.lost ? "" : `<button class="ic" data-act="clip-add" data-id="${m.id}" aria-label="${T("Add {1} to the timeline", esc(fileName(m)))}">${I.plus}</button>`}<button class="ic" data-act="clip-menu" data-id="${m.id}" aria-label="${T("More for {1}", esc(fileName(m)))}">${I.more}</button></li>`;
}
panel({
  id: "clips",
  name: "Clips",
  icon: I.media,
  where: "left",
  order: 10,
  html() {
    const bins = ["All", ...new Set(media.map((m) => m.bin))],
      L = libList();
    return `${noneNow() ? `<p class="fact bad none-now">${esc(noneNow())}</p>` : ""}<div class="drop" data-act="browse" role="button" tabindex="0" aria-label="${T("Add files from this computer")}"><i>${I.drop}</i><p><b>${phone.matches ? T("Choose files") : T("Drop anything here")}</b><small>${phone.matches ? T("Choose videos, photos or music from this phone, or record something now.") : T("Videos, photos, logos, music. Or click to browse.")}</small></p></div><div class="sources">${SOURCES.map(([k, n, i]) => `<button data-act="from" data-from="${k}"${Rec.on && Rec.what === k ? ' class="rec"' : ""}>${I[i]}<span>${Rec.on && Rec.what === k ? T("Stop") : T(n)}</span></button>`).join("")}</div>
    <div class="find">${I.find}<input data-lib="q" id="libq" value="${esc(lib.q)}" placeholder="${T("Search {1} files", media.length)}" aria-label="${T("Search your files")}"><button class="ic" data-act="lib-view" aria-label="${lib.grid ? T("Show as a list") : T("Show as pictures")}">${lib.grid ? I.list : I.grid}</button></div>
    <div class="cats" role="tablist">${bins.map((b) => `<button role="tab" data-act="bin" data-id="${esc(b)}" aria-selected="${lib.bin === b}">${esc(T(b))}</button>`).join("")}</div>
    <div class="sorts"><select data-lib="only" aria-label="${T("Show")}">${KINDS.map(([k, n]) => `<option value="${k}"${lib.only === k ? " selected" : ""}>${T(n)}</option>`).join("")}</select><select data-lib="sort" aria-label="${T("Sort by")}">${Object.entries(
      SORTS,
    )
      .map(
        ([k, s]) => `<option value="${k}"${lib.sort === k ? " selected" : ""}>${T(s[0])}</option>`,
      )
      .join("")}</select></div>
    <ul class="clips${lib.grid ? " grid" : ""}">${L.map(clipCard).join("") || `<li class="none">${T("Nothing here yet")}</li>`}</ul>`;
  },
  paint(root) {
    for (const c of $$("[data-clip]", root)) paintClip(c, null);
    for (const c of $$("[data-move]", root)) paintMove(c);
  },
});
/** One sharp frame of a video for its card, taken once from the file. The small strip stands in until it is there. */
const posters = new Map();
function poster(m) {
  const have = posters.get(m.id);
  if (have) return have.c;
  if (m.kind !== "video" || !m.url) return null;
  const keep1 = {};
  posters.set(m.id, keep1);
  const el = document.createElement("video");
  el.crossOrigin = "anonymous";
  el.muted = true;
  el.playsInline = true;
  el.preload = "auto";
  el.onloadeddata = () => {
    el.onseeked = () => {
      const c = document.createElement("canvas"),
        w = el.videoWidth,
        h = el.videoHeight,
        q = Math.max(264 / w, 184 / h);
      c.width = 264;
      c.height = 184;
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      g.drawImage(el, (264 - w * q) / 2, (184 - h * q) * 0.42, w * q, h * q);
      keep1.c = c;
      el.onseeked = null;
      el.removeAttribute("src");
      el.load();
      changed();
    };
    el.currentTime = m.best[0] ? m.best[0][0] + 0.4 : m.dur / 2;
  };
  el.src = m.url;
  return null;
}
function paintClip(c, k) {
  const m = src(c.dataset.clip),
    r = Math.min(2, devicePixelRatio || 1),
    W = Math.round(c.clientWidth * r),
    H = Math.round(c.clientHeight * r),
    id = `${m?.id}|${W}|${k}|${!!m?.strip}|${!!m?.wave}|${k == null && !!(m && poster(m))}`;
  if (!m || !W || c._was === id) return;
  c._was = id;
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#0c1610";
  g.fillRect(0, 0, W, H);
  const sharp = k == null && poster(m);
  if (sharp) {
    const q = Math.max(W / 264, H / 184);
    g.imageSmoothingQuality = "high";
    g.drawImage(sharp, (W - 264 * q) / 2, (H - 184 * q) / 2, 264 * q, 184 * q);
  } else if (m.strip) {
    const s = m.strip,
      f = clamp(
        Math.floor((k ?? (m.best[0] ? (m.best[0][0] + 0.4) / m.dur : 0.5)) * s.n),
        0,
        s.n - 1,
      ),
      q = Math.max(W / s.tw, H / s.img.height);
    g.drawImage(
      s.img,
      f * s.tw,
      0,
      s.tw,
      s.img.height,
      (W - s.tw * q) / 2,
      (H - s.img.height * q) / 2,
      s.tw * q,
      s.img.height * q,
    );
    if (k != null) {
      g.fillStyle = "#ff6a4d";
      g.fillRect(k * W - r, 0, 2 * r, H);
    }
  } else if (m.wave) {
    g.fillStyle = m.music ? "#c5a4ea" : "#7fc6d6";
    const n = Math.floor(W / (3 * r));
    for (let i = 0; i < n; i++) {
      const v = (m.wave[Math.floor((i / n) * m.wave.length)] || 0) * H * 0.42 + r;
      g.fillRect(i * 3 * r, H / 2 - v, 2 * r, v * 2);
    }
  }
}
function paintMove(c) {
  const m = src(c.dataset.move),
    r = devicePixelRatio || 1,
    W = c.clientWidth,
    H = 18;
  if (!W || c._was === W + m.id) return;
  c._was = W + m.id;
  c.width = W * r;
  c.height = H * r;
  const g = c.getContext("2d");
  g.scale(r, r);
  for (const [a, b] of m.best) {
    g.fillStyle = "rgba(57,217,138,.28)";
    g.fillRect((a / m.dur) * W, 0, ((b - a) / m.dur) * W, H);
  }
  g.strokeStyle = "#cfe3d7";
  g.lineWidth = 1.3;
  g.beginPath();
  m.move.forEach((v, i) => {
    const x = (i / Math.max(1, m.move.length - 1)) * W,
      y = H - 2 - Math.min(1, v * 1.5) * (H - 4);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  });
  g.stroke();
}
/* Skimming: run the pointer over a clip to look through it. */
document.addEventListener("pointermove", (e) => {
  const b = e.target.closest?.(".thumb"),
    c = b?.querySelector("[data-clip]");
  if (c) {
    const r = b.getBoundingClientRect();
    paintClip(c, clamp((e.clientX - r.left) / r.width, 0, 0.999));
  }
});
document.addEventListener("pointerout", (e) => {
  const c = e.target.closest?.(".thumb")?.querySelector("[data-clip]");
  if (c) paintClip(c, null);
});
document.addEventListener("input", (e) => {
  const k = e.target.dataset?.lib;
  if (k) {
    lib[k] = e.target.value;
    changed();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.target.dataset?.act === "browse" && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    $("#file").click();
  }
});
act("browse", () => $("#file").click());
act("bin", (el) => {
  lib.bin = el.dataset.id;
  changed();
});
act("lib-view", () => {
  lib.grid = !lib.grid;
  changed();
});
act("from", (el) => {
  const k = el.dataset.from;
  if (k === "phone") return phone.matches ? $("#file").click() : phoneDialog();
  if (k === "make") return makeDialog();
  record(k);
});
/** What can be done with one file of the library. */
act("clip-menu", (el) => {
  const m = src(el.dataset.id),
    was = menu?.dataset.name === m.id;
  closeMenu();
  if (was) return;
  menu = document.createElement("div");
  menu.className = "menu";
  menu.dataset.name = m.id;
  menu.innerHTML = [
    ["open", T("Open it")],
    ["clip-name", T("Change its name")],
    ["clip-bin", T("Move it to a folder")],
    ...(m.kind === "audio"
      ? [["clip-music", m.music ? T("It isn't music") : T("It is music")]]
      : []),
    ...(m.kind !== "audio" && !m.aiMarked
      ? [["clip-ai", m.ai ? T("Remove the AI mark") : T("Mark as made by AI")]]
      : []),
    ["clip-out", T("Take it out of the project")],
  ]
    .map(([a, n]) => `<button data-act="${a}" data-id="${m.id}"><span>${n}</span></button>`)
    .join("");
  document.body.append(menu);
  const r = el.getBoundingClientRect();
  menu.style.left = clamp(r.right - menu.offsetWidth, 4, innerWidth) + "px";
  menu.style.top = clamp(r.bottom + 2, 4, innerHeight - menu.offsetHeight - 4) + "px";
});
act("clip-name", (el) => {
  const m = src(el.dataset.id);
  askName(T("Name of this file"), fileName(m), (name) => {
    if (name && name !== fileName(m))
      run("media.set", { src: m.id, set: { name: name.slice(0, 60) } });
  });
});
act("clip-bin", (el) => {
  const m = src(el.dataset.id);
  askName(T("Folder"), T(m.bin), (bin) => {
    if (!bin) return;
    // A folder typed the way the page shows it is that folder, not a second one of the same name.
    const same = [...new Set(media.map((q) => q.bin))].find((b) => T(b) === bin);
    run("media.set", { src: m.id, set: { bin: same || bin.slice(0, 40) } });
  });
});
act("clip-music", (el) => {
  const m = src(el.dataset.id);
  m.music = !m.music;
  run("media.set", { src: m.id, set: { tags: m.tags } });
});
act("clip-ai", (el) => {
  const m = src(el.dataset.id);
  run("media.set", { src: m.id, set: { ai: !m.ai } });
});
act("clip-out", (el) => run("media.remove", { src: el.dataset.id }));
function makeDialog() {
  const d = dialog(
      `<h2>${T("Make a background")}</h2><div class="row"><label class="pick">${T("First")} <input type="color" id="mk-a" value="#145530"></label><label class="pick">${T("Second")} <input type="color" id="mk-b" value="#0e1a13"></label></div><ul class="made">${Object.entries(
        MAKES,
      )
        .map(
          ([k, m]) =>
            `<li><button data-made="${k}"><canvas width="108" height="150"></canvas><span>${T(m[0])}</span></button></li>`,
        )
        .join("")}</ul>`,
    ),
    draw = () =>
      $$("[data-made]", d).forEach((b) => {
        const g = b.querySelector("canvas").getContext("2d");
        g.setTransform(1, 0, 0, 1, 0, 0);
        MAKES[b.dataset.made][1](g, 108, 150, [$("#mk-a").value, $("#mk-b").value]);
      });
  d.className = "";
  draw();
  d.oninput = draw;
  d.onclick = (e) => {
    const b = e.target.closest("[data-made]");
    if (b) {
      run("media.make", { kind: b.dataset.made, colours: [$("#mk-a").value, $("#mk-b").value] });
      d.close();
    }
  };
}
$("#file").addEventListener("change", (e) => {
  [...e.target.files].forEach((f) =>
    /\.(json|cube|srt|vtt)$/i.test(f.name) ? other(f) : importFile(f),
  );
  e.target.value = "";
});
/** A project, a colour table or captions: each has its own reader, which listens for it. */
const other = (f) => document.dispatchEvent(new CustomEvent("otherfile", { detail: f }));
document.addEventListener("dragover", (e) => {
  e.preventDefault();
  if (e.dataTransfer?.types?.includes("Files")) document.body.classList.add("dropping");
});
document.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("dropping");
});
document.addEventListener("drop", async (e) => {
  e.preventDefault();
  document.body.classList.remove("dropping");
  const all = [...(e.dataTransfer?.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean),
    files = [...(e.dataTransfer?.files || [])],
    walk = (x, bin) =>
      new Promise((ok) =>
        x.isFile
          ? x.file(
              (f) => ok([[f, bin]]),
              () => ok([]),
            )
          : x.createReader().readEntries(
              async (l) => ok((await Promise.all(l.map((q) => walk(q, x.name)))).flat()),
              () => ok([]),
            ),
      );
  for (const f of files) if (/\.(json|cube|srt|vtt)$/i.test(f.name)) other(f);
  const list = all.some((x) => x.isDirectory)
    ? (await Promise.all(all.map((x) => walk(x)))).flat()
    : files.map((f) => [f]);
  for (const [f, bin] of list)
    if (
      /^(video|audio|image)\//.test(f.type) ||
      /\.(mp4|m4v|mov|webm|mp3|wav|m4a|aac|ogg|flac|png|jpe?g|webp|hei[cf])$/i.test(f.name)
    )
      importFile(f, bin ? { bin } : {});
});
act("open", (el) => openClip(el.dataset.id));
act("clip-add", (el) => {
  const m = src(el.dataset.id),
    r = m.best[0];
  const n = run(
    "item.add",
    m.kind === "video"
      ? {
          src: m.id,
          in: m.id === lib.pick ? lib.in : (r?.[0] ?? 0),
          dur: m.id === lib.pick ? lib.out - lib.in : r ? r[1] - r[0] : undefined,
          at: S.t,
        }
      : { src: m.id, at: S.t },
  );
  if (n) pick(n.id);
});

/* ── The clip viewer: choose a part, then insert it, put it over what is there, or lay it on top ── */
const sv = $("#source");
function openClip(id) {
  const m = src(id);
  if (!m?.url && !m?.buf) return note(m?.why || m?.busy || T("Still reading that file"));
  lib.pick = id;
  delete $("#mon-src").dataset.none;
  const b = m.best[0];
  lib.in = b ? b[0] : 0;
  lib.out = b ? b[1] : Math.min(m.kind === "audio" ? m.dur : 3, m.dur || 3);
  $("#src-name").textContent = fileName(m);
  sv.poster = "";
  if (m.kind === "image") {
    sv.removeAttribute("src");
    sv.load();
    sv.poster = m.url;
  } else if (m.url) {
    sv.src = m.url;
    sv.onloadeddata = () => (sv.currentTime = lib.in);
  }
  sv.playbackRate = 1;
  paintSource();
  changed();
}
/** After opening a project its clips come back one by one: the viewer takes the first that is there. */
onChange(() => {
  if (lib.pick && src(lib.pick)) return;
  const m = window.READY && media.find((q) => q.url && !q.lost);
  if (m) openClip(m.id);
  else {
    lib.pick = null;
    $("#mon-src").dataset.none = "";
  }
});
function paintSource() {
  const c = $("#src-bar"),
    m = src(lib.pick);
  if (!m || !c.clientWidth) return;
  const r = devicePixelRatio || 1,
    W = c.clientWidth,
    H = c.clientHeight,
    D = m.dur || 3;
  c.width = W * r;
  c.height = H * r;
  const g = c.getContext("2d");
  g.scale(r, r);
  const x = (t) => (t / D) * W;
  if (m.strip) {
    const tw = (m.strip.tw / m.strip.img.height) * H;
    for (let i = 0; i * tw < W; i++) {
      const f = clamp(Math.floor(((i * tw) / W) * m.strip.n), 0, m.strip.n - 1);
      g.drawImage(m.strip.img, f * m.strip.tw, 0, m.strip.tw, m.strip.img.height, i * tw, 0, tw, H);
    }
  }
  if (m.wave) {
    g.fillStyle = m.strip ? "rgba(116,211,182,.85)" : "#c5a4ea";
    const h = m.strip ? 12 : H;
    for (let i = 0; i < W; i += 2) {
      const v = (m.wave[Math.floor((i / W) * m.wave.length)] || 0) * h * 0.5;
      g.fillRect(i, H - h / 2 - v, 1.3, v * 2 + 0.6);
    }
  }
  g.fillStyle = "rgba(12,22,16,.74)";
  g.fillRect(0, 0, x(lib.in), H);
  g.fillRect(x(lib.out), 0, W, H);
  g.fillStyle = "#39d98a";
  for (const [a, b] of m.best) g.fillRect(x(a), 0, x(b) - x(a), 3);
  g.strokeStyle = "#fff";
  g.lineWidth = 2;
  g.strokeRect(x(lib.in) + 1, 1, x(lib.out) - x(lib.in) - 2, H - 2);
  g.fillStyle = "#ff6a4d";
  g.fillRect(x(sv.currentTime || lib.in) - 1, 0, 2, H);
  $("#src-range").textContent = T(
    "{1} to {2}, {3}",
    tc(lib.in),
    tc(lib.out),
    secs(lib.out - lib.in),
  );
}
sv.addEventListener("timeupdate", () => {
  if (!sv.paused && sv.currentTime >= lib.out) {
    sv.pause();
    sv.currentTime = lib.in;
  }
  paintSource();
});
sv.addEventListener("seeked", paintSource);
for (const n of ["play", "pause"])
  sv.addEventListener(n, () => $("#src-play").classList.toggle("on", !sv.paused));
{
  const c = $("#src-bar");
  let side = null;
  const D = () => src(lib.pick)?.dur || 3,
    to = (e) => {
      const r = c.getBoundingClientRect();
      return clamp(((e.clientX - r.left) / r.width) * D(), 0, D());
    };
  c.addEventListener("pointerdown", (e) => {
    c.setPointerCapture(e.pointerId);
    const t = to(e),
      px = c.clientWidth / D();
    side = Math.abs(t - lib.in) * px < 10 ? "in" : Math.abs(t - lib.out) * px < 10 ? "out" : "t";
    if (side === "t") sv.currentTime = t;
  });
  c.addEventListener("pointermove", (e) => {
    if (!side) {
      const px = c.clientWidth / D(),
        t = to(e);
      c.style.cursor =
        Math.min(Math.abs(t - lib.in), Math.abs(t - lib.out)) * px < 10 ? "ew-resize" : "default";
      return;
    }
    const t = to(e);
    if (side === "in") lib.in = Math.min(t, lib.out - 0.1);
    if (side === "out") lib.out = Math.max(t, lib.in + 0.1);
    sv.currentTime = t;
    paintSource();
  });
  for (const n of ["pointerup", "pointercancel"]) c.addEventListener(n, () => (side = null));
}
const srcArgs = () => {
  if (!src(lib.pick)) throw new Error(T("Open a clip first"));
  return { src: lib.pick, in: lib.in, dur: lib.out - lib.in, at: S.t };
};
cmd(
  "item.insert",
  "Insert a part of a clip at the playhead and push the rest along",
  {
    src: "s library id",
    in: "n start in the file",
    dur: "n seconds",
    at: "n? seconds on the timeline",
  },
  (a) => {
    const at = a.at ?? S.t,
      M = mainTrack().id,
      m = src(a.src);
    if (m.kind === "audio") return call("item.add", a);
    const u = on(M).find((i) => at > i.at + 0.07 && at < i.at + i.dur - 0.07);
    if (u) call("item.split", { id: u.id, at });
    const after = on(M).filter((i) => i.at >= at - 0.08);
    if (!S.magnet) for (const i of after) i.at += a.dur;
    const n = make(
      "clip",
      M,
      after.length ? at - 1e-4 : Math.max(at, S.magnet ? length() : at),
      a.dur,
      { src: a.src, in: a.in },
    );
    pack(null, n);
    return n;
  },
);
cmd(
  "item.overwrite",
  "Put a part of a clip over what is there, keeping the length of the video",
  {
    src: "s library id",
    in: "n start in the file",
    dur: "n seconds",
    at: "n? seconds on the timeline",
  },
  (a) => {
    const at = a.at ?? S.t,
      M = mainTrack().id,
      e = at + a.dur;
    for (const t of [at, e]) {
      const u = on(M).find((i) => t > i.at + 0.07 && t < i.at + i.dur - 0.07);
      if (u) call("item.split", { id: u.id, at: t });
    }
    S.items = S.items.filter((i) => i.tr !== M || i.at + i.dur <= at + 0.08 || i.at >= e - 0.08);
    const n = make("clip", M, at, a.dur, { src: a.src, in: a.in });
    pack();
    return n;
  },
);
cmd(
  "item.replace",
  "Swap the file of an item and keep everything done to it",
  { id: "s? item", src: "s library id", in: "n? start in the file" },
  (q) => {
    const a = theId(q),
      m = src(q.src);
    if (!m) throw new Error(T("That file isn't in the library"));
    if (m.lost)
      throw new Error(T("{1} isn't here any more. Add the file again first", fileName(m)));
    if (!a.src || m.kind === (a.kind === "sound" ? "image" : "audio"))
      throw new Error(T("Choose a file of the same kind: sound for sound, picture for picture"));
    a.src = m.of || m.id;
    a.in = q.in ?? m.best[0]?.[0] ?? 0;
    fitFile(a);
    return a;
  },
);
cmd(
  "media.part",
  "Keep this part of a clip as a file of its own",
  { src: "s library id", in: "n seconds", out: "n seconds", name: "s?" },
  (q) => {
    const m = src(q.src);
    if (!m) throw new Error(T("That file isn't in the library"));
    roomToKeep();
    partOf(m.of || m.id, q.in, q.out, q.name || T("{1}, part", fileName(m)));
  },
);
for (const [n, c] of [
  ["src-insert", "item.insert"],
  ["src-over", "item.overwrite"],
])
  act(n, () => {
    try {
      const i = run(c, srcArgs());
      if (i) {
        pick(i.id);
        seek(i.at + i.dur);
      }
    } catch (e) {
      note(T(e.message));
    }
  });
act("src-lay", () => {
  try {
    const i = run("item.add", {
      ...srcArgs(),
      tr: S.tracks.find((t) => t.kind === "video" && !t.main)?.id,
    });
    if (i) pick(i.id);
  } catch (e) {
    note(T(e.message));
  }
});
act("src-play", () => {
  if (sv.paused) {
    if (sv.currentTime >= lib.out - 0.05 || sv.currentTime < lib.in) sv.currentTime = lib.in;
    toggle(false);
    sv.play().catch(() => {});
  } else sv.pause();
});
act("src-in", () => {
  lib.in = Math.min(sv.currentTime, lib.out - 0.1);
  paintSource();
});
act("src-out", () => {
  lib.out = Math.max(sv.currentTime, lib.in + 0.1);
  paintSource();
});
cmd("source.in", "Clip viewer: start here", {}, () => ACT["src-in"](), {
  key: "shift+i",
  menu: "Mark",
  quiet: true,
});
cmd("source.out", "Clip viewer: end here", {}, () => ACT["src-out"](), {
  key: "shift+o",
  menu: "Mark",
  quiet: true,
});
cmd("source.insert", "Insert the chosen part", {}, () => ACT["src-insert"](), {
  key: ",",
  menu: "Clip",
  quiet: true,
});
cmd("source.over", "Overwrite with the chosen part", {}, () => ACT["src-over"](), {
  key: ".",
  menu: "Clip",
  quiet: true,
});
cmd(
  "source.part",
  "Keep the chosen part as its own file",
  {},
  () => call("media.part", { src: lib.pick, in: lib.in, out: lib.out }),
  { menu: "Clip", quiet: true },
);
cmd(
  "source.find",
  "Find this shot in the library",
  {},
  () => {
    const a = selected() || shotAt(S.t);
    if (a?.src) {
      openClip(a.src);
      lib.in = a.in;
      lib.out = a.in + Math.max(0.1, a.kind === "clip" ? used(a) : a.dur);
      paintSource();
      UI.left = "clips";
    }
  },
  { key: "f", menu: "Clip", quiet: true },
);
cmd("file.add", "Add files", {}, () => $("#file").click(), {
  key: "ctrl+i",
  menu: "File",
  quiet: true,
});
cmd("file.voice", "Record a voice", {}, () => void record("voice"), { menu: "File", quiet: true });
cmd("file.screen", "Record the screen", {}, () => void record("screen"), {
  menu: "File",
  quiet: true,
});
cmd("file.make", "Make a background", {}, makeDialog, { menu: "File", quiet: true });
