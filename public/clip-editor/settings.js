// The right side: every setting of what is picked, then the history of the project.
for (const [i, n] of ["Cut left", "Cut top", "Cut right", "Cut bottom"].entries())
  param("crop." + i, { name: n, min: 0, max: 0.95, soft: [0, 0.6], base: 0, unit: pct });
param("round", { name: "Round corners", min: 0, max: 1, base: 0, unit: pct });
param("blurMove", { name: "Movement blur", min: 0, max: 1, base: 0, unit: pct, still: true });
param("mask.x", {
  name: "Left, right",
  min: -1,
  max: 1,
  soft: [-0.6, 0.6],
  base: 0,
  unit: pct,
  step: 0.005,
});
param("mask.y", {
  name: "Up, down",
  min: -1,
  max: 1,
  soft: [-0.6, 0.6],
  base: 0,
  unit: pct,
  step: 0.005,
});
param("mask.w", { name: "Width", min: 0.01, max: 3, soft: [0.02, 1.4], base: 0.5, unit: pct });
param("mask.h", { name: "Height", min: 0.01, max: 4, soft: [0.02, 2], base: 0.5, unit: pct });
param("mask.rot", {
  name: "Turn",
  min: -360,
  max: 360,
  soft: [-90, 90],
  base: 0,
  unit: (v) => num(v, 0) + "°",
  step: 1,
});
param("mask.soft", { name: "Soft edge", min: 0, max: 1, base: 0.05, unit: pct });
param("mask.round", { name: "Round corners", min: 0, max: 1, base: 0.1, unit: pct, still: true });
const MASKS = {
  ellipse: "Oval",
  box: "Box",
  line: "Half",
  band: "Band",
  star: "Star",
  heart: "Heart",
};
panel({
  id: "set",
  name: "Settings",
  icon: I.gear,
  where: "right",
  order: 2,
  html() {
    const a = selected();
    if (!a)
      return `<div class="empty"><b>${T("Nothing picked")}</b><p>${T("Tap anything on the timeline or the picture to change it.")}</p></div>${projectView()}`;
    const n = S.sel.length,
      m = a.src && src(a.src);
    return (
      `<header class="it"><b>${esc(nameOf(a))}</b><small>${n > 1 ? T("{1} picked. Changes go to the last one", T(n)) : `${T({ clip: m?.kind === "image" ? "Picture" : "Clip", sound: "Sound", text: "Words", shape: "Shape", adjust: "Changes everything under it" }[a.kind])}, ${secs(a.dur)}`}</small></header>` +
      INSPECT.filter((s) => s.for(a))
        .sort((x, y) => x.order - y.order)
        .map((s) => s.html(a))
        .join("")
    );
  },
  paint(root) {
    const a = selected();
    if (a) for (const s of INSPECT) if (s.paint && s.for(a)) s.paint(root, a);
  },
});
const projectView = () =>
  fold(
    "project",
    "Project",
    `<div class="kr"><label class="sl"><span>${T("Shape")}</span><select data-act-change="ratio">${["9:16", "4:5", "1:1", "16:9", "4:3", "21:9"].map((r) => `<option${S.ratio === r ? " selected" : ""}>${T(r)}</option>`).join("")}</select></label></div><p class="fact">${T("{1} by {2}, {3} frames a second", S.w, S.h, S.fps)}</p><div class="kr"><label class="sl"><span>${T("Behind it all")}</span><input type="color" data-project="back" value="${esc(S.back)}"></label></div><p class="fact">${T("{1} items on {2} tracks, {3}", S.items.length, S.tracks.length, secs(length()))}</p>`,
  );
document.addEventListener("input", (e) => {
  const k = e.target.dataset?.project;
  if (k) {
    hold(T("Project"));
    S[k] = e.target.value;
    light();
  }
});
/* Place */
inspect({
  order: 10,
  for: isVisual,
  html: (a) =>
    (a.kind === "adjust"
      ? ""
      : fold(
          "place",
          "Size and place",
          row(a, "scale") +
            row(a, "x") +
            row(a, "y") +
            row(a, "rot") +
            `<div class="row tight">${[
              ["Middle", { x: 0, y: 0 }],
              ["Top", { y: -0.3 }],
              ["Bottom", { y: 0.3 }],
              ["Reset", { x: 0, y: 0, scale: 1, rot: 0 }],
            ]
              .map(([n, s]) => btn(n, "item.set", { id: a.id, set: s }))
              .join(
                "",
              )}<button class="ic tog" data-run="item.set" data-args="${attr({ id: a.id, set: { flipX: !a.flipX } })}" aria-pressed="${!!a.flipX}" aria-label="${T("Flip left and right")}">${I.flipx}</button><button class="ic tog" data-run="item.set" data-args="${attr({ id: a.id, set: { flipY: !a.flipY } })}" aria-pressed="${!!a.flipY}" aria-label="${T("Flip up and down")}">${I.flipy}</button></div>` +
            (a.kind === "clip"
              ? pickRow(
                  "Fills the frame",
                  "fit",
                  [
                    ["fill", "Fill, cut the edges"],
                    ["fit", "Fit, show it all"],
                    ["blur", "Fit, blurred behind"],
                    ["stretch", "Stretch"],
                  ],
                  a.fit,
                )
              : ""),
        )) +
    fold(
      "blend",
      "See-through and mixing",
      row(a, "op") +
        pickRow(
          "Mix",
          "blend",
          BLENDS.map((b) => [
            b,
            // "Screen" is the screen elsewhere.
            b === "screen" ? "Screen|mixing" : b[0].toUpperCase() + b.slice(1),
          ]),
          a.blend,
        ),
      a.kind === "adjust",
    ),
});
inspect({
  order: 20,
  for: isPicture,
  html: (a) =>
    fold(
      "crop",
      "Crop and corners",
      [0, 1, 2, 3].map((i) => row(a, "crop." + i)).join("") + row(a, "round") + row(a, "blurMove"),
      false,
    ),
});
/* Speed */
const RAMPS = {
  Even: [],
  "Ease in": [
    [0, 2.2],
    [0.55, 0.7],
    [1, 1],
  ],
  "Slow middle": [
    [0, 1.8],
    [0.35, 0.4],
    [0.65, 0.4],
    [1, 1.8],
  ],
  Hit: [
    [0, 3],
    [0.3, 3],
    [0.42, 0.45],
    [1, 0.9],
  ],
  "Ease out": [
    [0, 1],
    [0.45, 0.7],
    [1, 2.4],
  ],
  Bullet: [
    [0, 4],
    [0.42, 4],
    [0.5, 0.2],
    [0.72, 0.2],
    [0.8, 4],
    [1, 4],
  ],
  Pulse: [
    [0, 1.8],
    [0.25, 0.5],
    [0.5, 1.8],
    [0.75, 0.5],
    [1, 1.8],
  ],
  "Fast ends": [
    [0, 3],
    [0.2, 1],
    [0.8, 1],
    [1, 3],
  ],
};
const rampLine = (k) => {
  const R = RAMPS[k],
    K = R.length ? R.map(([t, v]) => key(t, v, 0.1)) : [key(0, 1), key(1, 1)];
  return `<svg viewBox="0 0 60 28" aria-hidden="true"><path d="M${Array.from({ length: 61 }, (_, x) => x + " " + (26 - (curveAt(K, x / 60, 1) / 4.2) * 24).toFixed(2)).join("L")}"/></svg>`;
};
cmd(
  "speed.ramp",
  "Give a clip a ready speed curve",
  { id: "s? item", kind: "s " + Object.keys(RAMPS).join(", ") },
  ({ id, kind }) => {
    const a = theId({ id }),
      R = RAMPS[kind];
    if (!R) throw new Error(T("No such curve"));
    S.lane = "speed";
    a.speed = 1;
    return call("graph.set", {
      id: a.id,
      path: "speed",
      points: R.map(([t, v]) => ({ t: t * a.dur, v, h: a.dur * 0.1 })),
    });
  },
);
inspect({
  order: 30,
  for: (a) => a.kind === "clip" && src(a.src)?.kind === "video",
  html: (a) =>
    fold(
      "speed",
      "Speed",
      row(a, "speed") +
        `<div class="ramps">${Object.keys(RAMPS)
          .map(
            (k) =>
              `<button data-run="speed.ramp" data-args="${attr({ id: a.id, kind: k })}">${rampLine(k)}<span>${T(k)}</span></button>`,
          )
          .join(
            "",
          )}</div><div class="row tight"><button class="tog" data-run="item.back" data-args="${attr({ id: a.id })}" aria-pressed="${!!a.back}">${T("Backwards")}</button>${btn("Freeze here", "item.freeze", { id: a.id })}</div>`,
    ),
});
/* Masks */
cmd(
  "mask.add",
  "Show only a part: add a mask",
  {
    id: "s? item",
    shape: "s " + Object.keys(MASKS).join(", "),
    set: "o? x, y, w, h, rot, soft, inv",
  },
  ({ id, shape, set = {} }) => {
    const a = theId({ id });
    a.masks.push({
      shape,
      x: 0,
      y: 0,
      w: 0.6,
      h: 0.6,
      rot: 0,
      soft: 0.05,
      round: 0.1,
      inv: false,
      on: true,
      ...set,
    });
    return a;
  },
);
cmd(
  "mask.set",
  "Change a mask",
  {
    id: "s? item",
    n: "n number of the mask, from 0",
    set: "o x, y, w, h, rot, soft, round, inv, on",
  },
  ({ id, n, set }) => {
    const a = theId({ id });
    Object.assign(a.masks[n], set);
    return a;
  },
);
cmd(
  "mask.remove",
  "Take a mask off",
  { id: "s? item", n: "n number of the mask, from 0" },
  ({ id, n }) => {
    const a = theId({ id });
    a.masks.splice(n, 1);
    // Its graphs go with it, and those of the masks after it move up with them.
    const G = Object.keys(a.keys)
      .filter((k) => k.startsWith("masks."))
      .map((k) => [k.split("."), a.keys[k]]);
    for (const [k] of G) delete a.keys[k.join(".")];
    for (const [[, i, f], g] of G) if (+i !== n) a.keys[`masks.${i - (+i > n)}.${f}`] = g;
    return a;
  },
);
inspect({
  order: 80,
  for: isVisual,
  html: (a) =>
    fold(
      "masks",
      "Show only a part",
      `<div class="row tight">${Object.entries(MASKS)
        .map(([k, n]) => btn(n, "mask.add", { id: a.id, shape: k }))
        .join("")}</div>` +
        (a.masks || [])
          .map(
            (m, i) =>
              `<div class="sub"><h4>${T(MASKS[m.shape]) || T("Drawn")}<span class="grow"></span><button class="tog" data-run="mask.set" data-args="${attr({ id: a.id, n: i, set: { inv: !m.inv } })}" aria-pressed="${!!m.inv}">${T("Turn inside out")}</button><button class="ic" data-run="mask.remove" data-args="${attr({ id: a.id, n: i })}" aria-label="${T("Take it off")}">${I.del}</button></h4>${["x", "y", ...(m.shape === "line" ? [] : m.shape === "band" ? ["h"] : ["w", "h"]), "rot", "soft", ...(m.shape === "box" ? ["round"] : [])].map((k) => row(a, `masks.${i}.${k}`)).join("")}</div>`,
          )
          .join(""),
      !!a.masks?.length,
    ),
});
/* Following and steadying: the picture itself is measured, frame by frame. */
const eye = document.createElement("canvas"),
  eg = eye.getContext("2d", { willReadFrequently: true });
async function watchFrames(a, each, step = 0.1) {
  const m = src(a.src),
    el = document.createElement("video");
  el.crossOrigin = "anonymous";
  el.muted = true;
  el.playsInline = true;
  el.src = m.url;
  await new Promise((ok, no) => {
    el.onloadeddata = ok;
    el.onerror = no;
  });
  const W = 160,
    H = Math.round((160 * m.h) / m.w);
  eye.width = W;
  eye.height = H;
  for (let l = 0; l <= a.dur + 1e-3; l += step) {
    el.currentTime = clamp(fileTime(a, Math.min(l, a.dur)), 0, m.dur - 0.03);
    await new Promise((r) => {
      el.onseeked = r;
      setTimeout(r, 900);
    });
    eg.drawImage(el, 0, 0, W, H);
    const d = eg.getImageData(0, 0, W, H).data,
      grey = new Float32Array(W * H);
    for (let i = 0; i < grey.length; i++)
      grey[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    each(Math.min(l, a.dur), grey, W, H);
    note(T("Watching the clip, {1}%", Math.round((l / a.dur) * 100)));
  }
  el.src = "";
}
/** Where a patch of one frame is in the next: the smallest difference in a search window. */
function findPatch(a, b, W, H, px, py, r, reach) {
  let best = 1e12,
    at = [px, py];
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const x = px + dx,
        y = py + dy;
      if (x < r || y < r || x >= W - r || y >= H - r) continue;
      let s = 0;
      for (let j = -r; j <= r && s < best; j += 2)
        for (let i = -r; i <= r; i += 2) {
          const q = a[(py + j) * W + px + i] - b[(y + j) * W + x + i];
          s += q * q;
        }
      s += (dx * dx + dy * dy) * 2;
      if (s < best) {
        best = s;
        at = [x, y];
      }
    }
  return at;
}
const placeOf = (a) => {
  const m = src(a.src),
    q = m.w / m.h,
    A = S.w / S.h;
  let w = 1,
    h = 1;
  if (q > A === (a.fit === "fill")) w = q / A;
  else h = A / q;
  return [w * a.scale, h * a.scale];
};
async function follow1(a, x, y, target) {
  const [w, h] = placeOf(a),
    W = 160,
    H = Math.round((160 * src(a.src).h) / src(a.src).w);
  let px = Math.round(((x - a.x) / w + 0.5) * W),
    py = Math.round(((y - a.y) / h + 0.5) * H),
    was = null;
  if (px < 9 || py < 9 || px > W - 9 || py > H - 9)
    throw new Error(T("Pick a place on the picture"));
  const got = [];
  const t0 = S.t - a.at;
  await watchFrames(a, (l, g) => {
    if (l < t0 - 0.05) return;
    if (was) [px, py] = findPatch(was, g, W, H, px, py, 8, 12);
    was = g;
    got.push([l, (px / W - 0.5) * w + a.x, (py / H - 0.5) * h + a.y]);
  });
  return got;
}
cmd(
  "follow.item",
  "Make words, a shape or a mask follow a spot in the picture. Starts at the playhead, on the spot where the item is now",
  { id: "s? the item that follows", on: "s? the clip to watch, the main shot when left out" },
  ({ id, on: o }) => {
    const i = theId({ id }),
      a = o ? item(o) : i.kind === "clip" && i.masks.length ? i : shotAt(S.t);
    if (!a || src(a.src)?.kind !== "video") throw new Error(T("There's no video under it"));
    const mask = i === a;
    followJob(i, a, mask);
    return i;
  },
);
async function followJob(i, a, mask) {
  const was = snap(),
    l = S.t - i.at;
  try {
    const m = mask ? i.masks[0] : null,
      got = await follow1(a, m ? m.x : val(i, "x", l), m ? m.y : val(i, "y", l)),
      pre = m ? "masks.0." : "";
    for (const [k, n] of [
      ["x", 1],
      ["y", 2],
    ])
      i.keys[pre + k] = got
        .map((g) => key(g[0] + a.at - i.at, g[n], 0.03))
        .filter((q) => q.t >= 0 && q.t <= i.dur);
    past.push({ name: T("Follow"), was, at: Date.now() });
    future.length = 0;
    note(T("It follows now. Its graph shows the path"));
    changed();
  } catch (e) {
    note(T(e.message) || T("That didn't work on this clip"));
  }
}
cmd("clip.steady", "Steady a shaky clip", { id: "s? item", amount: "n? 0 to 1" }, (q) => {
  const a = theId(q);
  if (src(a.src)?.kind !== "video") throw new Error(T("Only a video can be steadied"));
  steadyJob(a, q?.amount ?? 0.8);
  return a;
});
async function steadyJob(a, amount) {
  const was = snap(),
    P = [
      [0.25, 0.25],
      [0.75, 0.25],
      [0.5, 0.5],
      [0.25, 0.75],
      [0.75, 0.75],
    ],
    path = [];
  let prev = null,
    X0 = 0,
    Y0 = 0;
  await watchFrames(
    a,
    (l, g, W, H) => {
      if (prev) {
        const d = P.map(([x, y]) => {
            const px = Math.round(x * W),
              py = Math.round(y * H),
              n = findPatch(prev, g, W, H, px, py, 9, 7);
            return [n[0] - px, n[1] - py];
          }),
          mid = (k) => d.map((v) => v[k]).sort((p, q) => p - q)[2];
        X0 += mid(0) / W;
        Y0 += mid(1) / H;
      }
      prev = g;
      path.push([l, X0, Y0]);
    },
    1 / 15,
  );
  const smooth = (k, i) => {
      let s = 0,
        n = 0;
      for (let j = -9; j <= 9; j++) {
        const q = path[clamp(i + j, 0, path.length - 1)],
          w = Math.exp((-j * j) / 30);
        s += q[k] * w;
        n += w;
      }
      return s / n;
    },
    [w, h] = placeOf(a);
  let most = 0;
  const ks = path.map((p, i) => {
    const dx = (smooth(1, i) - p[1]) * amount * w,
      dy = (smooth(2, i) - p[2]) * amount * h;
    most = Math.max(most, Math.abs(dx), Math.abs(dy));
    return [p[0], dx, dy];
  });
  a.keys.x = ks.map((k) => key(k[0], a.x + k[1], 0.02));
  a.keys.y = ks.map((k) => key(k[0], a.y + k[2], 0.02));
  delete a.keys.scale;
  a.scale = Math.min(1.35, a.scale * (1 + most * 2));
  past.push({ name: T("Steady {1}", nameOf(a)), was, at: Date.now() });
  future.length = 0;
  note(T("Steadied, with {1}% closer framing", Math.round((a.scale - 1) * 100)));
  changed();
}
inspect({
  order: 90,
  for: (a) => a.kind !== "sound" && a.kind !== "adjust",
  html: (a) =>
    fold(
      "track",
      a.kind === "clip" && src(a.src)?.kind === "video"
        ? T("Steady and follow")
        : T("Follow something"),
      `<div class="row tight">${a.kind === "clip" && src(a.src)?.kind === "video" ? btn("Steady this clip", "clip.steady", { id: a.id }) : ""}${a.kind !== "clip" || a.masks?.length ? btn(a.kind === "clip" ? T("Mask follows what's in it") : T("Follow what's under it"), "follow.item", { id: a.id }) : ""}</div>`,
      false,
    ),
});
/* The file itself */
inspect({
  order: 200,
  for: (a) => !!a.src,
  html: (a) => {
    const m = src(a.src);
    return fold(
      "file",
      "The file",
      `<p class="fact">${esc(fileName(m))}${m.w ? T(", {1} by {2}", m.w, m.h) : ""}${m.dur ? ", " + secs(m.dur) : ""}${m.size ? T(", {1} MB", num(m.size / 1e6, 1)) : ""}</p><div class="row tight">${btn("Open it", "source.find")}</div>`,
      false,
    );
  },
});

/* ── History: every step, versions with a name, and notes on a moment ── */
/** The versions ScaleX keeps of this project, asked for when this panel opens. */
const versionList = () => {
  if (!Store.version) return "";
  if (!Store.versions) {
    loadVersions();
    return `<h4 class="cap">${T("Versions")}</h4><p class="fact">${T("Looking them up")}</p>`;
  }
  const L = Store.versions.filter((v) => v.version !== Store.version);
  if (!L.length)
    return `<h4 class="cap">${T("Versions")}</h4><p class="fact">${esc(Store.versionsNo || T("The ones before this one will be here"))}</p>`;
  return `<h4 class="cap">${T("Versions")}</h4><ul class="steps">${L.map((v) => `<li><button data-act="version" data-id="${v.version}"${Store.can.edit ? "" : " disabled"}><span>${esc(v.name || T("Version {1}", v.version))}</span><small>${[v.by === "lex" && "Lex", v.kept && T("kept"), dayOf(v.created_at), hour(v.created_at)].filter(Boolean).join(", ")}</small></button></li>`).join("")}</ul><p class="fact">${T("The last {1} saves are here, and the last {2} you kept", 40, 50)}</p>`;
};
panel({
  id: "history",
  name: "History",
  icon: I.history,
  where: "right",
  order: 3,
  html: () =>
    `<div class="row pad"><button data-act="keep-version">${T("Keep this version")}</button><button data-act="add-note">${T("Note on this moment")}</button></div>${
      S.markers.some((m) => m.name)
        ? `<h4 class="cap">${T("Notes")}</h4><ul class="steps">${S.markers
            .filter((m) => m.name)
            .map(
              (m) =>
                `<li><button data-run="play.seek" data-args="${attr({ at: m.at })}"><span>${esc(m.name)}</span><small>${tc(m.at)}</small></button></li>`,
            )
            .join("")}</ul>`
        : ""
    }<h4 class="cap">${T("Steps since you opened it")}</h4><ol class="steps">${[...future].map((p, i) => `<li class="ahead"><button data-act="step" data-id="${future.length - i}"><span>${esc(T(p.name))}</span></button></li>`).join("")}${[
      ...past,
    ]
      .reverse()
      .slice(0, 80)
      .map(
        (p, i) =>
          `<li${i === 0 ? ' class="now"' : ""}><button data-act="step" data-id="${-i}"><span>${esc(T(p.name))}</span><small>${hour(p.at)}</small></button></li>`,
      )
      .join(
        "",
      )}<li><button data-act="step" data-id="${-past.length}"><span>${T("Opened")}</span></button></li></ol>${versionList()}`,
});
act("step", (el) => {
  let n = +el.dataset.id;
  while (n < 0) {
    undo();
    n++;
  }
  while (n > 0) {
    redo();
    n--;
  }
});
cmd(
  "version.keep",
  "Keep this version under a name",
  { name: "s" },
  ({ name }) =>
    void saveNow(name || T("Version of {1}", hour(Date.now()))).then((ok) => {
      note(ok ? T("Kept in History") : T("Not kept yet: {1}", T(SAVED[Store.state][0])));
      changed();
    }),
  { menu: "File", label: "Keep this version", quiet: true },
);
const askName = (title, was, f) => {
  const d = dialog(
    `<h2>${T(title)}</h2><form id="nm"><input value="${esc(was)}" aria-label="${T(title)}"><button class="go">${T("Keep")}</button></form>`,
  );
  d.className = "";
  const i = d.querySelector("input");
  i.select();
  $("#nm").onsubmit = (e) => {
    e.preventDefault();
    d.close();
    f(i.value.trim());
  };
};
act("keep-version", () =>
  askName(T("Name this version"), T("Version of {1}", hour(Date.now())), (name) =>
    run("version.keep", { name }),
  ),
);
act("version", (el) => openVersion(Number(el.dataset.id)));
cmd(
  "project.keep",
  "Save now",
  {},
  () => void saveNow().then(() => note(T(SAVED[Store.state][0]))),
  {
    menu: "File",
    key: "ctrl+s",
    quiet: true,
  },
);
act("add-note", () =>
  askName(
    T("Note at {1}", tc(S.t)),
    "",
    (name) => name && run("marker.add", { at: S.t, name, colour: "#8fb0ff" }),
  ),
);
