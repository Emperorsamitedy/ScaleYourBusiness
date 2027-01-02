// Starts the editor: icons, missing parts, the first cut, and the small controls of the viewers.
for (const [id, k] of [
  ["undo", "undo"],
  ["redo", "redo"],
  ["guides", "guide"],
  ["big", "big"],
  ["first", "first"],
  ["back", "back"],
  ["fwd", "fwd"],
  ["last", "last"],
  ["loopb", "loop"],
]) {
  const b = $("#" + id);
  b.innerHTML = I[k];
  b.title = b.getAttribute("aria-label");
}
$("#play").innerHTML = $("#src-play").innerHTML = I.play + I.pause;
$("#finder").innerHTML = I.find + `<span>${T("Find a tool")}</span>`;
$("#finder").title = T("Find a tool");
$("#finder").setAttribute("aria-label", T("Find a tool"));
$("#file").accept = [
  ...Object.keys(TYPES).map((x) => "." + x),
  ...new Set(Object.values(TYPES)),
  ".json,.cube,.srt,.vtt",
].join(",");
onChange(() => {
  if (S.playing) Mix.refresh?.();
  $("#loopb").classList.toggle("on", S.loop);
});
onChange.light = () => {
  if (S.playing) Mix.refresh?.();
};
const GUIDES = {
  thirds: "Thirds",
  centre: "Middle lines",
  safe: "Safe area",
  apps: "What the apps cover",
};
act("guides", (el) => {
  const was = menu?.dataset.name === "guides";
  closeMenu();
  if (was) return;
  menu = document.createElement("div");
  menu.className = "menu";
  menu.dataset.name = "guides";
  menu.innerHTML = Object.entries(GUIDES)
    .map(
      ([k, n]) =>
        `<button data-run="view.guide" data-args="${attr({ kind: k })}"><span>${T(n)}</span><small>${S.guides[k] ? T("On") : ""}</small></button>`,
    )
    .join("");
  document.body.append(menu);
  const r = el.getBoundingClientRect();
  menu.style.left = clamp(r.right - menu.offsetWidth, 4, innerWidth) + "px";
  menu.style.top = r.bottom + 2 + "px";
});
cmd(
  "view.guide",
  "Show or hide a guide",
  { kind: "s " + Object.keys(GUIDES).join(", ") },
  ({ kind }) => void (S.guides[kind] = !S.guides[kind]),
  { quiet: true },
);
act("big", () =>
  document.fullscreenElement
    ? document.exitFullscreen()
    : $("#stage")
        .requestFullscreen?.()
        .catch(() => note(T("The full screen isn't open here"))),
);
document.addEventListener("fullscreenchange", () => setTimeout(resize, 60));
cmd("view.full", "Fill the screen", {}, () => ACT.big(), {
  key: "shift+F11",
  menu: "View",
  quiet: true,
});
for (const w of ["edit", "colour", "sound", "export"])
  cmd(
    "open." + w,
    { edit: "Edit page", colour: "Colour page", sound: "Sound page", export: "Export page" }[w],
    {},
    () => work(w),
    {
      key: "shift+" + { edit: "F1", colour: "F2", sound: "F3", export: "F4" }[w],
      menu: "View",
      quiet: true,
    },
  );
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "ratio" || t.dataset.actChange === "ratio") {
    run("project.shape", { ratio: t.value });
    t.blur();
    setTimeout(resize, 20);
  }
  if (t.id === "fine") {
    S.fine = +t.value;
    resize();
  }
});
const fitter = new ResizeObserver(() => {
  resize();
  changed();
});
fitter.observe($("#mon-pro .pic"));
wide.addEventListener("change", () => changed());
phone.addEventListener("change", () => changed());

/* A phone's keyboard lies over the page and doesn't make it smaller. The panel moves up to sit on it, so what is typed stays in sight. */
if (window.visualViewport) {
  const v = visualViewport,
    fitKeys = () => {
      const up = phone.matches && v.scale < 1.05 && innerHeight - v.height > 120,
        app = $("#app");
      if (!up && !app.classList.contains("typing")) return;
      app.style.setProperty("--keys", Math.max(0, innerHeight - v.height - v.offsetTop) + "px");
      app.style.setProperty("--seen", v.height + "px");
      if (up && !app.classList.contains("typing"))
        setTimeout(() => document.activeElement?.scrollIntoView?.({ block: "nearest" }), 60);
      app.classList.toggle("typing", up);
    };
  v.addEventListener("resize", fitKeys);
  v.addEventListener("scroll", fitKeys);
}

/* ── The first moment ── */
/** An empty project starts with the one thing to do: put something in. */
function paintEmpty() {
  const e = $("#empty"),
    none = !S.items.length && Store.version > 0,
    first = none && !media.length;
  // What is being recorded is seen where the video is, with Stop under it, on a phone as well.
  if (Rec.on && (Rec.what !== "voice" || none)) return paintRecording(e);
  if (e.dataset.was === "recording") e.innerHTML = e.dataset.was = "";
  e.hidden = !none || S.work === "export";
  if (e.hidden || e.dataset.was === String(first)) return;
  e.dataset.was = String(first);
  e.innerHTML = first
    ? `<b>${T("Put your first clip here")}</b><p>${phone.matches ? T("Choose videos, photos or music from this phone, or record something now.") : T("Drop videos, photos or music anywhere on this page, or choose them.")}</p>${noneNow() ? `<p class="bad">${esc(noneNow())}</p>` : ""}<button class="go" data-act="browse">${T("Choose files")}</button><div class="row"><button data-act="from" data-from="camera">${I.camera}${T("Camera")}</button>${CAN_SCREEN ? `<button data-act="from" data-from="screen">${I.screen}${T("Screen")}</button>` : ""}<button data-act="from" data-from="voice">${I.mic}${T("Voice")}</button></div>`
    : `<b>${T("Now build your video")}</b><p>${T("Press + beside a clip, or pull it onto the timeline.")}</p><button class="go" data-act="all-in">${T("Put them all in, in order")}</button>`;
}
onChange(paintEmpty);
function paintRecording(e) {
  e.hidden = false;
  if (e.dataset.was === "recording") return;
  e.dataset.was = "recording";
  const cam = Rec.what === "camera";
  e.innerHTML = `${cam ? "<video muted autoplay playsinline></video>" : ""}<b><i class="live"></i>${T("Recording")} <span></span></b>${Rec.what === "screen" ? `<p>${T("Go to what you want to show. Come back here to stop")}</p>` : ""}<button class="go" data-act="from" data-from="${Rec.what}">${T("Stop")}</button>`;
  if (cam) $("video", e).srcObject = Rec.stream;
  const clock = $("b span", e),
    tick = () => {
      if (!Rec.on) return void clearInterval(every);
      clock.textContent = fmt((performance.now() - Rec.since) / 1000);
    },
    every = setInterval(tick, 200);
  tick();
}
/** Every clip and picture that is here, one after the other, each at its liveliest part. */
act("all-in", () => {
  const L = media.filter(
    (m) => m.kind !== "audio" && !m.lost && !m.of && (m.dur || m.kind === "image"),
  );
  if (!L.length) return note(T("Still reading your files. A moment"));
  hold(T("Put them all in"));
  // The list has the newest first; several chosen together have the same time and keep their order.
  for (const m of [...L].reverse().sort((a, b) => a.added - b.added)) {
    const r = m.peak || m.best[0];
    call("item.add", {
      src: m.id,
      at: 1e9,
      ...(m.kind === "video" && r ? { in: r[0], dur: r[1] - r[0] } : {}),
    });
  }
  keep();
  fit();
});

paint();
paintSaved();
requestAnimationFrame(loop);
openProject().then((ok) => {
  if (ok === false) return;
  $("#load").hidden = true;
  document.body.classList.toggle("look", !Store.can.edit);
  const first = media.find((m) => m.url && !m.lost);
  if (first) openClip(first.id);
  // The cards' example titles are in the person's language, so their letters are asked for as well.
  const cards = Object.values(TEXTS).flatMap((t) => txtParts(t).parts);
  lettersIn([...S.items, ...cards]).then(() => {
    S.dirty = true;
    staleThumbs();
  });
  changed();
  resize();
  staleThumbs();
  window.READY = true;
  sayLacks().catch((e) => console.warn("browser", e.message));
});
