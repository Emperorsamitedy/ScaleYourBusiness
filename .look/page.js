// Runs in the editor's page: watches what it does, and builds test projects with the editor's own commands.
window.ET = (() => {
  const Q = { draws: [], tl: [], paints: [], errs: [] };
  const was = Pic.draw;
  Pic.draw = (t, live) => { const a = performance.now(), w = was(t, live), b = performance.now(); Q.draws.push([a, b - a, t, w ? 1 : 0]); return w; };
  const wrap = (n, L) => { const f = window[n]; window[n] = function (...a) { const s = performance.now(), r = f.apply(this, a); L.push([s, performance.now() - s]); return r; }; };
  wrap("drawTimeline", Q.tl); wrap("paint", Q.paints);
  const rest = (ms) => new Promise((r) => setTimeout(r, ms));
  const clear = () => { for (const k in Q) Q[k].length = 0; };
  const mid = (L, p = 0.5) => { const s = [...L].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1) : null; };
  /** Time until the picture of second t is whole. */
  async function seekTime(t, max = 15000) {
    Q.draws.length = 0; const a = performance.now(); seek(t);
    while (performance.now() - a < max) { await rest(4); const d = Q.draws.at(-1); if (d && Math.abs(d[2] - S.t) < 1e-6 && !d[3]) return d[0] + d[1] - a; }
    return max;
  }
  async function play(from, secs) {
    seek(from); await rest(800); clear(); const a = performance.now(); toggle(true); await rest(secs * 1000); const wall = (performance.now() - a) / 1000, at = S.t; toggle(false);
    const D = Q.draws.filter((d) => d[0] >= a), gaps = D.slice(1).map((d, i) => d[0] - D[i][0]), frames = new Set(D.filter((d) => !d[3]).map((d) => Math.floor(d[2] * 30)));
    return { from, moved: +(at - from).toFixed(2), wall: +wall.toFixed(2), draws_s: +(D.length / wall).toFixed(1), whole_pictures_s: +(frames.size / wall).toFixed(1), with_holes: D.filter((d) => d[3]).length, draw_ms: mid(D.map((d) => d[1])), draw_ms_95: mid(D.map((d) => d[1]), 0.95), gap_ms_95: mid(gaps, 0.95), gap_max: mid(gaps, 1), timeline_ms: mid(Q.tl.map((d) => d[1])), paint_ms: mid(Q.paints.map((d) => d[1])) };
  }
  const els = () => ({ players: players.size, open_videos: [...players.values()].filter((p) => !p.still && p.el.currentSrc && p.el.readyState > 0).length, videos_made: window.__made?.video, gpu_mb: window.__gpu ? window.__gpu().map((v) => Math.round(v / 1048576)) : null, js_mb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, sound_mb: Math.round(media.reduce((n, m) => n + (m.of || !m.buf ? 0 : m.buf.length * 4 * m.buf.numberOfChannels), 0) / 1048576), errors: Pic.errors.slice(0, 5) });
  const V = (n) => media.find((m) => m.name === n);
  const words = "every mug is thrown by hand and dried for a week before it goes in the kiln where it stays until the glaze has turned to glass and then we open the door".split(" ");
  function big(cuts = 60, one = 1.5) {
    const fl = V("flash"), L = media.filter((m) => m.kind === "video" && m !== fl && m.dur > 5 && !m.lost), pics = media.filter((m) => m.kind === "image"), song = V("song");
    const E = Object.keys(FX), J = Object.keys(JOINS), K = Object.keys(LOOKS).filter((k) => !/^cube/.test(k)), N = Object.keys(SOUNDS).filter((k) => !SOUNDS[k].music);
    const mark = new Set([0, 1, Math.floor(cuts / 2), cuts - 1]);
    hold("big"); S.magnet = true; S.items = []; const bad = [];
    for (let k = 0; k < cuts; k++) {
      const m = mark.has(k) ? fl : L[(k * 7) % L.length];
      const i = call("item.add", { src: m.id, in: mark.has(k) ? k : (k * 1.37) % Math.max(1, m.dur - one - 1), dur: one, at: 1e9 });
      if (mark.has(k)) continue;
      for (let j = 0; j < 3; j++) try { call("fx.add", { id: i.id, type: E[(k * 3 + j) % E.length] }); } catch (e) { bad.push(e.message); }
      try { call("look.set", { id: i.id, look: K[k % K.length] }); } catch (e) { bad.push(e.message); }
      if (k % 2 === 0 && !mark.has(k - 1)) call("join.set", { id: i.id, type: J[k % J.length], dur: 0.4 });
    }
    for (let k = 0; k < 12; k++) { const at = (k + 1) * (cuts * one) / 14 + 1.5, m = k % 3 ? L[k % L.length] : pics[0] || L[k % L.length]; const i = call("item.add", { src: m.id, in: 1, dur: 2, at, tr: "v2" }); Object.assign(i, { scale: 0.4, x: k % 2 ? 0.25 : -0.25, y: -0.25, rot: k * 3, blend: BLENDS[k % BLENDS.length] }); }
    for (let k = 0; k < 10; k++) try { call("sound.add", { id: N[(k * 11) % N.length], at: 4 + k * (cuts * one - 8) / 11, tr: "s1" }); } catch (e) { bad.push(e.message); }
    if (song) { const s = call("item.add", { src: song.id, in: 0, dur: Math.min(song.dur, cuts * one), at: 0, tr: "m1" }); s.vol = 0.4; }
    const text = Array.from({ length: Math.round(cuts * one * 2.2) }, (_, i) => words[i % words.length]).join(" ");
    call("caption.make", { text }); for (let k = 0; k < 4; k++) call("text.add", { text: "The kiln is open " + k, at: 5 + k * 20, dur: 3 });
    S.sel = []; keep(); fit();
    return { items: S.items.length, tracks: S.tracks.length, length: length(), bad, bytes: snap().length };
  }
  /** Only the numbered clip, cut into pieces: every picture of the file can be checked by its number. */
  function clean(cuts = 60, one = 1.5) {
    const fl = V("flash"); hold("clean"); S.items = []; S.magnet = true;
    for (let k = 0; k < cuts; k++) call("item.add", { src: fl.id, in: (k * 7) % 60 + (k % 3) * 0.5, dur: one, at: 1e9 });
    S.sel = []; keep(); fit(); return { items: S.items.length, length: length(), plan: S.items.map((i) => [i.at, i.dur, i.in]) };
  }
  return { Q, rest, clear, mid, seekTime, play, els, big, clean, V };
})();
