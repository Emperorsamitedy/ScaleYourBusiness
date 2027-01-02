// The screen's own parts: panels, rows, shelves of cards, menus and presses. Every panel is a string of HTML plus a paint function.
const ACT = {};
const act = (name, f) => (ACT[name] = f);
const UI = { left: "clips", right: "set", sheet: null, shelf: {}, open: {} };
const fmt = (t) => (t < 60 ? num(t, 1) + " s" : Math.floor(t / 60) + ":" + two(Math.round(t % 60)));
const attr = (o) => esc(JSON.stringify(o));
/** Sets a value the way a person means it: on a graph it changes the point here, otherwise the plain setting. */
function tweak(it, path, v) {
  const ks = it.keys?.[path];
  if (ks?.length) {
    const l = clamp(S.t - it.at, 0, it.dur),
      k = ks.find((q) => Math.abs(q.t - l) < 0.6 / FPS);
    if (k) k.v = v;
    else {
      ks.push(key(l, v));
      ks.sort((a, b) => a.t - b.t);
    }
  } else setBase(it, path, v);
  if (path === "speed") fitFile(it);
}
const here = (it, path) => val(it, path, clamp(S.t - it.at, 0, it.dur));

/* Rows. data-path names the setting, data-on says whose: an item id, "track:<id>" or "master"; the picked item when left out. */
const owner = (el) => {
  const o = el.closest("[data-on]")?.dataset.on;
  if (!o) return selected();
  return o === "master" ? S.master : o.startsWith("track:") ? track(o.slice(6)) : item(o);
};
/** A slider with a number you can type, a diamond that adds a point here and a button that opens its graph. */
function row(it, path, name) {
  const m = meta(it, path),
    v = it.at == null ? getBase(it, path) : here(it, path),
    [a, b] = m.soft || [m.min, m.max],
    ks = it.keys?.[path],
    l = S.t - it.at,
    can = it.keys && typeof m.base === "number" && !m.still;
  return `<div class="kr"><label class="sl"><span>${esc(T(name || m.name))}</span><input type="range" data-path="${path}" min="${a}" max="${b}" step="${m.step}" value="${esc(v)}"></label><input class="num" data-num="${path}" value="${esc(m.unit(v))}" aria-label="${T("{1}, number", esc(T(name || m.name)))}">${can ? `<button class="ic dia${ks?.some((k) => Math.abs(k.t - l) < 0.6 / FPS) ? " on" : ks?.length ? " has" : ""}" data-key="${path}" aria-label="${T("Add a point for {1} here", esc(T(name || m.name)))}">${I.dia}</button><button class="ic" data-graph="${path}" aria-label="${T("Show the graph for {1}", esc(T(name || m.name)))}">${I.graph}</button>` : ""}</div>`;
}
/** A row for any effect setting: slider, colour, list or switch, by what its definition says. */
function anyRow(it, path, d, name) {
  const v = getBase(it, path);
  if (typeof d.base === "string" && d.base[0] === "#")
    return `<div class="kr"><label class="sl"><span>${esc(T(name || d.name))}</span><input type="color" data-path="${path}" value="${esc(v)}"></label></div>`;
  if (d.options) return pickRow(T(name || d.name), path, d.options, v);
  if (typeof d.base === "boolean") return checkRow(T(name || d.name), path, v);
  return row(it, path, T(name || d.name));
}
const pickRow = (name, path, options, v) =>
  `<div class="kr"><label class="sl"><span>${esc(T(name))}</span><select data-path="${path}">${options
    .map((o) => {
      const [k, n] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(k)}"${String(k) === String(v) ? " selected" : ""}>${esc(T(n))}</option>`;
    })
    .join("")}</select></label></div>`;
const checkRow = (name, path, v) =>
  `<label class="ck"><input type="checkbox" data-path="${path}"${v ? " checked" : ""}><span>${esc(T(name))}</span></label>`;
const fold = (id, title, body, open = true, tools = "") =>
  `<details class="fold" data-fold="${id}"${(UI.open[id] ?? open) ? " open" : ""}><summary>${I.chev}<b>${esc(T(title))}</b>${tools}</summary>${body}</details>`;
const btn = (name, command, args = {}, more = "") =>
  `<button data-run="${command}" data-args="${attr(args)}" ${more}>${T(name)}</button>`;
/** "30% left" and "30% darker" are typed and shown without a minus, in the page's own words. */
const saysMinus = (s) =>
  [T("{1} left", ""), T("{1} darker", "")].some((w) => String(s).includes(w.trim()));
function readNumber(s, m) {
  let v = parseFloat(String(s).replace(",", ".").replace("−", "-"));
  if (!isFinite(v)) return null;
  const u = m.unit(0.5);
  if (u.includes("%")) v /= 100;
  if (saysMinus(s)) v = -Math.abs(v);
  if (u.endsWith("dB")) v = Math.pow(10, v / 20);
  return clamp(v, m.min, m.max);
}

/* Shelves: long lists of cards with a search box, groups and favourites. */
const stars = new Set(
  (() => {
    try {
      return JSON.parse(localStorage.getItem("scalex-clip-stars")) || [];
    } catch {
      return [];
    }
  })(),
);
/** What a card is found by: its name, group, line below and tags, in English and as the page shows them. */
const findBy = (x) => {
  const L = [x.name, x.cat, x.sub, ...[x.tags || []].flat()].filter(Boolean);
  return foldText([...L.map((s) => s.own ?? s), ...L.map((s) => T(s))].join(" "));
};
/** shelf("effects", [{id, name, cat, sub}], {act: "fx-add", drag: (id) => ({cmd, args}), wide: false}); cards hold <canvas data-thumb="effects:<id>">. */
function shelf(id, list, o = {}) {
  const s = (UI.shelf[id] ??= { q: "", cat: "All" }),
    cats = [
      "All",
      ...(list.some((x) => stars.has(id + ":" + x.id)) ? ["Starred"] : []),
      ...new Set(list.map((x) => x.cat)),
    ],
    q = foldText(s.q);
  if (!cats.includes(s.cat)) s.cat = "All";
  const show = list.filter(
    (x) =>
      (s.cat === "All" || (s.cat === "Starred" ? stars.has(id + ":" + x.id) : x.cat === s.cat)) &&
      (!q || findBy(x).includes(q)),
  );
  const card = (x) =>
    `<li class="card${o.on === x.id ? " on" : ""}"${o.drag ? ` draggable="true" data-drag="${attr(o.drag(x.id))}"` : ""}><button class="face" data-act="${o.act}" data-id="${esc(x.id)}" aria-label="${esc(T(x.name))}"><canvas data-thumb="${id}:${esc(x.id)}"></canvas></button><span class="nm">${esc(T(x.name))}${x.sub ? `<small>${esc(T(x.sub))}</small>` : ""}</span><button class="ic star${stars.has(id + ":" + x.id) ? " on" : ""}" data-star="${id}:${esc(x.id)}" aria-label="${T("Star {1}", esc(T(x.name)))}">${I.star}</button></li>`;
  return `<div class="find">${I.find}<input data-shelf="${id}" value="${esc(s.q)}" placeholder="${esc(T(o.find) || T("Search {1}", list.length))}" aria-label="${T("Search")}"></div><div class="cats" role="tablist">${cats.map((c) => `<button role="tab" data-cat="${id}:${esc(c)}" aria-selected="${s.cat === c}">${esc(T(c))}</button>`).join("")}</div><ul class="cards${o.wide ? " wide" : ""}">${show.map(card).join("") || `<li class="none">${T('Nothing called "{1}"', esc(s.q))}</li>`}</ul>`;
}
/** kind -> (canvas, id, k 0..1 or null when still). Runs for cards that are on screen, and again and again while the pointer is over one. */
const THUMB = {};
const thumbs = new Map();
let hoverCard = null;
const seen = new IntersectionObserver(
  (es) => {
    for (const e of es) {
      thumbs.set(e.target, e.isIntersecting);
      if (e.isIntersecting) e.target.dataset.stale = 1;
    }
  },
  { rootMargin: "120px" },
);
function watchThumbs(root) {
  for (const c of root.querySelectorAll("canvas[data-thumb]"))
    if (!thumbs.has(c)) {
      thumbs.set(c, false);
      seen.observe(c);
    }
}
function paintThumb(c, k) {
  const [kind, ...r] = c.dataset.thumb.split(":");
  const w = Math.round(c.clientWidth * Math.min(2, devicePixelRatio || 1)),
    h = Math.round(c.clientHeight * Math.min(2, devicePixelRatio || 1));
  if (!w || !THUMB[kind]) return;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  try {
    THUMB[kind](c, r.join(":"), k);
  } catch (e) {
    if (!Pic.errors.includes(e.message)) {
      Pic.errors.push(e.message);
      console.error("card", c.dataset.thumb, e);
    }
  }
}
ticks.push((now) => {
  let n = 0;
  for (const [c, on] of thumbs) {
    if (!c.isConnected) {
      thumbs.delete(c);
      seen.unobserve(c);
      continue;
    }
    if (on && c.dataset.stale && n < (S.playing ? 1 : 4)) {
      delete c.dataset.stale;
      n++;
      paintThumb(c, null);
    }
  }
  if (hoverCard?.isConnected) paintThumb(hoverCard, ((now - hoverCard.since) % 1600) / 1600);
});
const staleThumbs = (kind) => {
  for (const c of thumbs.keys())
    if (!kind || c.dataset.thumb.startsWith(kind + ":") || c.dataset.thumb.startsWith(kind + "-"))
      c.dataset.stale = 1;
};
document.addEventListener("pointerover", (e) => {
  const c = e.target.closest?.(".card")?.querySelector("canvas[data-thumb]");
  if (c === hoverCard) return;
  if (hoverCard) hoverCard.dataset.stale = 1;
  hoverCard = c || null;
  if (c) c.since = performance.now();
});
/** The picture the cards try things on: the shot under the playhead, cut to the card's shape. */
function sample(w = 160, h = 100, other) {
  const a = other
      ? S.items.filter((i) => i.kind === "clip" && src(i.src)?.strip && i !== shotAt(S.t))[0]
      : shotAt(S.t),
    m = (a && src(a.src)) || media.find((x) => x.strip),
    k = "s" + (m?.id ?? "") + w + h;
  let c = sample.kept[k];
  if (c) return c;
  c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = other ? "#7d5b3a" : "#35503f";
  g.fillRect(0, 0, w, h);
  if (m?.strip) {
    const s = m.strip,
      f = Math.floor(s.n / 2),
      q = Math.max(w / s.tw, h / s.img.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(
      s.img,
      f * s.tw,
      0,
      s.tw,
      s.img.height,
      (w - s.tw * q) / 2,
      (h - s.img.height * q) / 2,
      s.tw * q,
      s.img.height * q,
    );
  }
  sample.kept[k] = c;
  return c;
}
sample.kept = {};

/* Filling panels without losing the place, the pointer or what is being typed. */
let typing = null;
/** Rows that run on to the side. They keep their place, and a mouse wheel moves them too. */
const SIDEWAYS = ".cats, .gtabs, .nodes, .stills, .strips, .desk > header";
document.addEventListener(
  "wheel",
  (e) => {
    const x = e.target.closest?.(SIDEWAYS + ", #tools, #bar");
    if (!x || x.scrollWidth <= x.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (e.ctrlKey || e.target.closest(".slot")) return;
    const was = x.scrollLeft;
    x.scrollLeft += e.deltaY;
    // At its end the wheel goes on with the page.
    if (x.scrollLeft !== was) e.preventDefault();
  },
  { passive: false },
);
function fill(el, html) {
  if (!el || el._h === html) return false;
  const q = document.activeElement,
    inside = el.contains(q),
    mark =
      inside &&
      (q.id
        ? "#" + CSS.escape(q.id)
        : [
            "data-shelf",
            "data-path",
            "data-num",
            "data-act",
            "data-run",
            "data-key",
            "data-cat",
            "data-side",
          ]
            .map(
              (n) =>
                q.hasAttribute(n) &&
                `[${n}="${CSS.escape(q.getAttribute(n))}"]${n === "data-path" ? `[type="${q.type}"]` : ""}`,
            )
            .find(Boolean)),
    v = inside && "value" in q ? q.value : null,
    c = inside && q.selectionStart,
    tops = [...el.querySelectorAll("[data-scroll]")].map((x) => [x.dataset.scroll, x.scrollTop]),
    lefts = [...el.querySelectorAll(SIDEWAYS)].map((x) => x.scrollLeft),
    top = el.scrollTop;
  el.innerHTML = html;
  el._h = html;
  for (const [k, t] of tops) {
    const x = el.querySelector(`[data-scroll="${k}"]`);
    if (x) x.scrollTop = t;
  }
  for (const [i, x] of [...el.querySelectorAll(SIDEWAYS)].entries())
    if (lefts[i]) x.scrollLeft = lefts[i];
  el.scrollTop = top;
  if (mark) {
    const n = el.querySelector(mark);
    if (n) {
      if (v != null && /^(text|search)$/.test(n.type || "") && !n.dataset.num) n.value = v;
      n.focus({ preventScroll: true });
      try {
        if (c != null) n.setSelectionRange(c, c);
      } catch {}
    }
  }
  watchThumbs(el);
  return true;
}
const byPlace = (w) =>
  Object.values(PANELS)
    .filter((p) => p.where === w)
    .sort((a, b) => a.order - b.order);
const wide = matchMedia("(min-width: 1100px)"),
  phone = matchMedia("(max-width: 700px)"),
  CAN_SCREEN = !!navigator.mediaDevices?.getDisplayMedia;
const shown = () => {
  const P = [];
  if (wide.matches) {
    P.push(["#left", PANELS[UI.left]], ["#right", PANELS[UI.right]]);
  } else if (UI.sheet && PANELS[UI.sheet])
    P.push([phone.matches ? "#sheet" : "#right", PANELS[UI.sheet]]);
  else if (!phone.matches) P.push(["#right", PANELS[UI.right]]);
  if (S.work === "colour" && PANELS.colour) P.push(["#deck", PANELS.colour]);
  if (S.work === "sound" && PANELS.mixer) P.push(["#deck", PANELS.mixer]);
  if (S.work === "export" && PANELS.export) P.push(["#page", PANELS.export]);
  return P;
};
function paint() {
  const app = $("#app");
  app.dataset.work = S.work;
  document.body.classList.toggle("sheet", !!UI.sheet && !wide.matches);
  for (const w of $$("[data-work-go]"))
    w.setAttribute("aria-selected", w.dataset.workGo === S.work);
  fill(
    $("#rail"),
    byPlace("left")
      .map(
        (p) =>
          `<button data-side="${p.id}" aria-pressed="${UI.left === p.id}">${p.icon}<span>${T(p.name)}</span></button>`,
      )
      .join(""),
  );
  fill(
    $("#rtabs"),
    byPlace("right")
      .map(
        (p) =>
          `<button role="tab" data-side="${p.id}" aria-selected="${(wide.matches ? UI.right : UI.sheet || UI.right) === p.id}">${T(p.name)}</button>`,
      )
      .join(""),
  );
  fill(
    $("#bar"),
    `<button data-work-go="edit" aria-pressed="${S.work === "edit" && !UI.sheet}">${I.edit}<span>${T("Timeline")}</span></button>` +
      [...byPlace("left"), ...byPlace("right"), PANELS.colour, PANELS.mixer, PANELS.export]
        .filter(Boolean)
        .map(
          (p) =>
            `<button data-side="${p.id}" aria-pressed="${UI.sheet ? UI.sheet === p.id : { colour: "colour", sound: "mixer", export: "export" }[S.work] === p.id}">${p.icon}<span>${T(p.name)}</span></button>`,
        )
        .join("") +
      `<button class="finds" data-run="help.find">${I.find}<span>${T("Find a tool")}</span></button>`,
  );
  // The one that is open slides into sight, once.
  const bar = $("#bar"),
    on = bar.querySelector('[aria-pressed="true"]');
  if (on && bar.dataset.on !== on.textContent) {
    bar.dataset.on = on.textContent;
    on.scrollIntoView({ block: "nearest", inline: "center" });
  }
  for (const [sel, p] of shown()) {
    const el = $(sel);
    if (!p || !el) continue;
    if (typing && el.contains(typing)) {
      p.paint?.(el);
      refreshRows(el);
      continue;
    }
    if (el.dataset.panel !== p.id) {
      el._h = null;
      el.scrollTop = 0;
      el.dataset.panel = p.id;
    }
    try {
      fill(el, p.html());
      p.paint?.(el);
    } catch (e) {
      console.error(p.id, e);
      el.textContent = "";
    }
  }
  $("#undo").disabled = !past.length;
  $("#redo").disabled = !future.length;
  if (document.activeElement !== $("#ratio")) $("#ratio").value = S.ratio;
  paintTools?.();
}
/** Numbers keep up while a slider is being pulled. */
function refreshRows(root) {
  for (const n of $$("[data-num]", root)) {
    if (n === document.activeElement) continue;
    const o = owner(n);
    if (o) {
      const m = meta(o, n.dataset.num);
      n.value = m.unit(o.at == null ? getBase(o, n.dataset.num) : here(o, n.dataset.num));
    }
  }
}
let painting = false;
onChange(() => {
  if (painting) return;
  painting = true;
  requestAnimationFrame(() => {
    painting = false;
    paint();
  });
});
const light = () => {
  S.dirty = true;
  onChange.light?.();
  for (const [sel, p] of shown()) {
    const el = $(sel);
    if (el && p) {
      p.paint?.(el);
      refreshRows(el);
      for (const r of $$("input[type=range][data-path]", el))
        if (r !== document.activeElement && r !== typing) {
          const o = owner(r);
          if (o) r.value = o.at == null ? getBase(o, r.dataset.path) : here(o, r.dataset.path);
        }
    }
  }
};
/** Opens a panel by its id, wherever it lives on this screen size. */
function show(id) {
  const p = PANELS[id];
  if (!p) return;
  if (p.where === "page" || p.where === "deck") {
    S.work = { colour: "colour", mixer: "sound", export: "export" }[id] || S.work;
    UI.sheet = null;
  } else if (wide.matches) UI[p.where] = id;
  else if (S.work === "export") {
    S.work = "edit";
    UI.sheet = id;
  } else UI.sheet = UI.sheet === id ? null : id;
  changed();
  setTimeout(resize, 30);
}
function work(w) {
  S.work = w;
  UI.sheet = null;
  if (w === "colour" && PANELS.looks) UI.left = "looks";
  if (w === "sound" && PANELS.sounds) UI.left = "sounds";
  if (w === "edit" && ["looks"].includes(UI.left)) UI.left = "clips";
  changed();
  setTimeout(resize, 30);
}

/* Presses */
document.addEventListener("click", (e) => {
  const d = e.target.closest?.(
    "[data-act],[data-run],[data-side],[data-work-go],[data-cat],[data-star],[data-key],[data-graph],[data-menu]",
  );
  if (!d) {
    closeMenu();
    return;
  }
  const s = d.dataset;
  if (s.star != null) {
    stars.has(s.star) ? stars.delete(s.star) : stars.add(s.star);
    try {
      localStorage.setItem("scalex-clip-stars", JSON.stringify([...stars].slice(-400)));
    } catch {}
    return changed();
  }
  if (s.cat != null) {
    const i = s.cat.indexOf(":");
    UI.shelf[s.cat.slice(0, i)].cat = s.cat.slice(i + 1);
    return changed();
  }
  if (s.key) {
    const a = owner(d);
    S.lane = s.key;
    return run("graph.point", { id: a.id, path: s.key });
  }
  if (s.graph) {
    S.lane = s.graph;
    return changed();
  }
  if (s.side) return show(s.side);
  if (s.workGo) return work(s.workGo);
  if (s.menu) return openMenu(d, s.menu);
  closeMenu();
  if (s.run) return void run(s.run, s.args ? JSON.parse(s.args) : {});
  if (s.act) {
    if (e.target.closest("summary")) e.preventDefault();
    ACT[s.act]?.(d, e);
    // A menu opened with the keyboard starts on its first line.
    if (menu && !e.detail) menu.querySelector("button")?.focus();
  }
});
document.addEventListener(
  "toggle",
  (e) => {
    const f = e.target.dataset?.fold;
    if (f) {
      UI.open[f] = e.target.open;
      const h = e.target.closest("[data-panel]");
      if (h) h._h = null;
      if (e.target.open) {
        watchThumbs(e.target);
        for (const [sel, p] of shown()) p?.paint?.($(sel));
      }
    }
  },
  true,
);
document.addEventListener("input", (e) => {
  const t = e.target,
    d = t.dataset;
  if (d.shelf) {
    UI.shelf[d.shelf].q = t.value;
    return changed();
  }
  if (!d.path) return;
  const o = owner(t);
  if (!o) return;
  hold(T(meta(o, d.path).name));
  typing = t;
  const v =
    t.type === "checkbox"
      ? t.checked
      : t.type === "range" || typeof getBase(o, d.path) === "number"
        ? +t.value
        : t.value;
  o.at == null ? setBase(o, d.path, v) : tweak(o, d.path, v);
  light();
});
document.addEventListener("change", (e) => {
  const t = e.target,
    d = t.dataset;
  typing = null;
  if (d.num) {
    const o = owner(t),
      m = meta(o, d.num),
      v = readNumber(t.value, m);
    if (v != null) {
      hold(T(m.name));
      o.at == null ? setBase(o, d.num, v) : tweak(o, d.num, v);
    }
  }
  if (held != null) keep();
  else changed();
});
document.addEventListener("dblclick", (e) => {
  const t = e.target.closest?.("input[type=range][data-path]");
  if (!t) return;
  const o = owner(t);
  hold(T("Reset"));
  const b = meta(o, t.dataset.path).base;
  o.at == null ? setBase(o, t.dataset.path, b) : tweak(o, t.dataset.path, b);
  keep();
});
document.addEventListener("dragstart", (e) => {
  const c = e.target.closest?.("[data-drag]");
  if (!c) return;
  e.dataTransfer.setData("text/x-do", c.dataset.drag);
  e.dataTransfer.effectAllowed = "copy";
});

/* Menus and the command finder: every command in the editor, by name. */
let menu = null;
const closeMenu = () => {
  menu?.remove();
  menu = null;
  for (const b of $$("[data-menu]")) b.setAttribute("aria-expanded", false);
};
const keyName = (k) =>
  k
    .replace("ctrl", "Ctrl")
    .replace("shift", "Shift")
    .replace("alt", "Alt")
    .replace("ArrowLeft", "Left|key")
    .replace("ArrowRight", "Right|key")
    .replace("ArrowUp", "Up|key")
    .replace("ArrowDown", "Down|key")
    .replace(/^ $/, "Space|key")
    .split("+")
    .map((x) =>
      /^(.|f\d+)$/i.test(x) ? x.toUpperCase() : T(/^(Home|End|Delete)$/.test(x) ? x + "|key" : x),
    )
    .join("+");
const keyOf = (c) => {
  const k = KEYS.find((q) => q[1] === c);
  return k ? keyName(k[0]) : "";
};
const MENU_GROUPS = [
  ["Colour", /^(grade|look)\./],
  ["Sound", /^(sound|master|desk)\./],
  ["Effects", /^(fx|join|anim)\./],
  ["Words", /^(text|caption|shape)/],
  ["", /./],
];
function openMenu(b, name) {
  const was = menu?.dataset.name;
  closeMenu();
  if (was === name) return;
  menu = document.createElement("div");
  menu.className = "menu";
  menu.dataset.name = name;
  menu.setAttribute("role", "menu");
  const L = MENUS.filter((m) => m[0] === name),
    G = MENU_GROUPS.map(([n, re]) => [
      n,
      L.filter(([, c]) => MENU_GROUPS.find((q) => q[1].test(c))[0] === n),
    ]).filter((q) => q[1].length);
  menu.classList.toggle("wide", G.length > 1 && innerWidth > 900);
  menu.innerHTML = G.map(
    ([n, M]) =>
      `<div role="group" aria-label="${T(n || name)}">${G.length > 1 ? `<h4>${T(n || name)}</h4>` : ""}${M.map(([, c, t]) => `<button role="menuitem" data-run="${c}"><span>${esc(T(t))}</span><small>${keyOf(c)}</small></button>`).join("")}</div>`,
  ).join("");
  document.body.append(menu);
  const r = b.getBoundingClientRect();
  menu.style.left = clamp(r.left, 4, innerWidth - menu.offsetWidth - 4) + "px";
  menu.style.top = r.bottom + 2 + "px";
  b.setAttribute("aria-expanded", true);
  menu.querySelector("button")?.focus();
}
document.addEventListener("pointerover", (e) => {
  const b = e.target.closest?.("[data-menu]");
  if (menu && b && b.dataset.menu !== menu.dataset.name) openMenu(b, b.dataset.menu);
});
/** Where the keyboard was before a menu opened: closing the menu goes back there. */
let menuFrom = null;
document.addEventListener("focusin", (e) => {
  if (!e.target.closest(".menu")) menuFrom = e.target;
});
function leaveMenu() {
  closeMenu();
  if (menuFrom?.isConnected) menuFrom.focus({ preventScroll: true });
}
/** What a key does, in words. Keys that share a command say which of its choices they stand for. */
const keySays = (c, w) =>
  (c === "tool.set"
    ? T(TOOLS.find((t) => t[0] === w?.tool)?.[1])
    : c === "item.trimHere"
      ? w?.side === "start"
        ? T("Cut off everything before the playhead")
        : T("Cut off everything after the playhead")
      : c === "item.nudge"
        ? w?.by < 0
          ? T("Move one frame back")
          : T("Move one frame on")
        : null) || T(CMD[c].label || CMD[c].about);
function dialog(html) {
  const d = $("#dlg");
  d.innerHTML =
    html + `<button class="ic shut" data-act="shut" aria-label="${T("Close")}">${I.close}</button>`;
  d.showModal();
  return d;
}
act("shut", () => $("#dlg").close());
/** Lists every command with its keys; typing narrows it. Lex reads this same list. */
function finder() {
  const all = Object.values(CMD).filter((c) => !c.hidden),
    d = dialog(
      `<h2>${T("Find a tool")}</h2><input id="find-in" placeholder="${T("Type what you want to do")}" aria-label="${T("Find a tool")}" autocomplete="off"><ul id="find-list"></ul><p class="foot">${T("{1} commands, {2} effects, {3} transitions.", all.length, Object.keys(FX).length, Object.keys(JOINS).length)}</p>`,
    );
  d.className = "finder";
  const i = $("#find-in"),
    l = $("#find-list");
  let n = 0;
  const things = [
    ...all.map((c) => ({
      n: T(c.label || c.about),
      k: keyOf(c.name),
      f: () => run(c.name, {}),
      s: T(MENUS.find((m) => m[1] === c.name)?.[0]),
      t: c.name + " " + (c.label || "") + " " + c.about,
      off: Object.values(c.args).some((a) => !a.slice(0, 2).includes("?")),
    })),
    ...Object.values(FX).map((f) => ({
      n: T(f.name),
      s: T("Effect"),
      t: T("effect {1}", T(f.cat)) + " " + f.name,
      f: () => run("fx.add", { type: f.id }),
    })),
    ...Object.values(JOINS).map((f) => ({
      n: T(f.name),
      s: T("Transition"),
      t: T("transition {1}", T(f.cat)) + " " + f.name,
      f: () => ACT["join-set"]?.({ dataset: { id: f.id } }),
    })),
    ...Object.values(PANELS).map((p) => ({
      n: T("Open {1}", T(p.name)),
      s: T("Panel"),
      t: p.name,
      f: () => show(p.id),
    })),
  ];
  const list = () => {
    const q = foldText(i.value).split(/\s+/);
    return things
      .filter((x) => !x.off && q.every((w) => foldText(x.n + " " + x.t).includes(w)))
      .slice(0, 60);
  };
  const draw = () => {
    const L = list();
    n = clamp(n, 0, Math.max(0, L.length - 1));
    l.innerHTML = L.map(
      (x, k) =>
        `<li><button data-k="${k}"${k === n ? ' class="on"' : ""}><span>${esc(x.n)}</span><small>${esc(x.k || x.s)}</small></button></li>`,
    ).join("");
  };
  i.oninput = () => {
    n = 0;
    draw();
  };
  const go = (k) => {
    const x = list()[k];
    if (x) {
      d.close();
      x.f();
    }
  };
  l.onclick = (e) => {
    const b = e.target.closest("button");
    if (b) go(+b.dataset.k);
  };
  i.onkeydown = (e) => {
    if (e.key === "ArrowDown") {
      n++;
      draw();
      e.preventDefault();
    }
    if (e.key === "ArrowUp") {
      n--;
      draw();
      e.preventDefault();
    }
    if (e.key === "Enter") {
      go(n);
      e.preventDefault();
    }
  };
  draw();
  i.focus();
}
cmd("help.find", "Find a tool", {}, finder, { key: "ctrl+k", menu: "Help", quiet: true });
cmd(
  "help.keys",
  "All keys",
  {},
  () => {
    dialog(
      `<h2>${T("All keys")}</h2><dl class="keys-list">${KEYS.map(([k, c, w]) => `<div><dt>${esc(keySays(c, w))}</dt><dd>${keyName(k)}</dd></div>`).join("")}</dl>`,
    ).className = "finder";
  },
  { key: "?", menu: "Help", quiet: true },
);
document.addEventListener("keydown", (e) => {
  const t = e.target;
  if (e.key === "Escape") {
    if (menu) return leaveMenu();
    if (UI.sheet && !wide.matches && !$("#dlg").open) {
      UI.sheet = null;
      changed();
    }
  }
  if (menu && e.key === "Tab") return leaveMenu();
  if (menu && /^Arrow(Left|Right)$/.test(e.key)) {
    const B = $$("[data-menu]").filter((b) => b.checkVisibility()),
      i = B.findIndex((b) => b.dataset.menu === menu.dataset.name);
    if (i >= 0) {
      const b = B[(i + (e.key === "ArrowRight" ? 1 : B.length - 1)) % B.length];
      b.focus();
      openMenu(b, b.dataset.menu);
    }
    return e.preventDefault();
  }
  if (menu && /^Arrow(Up|Down)$/.test(e.key)) {
    const b = $$("button", menu),
      i = b.indexOf(document.activeElement);
    b[(i + (e.key === "ArrowDown" ? 1 : b.length - 1)) % b.length]?.focus();
    return e.preventDefault();
  }
  if (
    (/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !/range|checkbox|color/.test(t.type)) ||
    t.isContentEditable ||
    $("#dlg").open
  )
    return;
  if (/range/.test(t.type) && /Arrow|Home|End/.test(e.key)) return;
  if (/BUTTON|SUMMARY/.test(t.tagName) && (e.key === " " || e.key === "Enter")) return;
  if (t.dataset?.keys) return;
  const mod = e.ctrlKey || e.metaKey,
    // With Alt held, many keyboards give another sign for the letter (on a Hungarian one Ctrl+Alt+V is an @).
    key1 = e.altKey && /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : e.key,
    k =
      (mod ? "ctrl+" : "") +
      (e.altKey ? "alt+" : "") +
      (e.shiftKey && key1.length > 1 ? "shift+" : mod && e.shiftKey ? "shift+" : "") +
      (key1.length === 1
        ? (e.shiftKey && !mod && /[a-z]/i.test(key1) ? "shift+" : "") + key1.toLowerCase()
        : key1);
  const q =
    KEYS.find((x) => x[0] === k) || (e.key === "Backspace" && KEYS.find((x) => x[0] === "Delete"));
  if (q) {
    e.preventDefault();
    run(q[1], q[2] || {});
  }
});
/** The size of the picture on the screen, and how finely it is worked out. */
function resize() {
  const p = $("#mon-pro .pic"),
    k = Math.min(p.clientWidth / S.w, p.clientHeight / S.h);
  $("#frame").style.cssText = `width:${Math.floor(S.w * k)}px;height:${Math.floor(S.h * k)}px`;
  S.res = clamp(k * Math.min(1.5, devicePixelRatio || 1) * (S.fine ?? 1), 0.18, 1);
  S.dirty = true;
  drawTimeline?.();
}
