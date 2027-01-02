// Five requests that work without asking the server. Not loaded in this release. Every line is one of the editor's own commands, so each one is also an example of what Lex can do.
const planShots = () => on(mainTrack().id).filter((a) => a.kind === "clip"),
  planHas = (n) => !!CMD[n],
  planPick = (all, ...ids) => ids.find((i) => all[i]);
const LEX_PLANS = {
  async hook(T) {
    const [a, b] = planShots();
    if (!a) return "Put a clip on the main track first, and I start there.";
    const d = Math.min(a.dur, 1.2);
    if (a.dur > d + 0.1)
      await lexStep(
        T,
        "item.trim",
        { id: a.id, side: "end", to: a.at + d },
        "First shot shorter, so something changes within a second",
      );
    await lexStep(
      T,
      "graph.set",
      {
        id: a.id,
        path: "scale",
        points: [
          { t: 0, v: 1.34, h: 0.1 },
          { t: 0.22, v: 1.06, h: 0.2 },
          { t: a.dur, v: 1.16 },
        ],
      },
      "Start close, snap back, keep creeping in",
    );
    const sh = planPick(FX, "shake", "camShake", "handheld", "punch", "quake");
    if (sh) await lexStep(T, "fx.add", { id: a.id, type: sh }, FX[sh].name + " on the first shot");
    if (b)
      await lexStep(
        T,
        "join.set",
        { id: b.id, type: planPick(JOINS, "whip", "push"), dur: 0.3 },
        "Whip pan into the second shot",
      );
    const s = Object.values(SOUNDS).find((x) => /hit|impact/i.test(x.cat) && x.dur < 1.6);
    if (s && planHas("sound.add"))
      await lexStep(T, "sound.add", { id: s.id, at: 0.02 }, s.name + " on the first frame");
    if (planHas("text.add"))
      await lexStep(
        T,
        "text.add",
        { text: "Still doing it the slow way?", at: 0.1, dur: Math.max(1, a.dur - 0.1) },
        "Six words that ask the question",
      );
    return (
      "The first second now moves from the first frame, changes at " +
      d.toFixed(1) +
      " s and has a sound to stop the thumb. Play it once from the start."
    );
  },
  async words(T) {
    const L = planShots();
    if (!L[0]) return "Put a clip on the main track first, and I start there.";
    const old = S.items.filter((i) => i.kind === "text");
    if (old.length)
      await lexStep(
        T,
        "item.remove",
        { ids: old.map((i) => i.id) },
        "Old words out, " + old.length + " pieces",
      );
    const W = [
      "Here is what it is",
      "This is how it works",
      "Look what changes",
      "Made to last",
      "Ready in a moment",
      "See it for yourself",
    ];
    await lexStep(
      T,
      "text.add",
      {
        preset: "hookSame",
        text: "Still doing it\nthe slow way?",
        at: 0.05,
        dur: Math.max(1, L[0].dur - 0.1),
      },
      "A line that asks the question, on the first shot",
    );
    if (L[1])
      await lexStep(
        T,
        "caption.make",
        { text: W.slice(0, L.length - 1).join("\n"), over: "shots", from: L[1].at, style: "green" },
        "Captions after it, each word turns green as it comes",
      );
    const n = S.items.filter((i) => i.caption || i.words?.length).length;
    return (
      "One opening line and " +
      (n || "the") +
      " captions in one style, above the buttons of the apps. Click one to change what it says."
    );
  },
  async sound(T) {
    const L = planShots(),
      kinds = ["whip", "zoomThrough", "flash", "push", "zoomIn"].filter((k) => JOINS[k]);
    let n = 0;
    for (const [i, a] of L.entries())
      if (i && !a.join) {
        await lexStep(
          T,
          "join.set",
          { id: a.id, type: kinds[n % kinds.length], dur: 0.35 },
          JOINS[kinds[n % kinds.length]].name + " into shot " + (i + 1),
        );
        n++;
        if (n > 3) break;
      }
    if (planHas("sound.toPicture"))
      await lexStep(T, "sound.toPicture", {}, "A fitting sound on every transition");
    if (planHas("sound.duck"))
      await lexStep(T, "sound.duck", { by: 9 }, "Music 9 dB down where someone speaks");
    if (planHas("sound.fit"))
      await lexStep(T, "sound.fit", { out: 1 }, "Music ends with the video");
    if (planHas("master.level"))
      await lexStep(T, "master.level", { lufs: -14 }, "Whole video at -14, what the apps play at");
    return "Each transition has its own sound, the music goes down under the voice and comes back after it. Nothing peaks over.";
  },
  async colour(T) {
    const L = planShots(),
      look =
        planPick(LOOKS, "goldenHour", "golden", "warmShop", "honey") ||
        Object.values(LOOKS).find((x) => /warm/i.test(x.cat || ""))?.id;
    if (!L[0]) return "Put a clip on the main track first.";
    await lexStep(T, "grade.auto", { id: L[0].id }, "Light and greys of the first shot put right");
    for (const [i, a] of L.slice(1).entries())
      await lexStep(
        T,
        "grade.match",
        { id: a.id, like: L[0].id },
        "Shot " + (i + 2) + " matched to the first",
      );
    if (look)
      for (const [i, a] of L.entries())
        await lexStep(
          T,
          "look.set",
          { id: a.id, look, amount: 0.7 },
          LOOKS[look].name + " at 70%, shot " + (i + 1),
        );
    return (
      "All shots now share one light, with " +
      (look ? "the look " + LOOKS[look].name + " at 70%" : "no look on top") +
      ". Open Colour to see it measured."
    );
  },
  async short(T, goal = 10) {
    const L = planShots(),
      was = length();
    if (was <= goal + 0.05) return "It is already " + was.toFixed(1) + " seconds.";
    const k = goal / L.reduce((n, a) => n + a.dur, 0);
    let at = L[0].at;
    for (const [i, a] of L.entries()) {
      const d = Math.max(0.7, a.dur * k);
      await lexStep(
        T,
        "item.trim",
        { id: a.id, side: "end", to: a.at + d },
        "Shot " + (i + 1) + ": " + d.toFixed(1) + " s",
      );
      at += d;
    }
    const end = Math.max(...planShots().map((a) => a.at + a.dur));
    for (const a of [...S.items])
      if (a.tr !== mainTrack().id && a.at > end - 0.3 && a.kind !== "sound")
        await lexStep(T, "item.remove", { id: a.id }, "Took away what no longer fits");
    if (planHas("sound.fit"))
      await lexStep(T, "sound.fit", { out: 0.8 }, "Music ends with the video");
    return (
      "From " +
      was.toFixed(1) +
      " to " +
      end.toFixed(1) +
      " seconds. Every shot stays, each one a little shorter."
    );
  },
};
