// The rules of the craft that code can check, and the numbers Lex works to. One file for both sides: the editor's page
// loads it as it is, and lib/clips/craft.ts runs the same file on the server. It touches no page and no project: it is
// given a plain view of the video and gives back what is wrong with it. A person gets a hint, Lex gets a refusal.
(() => {
  const CRAFT = {
    fps: 30,
    /** A shot of fewer frames than this is a mistake, not a cut. */
    shot_frames: 3,
    /** Words: letters a second a person reads, and time to find them. Captions run with the speech, so they may go faster. */
    read_letters: 17,
    read_start: 0.3,
    title_least: 0.8,
    caption_letters: 25,
    caption_least: 0.3,
    /** What the apps lay over a tall video, in parts of the picture from its middle: names on top, text below, buttons on the right. */
    cover: { top: -0.39, bottom: 0.29, right: 0.36, from: -0.08, slack: 0.012 },
    /** Sound: the whole video never goes over this. */
    peak: -1,
    loudness: -14,
    /** A cut in speech goes where the sound drops under this share of the loudest sound around it. */
    word_dip: 0.35,
    word_edge: 0.04,
    /** Under this a stretch of sound is a pause. */
    silent: 0.05,
    /** A product keeps its own colour: the most a shot that shows it may be changed. */
    product: {
      exp: [-0.7, 1],
      sat: [0.85, 1.2],
      hue: [-6, 6],
      warm: [-0.25, 0.25],
      tint: [-0.15, 0.15],
      ch: [-10, 10],
      cs: [-0.3, 0.3],
      cl: [-0.2, 0.2],
      wash: 0.15,
    },
    /** Aims, measured and told to Lex as numbers. Missing one is no fault. */
    aim: {
      first_change: 1.5,
      cuts_a_minute: [17, 30],
      shot: [2, 3.5],
      shot_least: 0.4,
      silence: 0.7,
      hook_words: 8,
      caption_words: [2, 4],
      hard_cuts: 0.9,
    },
  };
  const r2 = (v) => Math.round(v * 100) / 100,
    at = (v) => r2(v) + " s",
    letters = (s) =>
      String(s || "")
        .replace(/\s+/g, " ")
        .trim().length;

  /** How long words have to stand to be read. */
  const readTime = (i) =>
    i.cap
      ? Math.max(CRAFT.caption_least, letters(i.text) / CRAFT.caption_letters)
      : Math.max(CRAFT.title_least, letters(i.text) / CRAFT.read_letters + CRAFT.read_start);

  /* ── Speech ── */
  /** Fifty values a second of a file's loudness. Is somebody in the middle of a word at t? */
  function midWord(wave, t) {
    const k = Math.round(t * 50);
    if (!wave || k <= 1 || k >= wave.length - 2) return false;
    let top = 0;
    for (let i = Math.max(0, k - 25); i <= Math.min(wave.length - 1, k + 25); i++)
      if (wave[i] > top) top = wave[i];
    const here = Math.max(wave[k - 1], wave[k], wave[k + 1]);
    return top > 0.05 && here > top * CRAFT.word_dip;
  }
  /** The nearest second of the file where a cut falls between words, within half a second, or null. */
  function gapNear(wave, t) {
    for (let d = 1; d <= 25; d++)
      for (const s of [t - d * 0.02, t + d * 0.02]) if (s > 0 && !midWord(wave, s)) return s;
    return null;
  }

  /* ── Colour ── */
  /** What is too much on a shot that shows the product: [setting, value, least, most], or null. */
  function offColour(nodes) {
    const P = CRAFT.product,
      sum = {};
    for (const n of nodes || []) {
      if (n.on === false || n.win?.on) continue;
      const k = n.amount ?? 1;
      if (k <= 0) continue;
      if (n.bw) return ["bw", 1, 0, 0];
      for (const w of ["ss", "hs"]) if ((n[w] ?? 0) * k > P.wash) return [w, n[w], 0, P.wash];
      for (const c of "rgb")
        for (const d of "rgb") {
          const v = n["x" + c + d];
          if (v != null && Math.abs(v - (c === d ? 1 : 0)) * k > P.wash)
            return ["x" + c + d, v, 0, P.wash];
        }
      for (const s of ["exp", "hue", "warm", "tint"]) sum[s] = (sum[s] ?? 0) + (n[s] ?? 0) * k;
      sum.sat = (sum.sat ?? 1) * (1 + ((n.sat ?? 1) - 1) * k);
      for (let i = 0; i < 8; i++)
        for (const s of ["ch", "cs", "cl"]) {
          const v = (n[s + i] ?? 0) * k;
          if (v < P[s][0] - 1e-6 || v > P[s][1] + 1e-6) return [s + i, n[s + i], ...P[s]];
        }
    }
    for (const s of ["exp", "hue", "warm", "tint", "sat"])
      if (sum[s] != null && (sum[s] < P[s][0] - 1e-6 || sum[s] > P[s][1] + 1e-6))
        return [s, r2(sum[s]), ...P[s]];
    return null;
  }

  const shots = (v) => v.items.filter((i) => i.main && !i.off).sort((a, b) => a.at - b.at);

  /**
   * Every fault in a view: [{rule, id, t, n, say}]. `n` holds the numbers a hint says, `say` is the whole of it in English:
   * which item, which second, which rule, and what would work.
   * view: { w, h, limit, ceil, waves: {src: [...]}, items: [{id, kind, main, off, mute, at, dur, in, used, file, src, talks,
   *   back, freeze, speed, text, cap, one, heard, box: {l, r, a, b}, product, grade}] }; a field nobody knows is left out.
   */
  function faults(v) {
    const out = [],
      add = (rule, i, t, n, say) => out.push({ rule, id: i?.id ?? "", t: r2(t), n, say }),
      M = shots(v),
      least = CRAFT.shot_frames / CRAFT.fps;
    for (const i of v.items) {
      if (i.off) continue;
      const who = `${i.id} at ${at(i.at)}`;
      if (i.main && i.dur < least - 1e-3)
        add(
          "short",
          i,
          i.at,
          { frames: Math.round(i.dur * CRAFT.fps) },
          `${who}: the shot is ${Math.round(i.dur * CRAFT.fps)} frames long and no shot is shorter than ${CRAFT.shot_frames}. Make it ${r2(least)} s or longer, or take it out.`,
        );
      if (i.file != null && !i.freeze && (i.in < -0.02 || i.in + i.used > i.file + 0.05))
        add(
          "file",
          i,
          i.at,
          { file: r2(i.file) },
          `${who}: it plays from ${at(i.in)} to ${at(i.in + i.used)} of a file that is ${at(i.file)} long. Start at ${at(Math.max(0, i.file - i.used))} at the latest, or make it ${at(Math.max(0, i.file - Math.max(0, i.in)))} long.`,
        );
      if (i.kind === "text" && letters(i.text)) {
        const need = readTime(i);
        if (!i.heard && !i.one && i.dur < need - 0.04)
          add(
            "read",
            i,
            i.at,
            { has: r2(i.dur), need: r2(need) },
            `${who}: ${letters(i.text)} letters stand ${at(i.dur)} and take ${at(need)} to read. Give them ${at(need)}, or use fewer words.`,
          );
        const c = CRAFT.cover,
          b = i.box;
        if (b && v.h / v.w > 1.5) {
          const over =
            b.a < c.top - c.slack
              ? ["top", `lower: its top edge is at y ${r2(b.a)} and has to be at ${c.top} or below`]
              : b.b > c.bottom + c.slack
                ? [
                    "bottom",
                    `higher: its bottom edge is at y ${r2(b.b)} and has to be at ${c.bottom} or above`,
                  ]
                : b.r > 0.5 + c.slack || b.l < -0.5 - c.slack
                  ? ["side", "inside the picture: make it smaller or move it in"]
                  : b.r > c.right + c.slack && b.b > c.from
                    ? [
                        "right",
                        `left or smaller: its right edge is at x ${r2(b.r)} and has to be at ${c.right} or less that low in the picture`,
                      ]
                    : null;
          if (over)
            add(
              "cover",
              i,
              i.at,
              { side: over[0] },
              `${who}: the buttons of the apps lie over these words. Move them ${over[1]}.`,
            );
        }
      }
      if (i.product) {
        const c = offColour(i.grade);
        if (c)
          add(
            "product",
            i,
            i.at,
            { setting: c[0] },
            c[0] === "bw"
              ? `${who}: this shot shows the product, so it keeps its colour. No black and white on it.`
              : `${who}: this shot shows the product and its colour would change too much (${c[0]} is ${r2(c[1])}, and ${c[2]} to ${c[3]} is the limit). Use a weaker amount, or colour only an area beside it.`,
          );
      }
    }
    /* A cut inside a word: where a file that talks starts or ends, unless the sound runs on. */
    for (const i of v.items) {
      if (i.off || i.mute || !i.talks || i.freeze || i.back || i.used == null) continue;
      const wave = v.waves?.[i.src],
        sp = i.dur > 0 ? i.used / i.dur : 1,
        next = (e, t) =>
          v.items.some(
            (q) =>
              q !== i &&
              q.src === i.src &&
              !q.off &&
              (e === "end"
                ? Math.abs(q.at - (i.at + i.dur)) < 0.03 && Math.abs(q.in - t) < 0.05
                : Math.abs(q.at + q.dur - i.at) < 0.03 && Math.abs(q.in + q.used - t) < 0.05),
          );
      for (const [e, t, T] of [
        ["start", i.in, i.at],
        ["end", i.in + i.used, i.at + i.dur],
      ]) {
        if (!midWord(wave, t) || next(e, t)) continue;
        const g = gapNear(wave, t),
          to = g == null ? null : r2(T + (g - t) / (sp || 1));
        add(
          "word",
          i,
          T,
          { side: e, ...(to == null ? {} : { to }) },
          `${i.id}: its ${e} at ${at(T)} falls inside a spoken word. ${to == null ? "Cut in the next pause." : `The nearest gap between words is at ${at(to)}: trim the ${e} to there.`}`,
        );
      }
    }
    /* The same where captions carry the real times of the words. */
    for (const [k, b] of M.entries()) {
      const a = M[k - 1];
      if (!a || (a.src === b.src && Math.abs(a.in + a.used - b.in) < 0.05)) continue;
      for (const c of v.items)
        for (const w of c.heard || []) {
          const s = c.at + w.t,
            e = s + w.d;
          if (
            b.at > s + CRAFT.word_edge &&
            b.at < e - CRAFT.word_edge &&
            !out.some((f) => f.rule === "word" && Math.abs(f.t - b.at) < 0.05)
          )
            add(
              "word",
              b,
              b.at,
              { side: "start", to: r2(e) },
              `${b.id}: the cut at ${at(b.at)} falls inside a spoken word. Cut at ${at(s)} or ${at(e)}.`,
            );
        }
    }
    if (v.limit === false || (v.ceil ?? CRAFT.peak) > CRAFT.peak + 1e-6)
      add(
        "peak",
        null,
        0,
        {},
        `The sound of the whole video may peak at ${CRAFT.peak} dB and no higher: keep the limiter on (master.set limit true) and its ceiling at ${CRAFT.peak} or lower.`,
      );
    return out;
  }

  /** The joints where two parts of one person's speech meet that weren't next to each other when they said it. */
  function joined(v) {
    const M = shots(v),
      out = [];
    for (const [k, b] of M.entries()) {
      const a = M[k - 1];
      if (!a || !a.talks || !b.talks || a.src !== b.src || a.mute || b.mute) continue;
      const end = a.in + a.used;
      if (Math.abs(a.at + a.dur - b.at) >= 0.05 || Math.abs(b.in - end) <= 0.1) continue;
      // Only a pause was taken out: what was said is still what was said.
      const wave = v.waves?.[a.src],
        gone = b.in > end && wave ? wave.slice(Math.ceil(end * 50), Math.floor(b.in * 50)) : null;
      if (gone && gone.every((x) => x < CRAFT.silent)) continue;
      out.push({ id: b.id, t: r2(b.at) });
    }
    return out;
  }

  /** What is measured about a video without playing it. Aims are in CRAFT.aim. */
  function numbers(v) {
    const M = shots(v),
      L = M.map((i) => i.dur).sort((a, b) => a - b),
      end = v.items.reduce(
        (m, i) => (i.off || i.kind === "sound" ? m : Math.max(m, i.at + i.dur)),
        0,
      ),
      see = v.items.filter((i) => i.kind !== "sound" && !i.off),
      starts = see.flatMap((i) => [i.at, i.at + i.dur]).filter((t) => t > 0.05 && t < end - 0.05),
      moves = see.flatMap((i) => (i.moves || []).map((t) => i.at + t)).filter((t) => t > 0.05),
      change = Math.min(...starts, ...moves),
      holes = M.slice(1)
        .map((b, k) => [M[k].at + M[k].dur, b.at])
        .filter(([a, b]) => b - a > 0.02);
    return {
      length: r2(end),
      shots: M.length,
      cuts_a_minute: end ? r2(((M.length - 1) / end) * 60) : 0,
      first_change: isFinite(change) ? r2(change) : null,
      shortest_shot: L.length ? r2(L[0]) : null,
      middle_shot: L.length ? r2(L[Math.floor(L.length / 2)]) : null,
      longest_shot: L.length ? r2(L[L.length - 1]) : null,
      hard_cuts:
        M.length > 1 ? r2(M.slice(1).filter((i) => !i.join).length / (M.length - 1)) : null,
      shots_with_effects: M.filter((i) => i.fx).length,
      titles: see.filter((i) => i.kind === "text" && !i.cap).length,
      captions: see.filter((i) => i.cap).length,
      ...(holes.length ? { black_holes: holes.map((h) => h.map(r2)) } : {}),
      faults: faults(v).length,
    };
  }

  globalThis.LEX_RULES = { CRAFT, faults, joined, numbers, readTime, midWord, gapNear, offColour };
})();
