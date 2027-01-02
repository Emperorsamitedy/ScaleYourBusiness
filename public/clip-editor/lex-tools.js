// What Lex can do here: nine tools, and which of the editor's commands each one reaches. The page runs them and the server
// describes them to Lex, both from this one list. Every command a person has is in one tool, or in LEFT_OUT with the reason.
// A command's line: its settings, a * on those it must have, then what they mean. Tests hold this to the commands themselves.
(() => {
  const EDITS = {
    edit_clips: {
      "item.add":
        "src*, in, dur, at, tr: put a file on the timeline; a clip or picture goes on the main track unless tr says another",
      "item.insert":
        "src*, in*, dur*, at: put a part of a clip at a second and push the rest along",
      "item.overwrite":
        "src*, in*, dur*, at: put a part of a clip over what is there; the length of the video stays",
      "item.replace":
        "id, src*, in: another file in the same place, with everything done to it kept",
      "item.remove": "id, ids: take away; the main track closes up",
      "item.lift": "id: take away and leave the hole",
      "item.copy": "id",
      "item.split": "id, at",
      "item.trim": "id*, side* (start or end), to* (second on the timeline)",
      "item.trimHere":
        "id, side* (start or end), playhead: cut off everything before or after the playhead",
      "item.slip": "id*, in*: another moment of the same file in the same place",
      "item.roll": "id* (the shot before the cut), to*: move a cut; the length of the video stays",
      "item.slide": "id*, by* (seconds): move a shot between its neighbours",
      "item.stretch": "id*, dur*: the same part in another length, by changing the speed",
      "item.move": "id*, at*, tr: on the main track this changes the order",
      "item.nudge": "id, by* (frames)",
      "item.back": "id: play backwards, or forwards again",
      "item.freeze": "id, dur, playhead: freeze the frame at the playhead",
      "item.off": "id: switch off without taking away, or on again",
      "item.detach": "id: the sound of a clip as an item of its own",
      "item.close": ": close every hole on the main track",
      "item.onBeat":
        "within (most seconds a cut may move, 0.4): every cut to the nearest beat of the music",
      "item.set":
        "id, set* (scale 0..4, x, y -1.5..1.5, rot degrees, op 0..1, speed 0.1..8, vol 0..2, pan -1..1, crop.0 to crop.3 from top, right, bottom, left 0..0.95, round 0..1, blurMove 0..1)",
      "speed.ramp":
        "id, kind* (Even, Ease in, Slow middle, Hit, Ease out, Bullet, Pulse, Fast ends)",
      "graph.set":
        "id, path* (scale, x, y, rot, op, speed, vol, pan, fx.<effect id>.<setting>), points*: {t seconds into the item, v, h softness 0..1, kind}; none removes the graph",
      "graph.point": "id, path*, at: one point more, or one less",
      "graph.ease": "id, path*, kind* (smooth, out, in, sharp, over, linear, hold), point",
      "clip.steady": "id, amount 0..1: steady a shaky clip; takes some seconds",
      "follow.item":
        "id (words, a shape or a masked item), on (the clip to watch), playhead: it follows the spot it is on, from the playhead on; takes some seconds",
      "project.shape": "ratio* (9:16, 4:5, 1:1, 16:9, 4:3, 21:9)",
      "track.add": "kind* (text, video, audio), name",
      "track.set": "tr*, set* (hide, mute, solo, lock true or false, vol 0..2, pan -1..1, name)",
      "track.remove": "tr*: with what is on it",
      "marker.add": "at, name, colour",
      "marker.set": "id*, set* (name, colour, at)",
      "marker.beats": ": a marker on every beat of the music",
      "marker.clear": "",
      "mark.in": "at: the chosen part starts here",
      "mark.out": "at",
      "mark.clear": "",
      "edit.copy": "id: for a paste later in the same list",
      "edit.cut": "id",
      "edit.paste": "playhead",
      "edit.pasteLook": "id: the look of what was copied on this item",
      "media.make":
        "kind* (solid, fade, glow, grid, dots, stripes, paper, bars), colours (two, as #145530): a background, as a new file",
      "media.part": "src*, in*, out*, name: a part of a clip as a file of its own",
      "media.set": "src*, set* (rating 0..5, tags, name, bin, colour, note)",
    },
    edit_look: {
      "look.set": "look* (a look), id, amount 0..1, all (every shot)",
      "look.off": "id",
      "grade.auto": "id: light and greys put right by measuring the shot",
      "grade.match": "id, like: one shot made to look like another, by measuring both",
      "grade.matchAll": "id: every shot like this one",
      "grade.set":
        "id, step, set* (exp stops, con, high, shad, white, black, warm, tint, vib, sharp, clar all -1..1 around 0, sat 0..3 around 1, hue degrees, fade, roll, amount 0..1, bw true; ch0..7, cs0..7, cl0..7 hue, strength and light of red, orange, yellow, green, teal, blue, purple, pink; lx ly ll, mx my ml, hx hy hl wheels for dark, middle, bright; curve as 0/0 0.5/0.55 1/1)",
      "grade.step": "id, name: one colour step more",
      "grade.pick": "id, step*",
      "grade.drop": "id, step",
      "grade.off": "id, step: colour off, or on again",
      "grade.reset": "id",
      "grade.all": "id: this shot's colour on every shot",
      "grade.over": ": one colour layer over the whole video",
      "grade.select":
        "id, set* (h0 h1 s0 s1 l0 l1 0..1, soft, inv, show, on): change only one colour",
      "grade.window":
        "id, shape (ellipse, box, line, off), inv, set (w_x, w_y, w_w, w_h 0..1, w_rot, w_soft): change only one area",
      "grade.follow": "id, playhead: the coloured area follows what is in it; takes some seconds",
      "grade.keep": "id: keep this grade to use again",
      "fx.add": "id, type* (an effect), p (its settings)",
      "fx.put": "type*, id, at, p: on an item, or on a new layer over that second",
      "fx.everywhere": "type*, p: on every shot of the main track",
      "fx.spread": "id: the effects of this item on every shot",
      "fx.set": "id, fx* (the effect's id on the item), p, on, to",
      "fx.reset": "id, fx*",
      "fx.random": "id, fx*",
      "fx.remove": "id, fx: all of them when fx is left out",
      "fx.clear": "id, all (every shot)",
      "fx.preset":
        "id, name* (Film look, Home video, 1995, Family film, Clean product, Music video, Interview, Something is wrong, Dream, Comic book, Winter morning, Paper sticker, Broken screen), add",
      "fx.save": "id, name*: keep its effects to use again",
      "fx.unsave": "name*",
      "item.adjust": "at, dur: a layer whose effects and colour change everything under it",
      "mask.add":
        "id, shape* (ellipse, box, line, band, star, heart), set (x, y, w, h, rot, soft, inv)",
      "mask.set": "id, n* (from 0), set*",
      "mask.remove": "id, n*",
      "shape.add":
        "shape* (a shape), at, dur, set (x, y, scale, rot, sw, sh, fill, line, width, label)",
      "shape.style":
        "id, set* (fill, line, width, round, dash, label, stars, count, pace, draw, shade, sw, sh, value)",
      "shape.swap": "id, shape*",
    },
    edit_sound: {
      "sound.add": "id* (a sound), at, tr: a made sound or a music bed",
      "sound.toPicture":
        "cuts (a soft tap on plain cuts too), vol 0..1: a fitting sound on every transition",
      "beat.make":
        "style* (soft-house, deep-house, lofi, hiphop, trap, drill, dnb, pop, funk, disco, synthwave, ambient, piano, acoustic, cinematic, epic, corporate, jazzy, bossa, afro, amapiano, reggaeton, garage, techno, chillwave, holiday, tense, playful, waltz, minimal, folk, game, soul), dur, at, follow (change at the cuts), replace: a music bed as long as the video",
      "sound.duck":
        "by (dB, 10), attack, release, id: music down while somebody speaks or a clip sounds; by 0 takes it off",
      "sound.level": "id, lufs: about -16 for a voice, -26 for music under a voice",
      "sound.fades": "id, in, out (seconds), shape (round, straight, slow, quick)",
      "sound.fit": "id, out: music ends with the video",
      "sound.loop": "id, to: repeat until that second",
      "sound.clean": "id, amount 0..1: clean a voice; once more takes it off",
      "sound.silence": "id, under (dB, -40), min (seconds): cut the silences out",
      "sound.reset": "id",
      "desk.add": "on* (a track id, or master), type* (a sound effect), p",
      "desk.set": "on*, fx* (its number), p, is, to",
      "desk.remove": "on*, fx*",
      "master.set": "set* (vol 0..2, lift dB, limit true, ceil dB)",
      "master.level": "lufs: -14 for social; takes some seconds",
      "master.measure": ": how loud the whole video is; takes some seconds",
    },
    edit_text: {
      "text.add":
        "preset (a title), text, at, dur, set (size px of a 1080 wide picture, x, y, fill, font, rot)",
      "text.style":
        "id, set* (text, size, x, y, fill, font, weight 100..900, align left center right, caps upper as, tracking, lead, boxw, bg.kind none box line, bg.c, bg.op, lines.0.on, lines.0.c, lines.0.w, shadows.0.on, shadows.0.op, hi.w marked words as numbers from 0, hi.fill, hi.kind, curve)",
      "text.same": "id: every title like this one",
      "text.replace": "find*, with*: in every title and caption",
      "text.keep": "id, name: keep this look to use again",
      "anim.set":
        "id, when* (in, out, loop), type* (a movement, or none), dur, by (letter, word, line, all), overlap 0..1, speed, order (start, end, middle, edges, random)",
      "caption.make":
        "text* (the words, one line a caption; or a whole .srt), over (speech, video, playhead, shots), from, to, style, per (most words at once), lines (1, 2), keep",
      "caption.style": "style*, id",
      "caption.place": "y* (-0.5 top, 0 middle, 0.5 bottom)",
      "caption.split": "id, word",
      "caption.join": "id",
      "caption.shift": "by* (seconds), id, from",
      "caption.word": "id, word* (from 1), at: when that word starts",
      "caption.clear": "",
    },
    edit_joins: {
      "join.set": "id (the shot after the cut), type* (a transition, or cut), dur, p",
      "join.put": "type*, id, at, dur, p: on the cut nearest to a second",
      "join.everywhere": "type*, types (several that take turns), dur, p",
      "join.clear": "id: every one when left out",
    },
    history: {
      "edit.undo": ": take back your last edit, or after that the whole request before this one",
      "edit.redo": "",
      "version.keep": "name*: keep the video as it is now under a name",
      "project.keep": ": save now",
    },
  };
  /** What a person can press and Lex can't, and why. */
  const LEFT_OUT = {
    exporting:
      "export.set export.ready export.add export.start export.pause export.stop export.remove export.save export.watch export.check export.keep export.forget export.still export.captions export.edl export.fcpxml export.wav length.fit captions.srt grade.save sound.mixdown",
    "deleting or opening files and projects": "media.remove project.save project.open",
    "the person's own files, camera and microphone": "file.add file.voice file.screen",
    /* Nothing in the video changes: where the person looks, and what plays. */
    "the person's screen":
      "play.toggle play.seek play.back play.on play.back10 play.on10 play.start play.end play.prev play.next play.fast play.pause play.loop view.guide view.full view.graph view.in view.out view.compare open.edit open.colour open.sound open.export help.find help.keys view.fit view.magnet view.snap tool.set item.select edit.all source.in source.out source.find join.play sound.hear text.set caption.open shape.open file.make",
    /* The clip viewer's buttons: item.insert, item.overwrite and media.part do the same with numbers. */
    "the clip viewer": "source.insert source.over source.part",
  };
  const listed = (s) => s.split(" ").filter(Boolean);
  /** The settings of a command as its line gives them: {name: must it be there}. */
  const argsOf = (line) => {
    const head = line.split(/: |^:/)[0].replace(/\([^)]*\)/g, ""),
      out = {};
    for (const p of head.split(",")) {
      const m = /^\s*([a-z]+)(\*?)/.exec(p);
      if (m) out[m[1]] = m[2] === "*";
    }
    return out;
  };

  const WHAT = {
    read_timeline:
      "The video as it is now: tracks, items with their ids, and what was measured. Read it before the first edit and after a refusal that says it changed.",
    read_media:
      "What there is to work with. what: files (the clips, pictures and sounds of this project, what each shot shows, and the best parts), or a list to pick from: effects, transitions, looks, titles, movements, sounds, sound effects, caption styles, shapes, letters. search narrows it; each answer gives ids and settings.",
    look: "See and measure real frames. view: sheet (twelve frames of the whole video), cut (six frames around the cut at a second), frame (one full frame), clip (six moments of a file, by its id, between from and to). Pictures are counted, so look when it decides something.",
    edit_clips: "Change the cut: which shots, their order, length, place, speed and movement.",
    edit_look: "Change colour, effects, masks and shapes.",
    edit_sound: "Change music, sounds and levels.",
    edit_text: "Change titles, captions and how things move in and out.",
    edit_joins: "Change what happens on a cut.",
    history:
      "Take back or put back your own edits of this request, or keep a version under a name.",
  };
  const MEDIA = [
      "files",
      "effects",
      "transitions",
      "looks",
      "titles",
      "movements",
      "sounds",
      "sound effects",
      "caption styles",
      "shapes",
      "letters",
    ],
    VIEWS = ["sheet", "cut", "frame", "clip"];

  const str = (description) => ({ type: "string", ...(description ? { description } : {}) }),
    num = (description) => ({ type: ["number", "null"], ...(description ? { description } : {}) }),
    obj = (properties) => ({
      type: "object",
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    });
  const change = (names, points) =>
    obj({
      do: { type: "string", enum: names },
      id: str("the item, or empty"),
      args: {
        type: "array",
        items: obj({
          k: str(),
          v: { anyOf: [{ type: "number" }, { type: "string" }, { type: "boolean" }] },
        }),
      },
      ...(points
        ? {
            points: {
              type: "array",
              items: obj({
                t: { type: "number" },
                v: { type: "number" },
                h: { type: "number" },
                kind: { type: "string", enum: ["smooth", "linear", "hold"] },
              }),
            },
          }
        : {}),
      say: str("this step in a few words, in the person's language"),
    });
  /** The nine, as they are sent: [{name, description, input_schema}]. Always the same bytes. */
  const tools = () => [
    { name: "read_timeline", description: WHAT.read_timeline, input_schema: obj({}) },
    {
      name: "read_media",
      description: WHAT.read_media,
      input_schema: obj({ what: { type: "string", enum: MEDIA }, search: str("words, or empty") }),
    },
    {
      name: "look",
      description: WHAT.look,
      input_schema: obj({
        view: { type: "string", enum: VIEWS },
        at: num("second of the video, for cut and frame"),
        id: str("file id, for clip; or empty"),
        from: num(),
        to: num(),
      }),
    },
    ...Object.entries(EDITS).map(([name, commands]) => ({
      name,
      description:
        WHAT[name] +
        "\n" +
        Object.entries(commands)
          .map(([c, line]) => (line ? `${c} ${line}` : c))
          .join("\n"),
      input_schema: obj({
        changes: { type: "array", items: change(Object.keys(commands), name === "edit_clips") },
      }),
    })),
  ];
  /** Settings that are one of a few words, as the line gives them between brackets. */
  const PICKS = new Set(
      "item.trim.side item.trimHere.side speed.ramp.kind graph.ease.kind project.shape.ratio track.add.kind media.make.kind mask.add.shape grade.window.shape beat.make.style sound.fades.shape anim.set.when anim.set.by anim.set.order caption.make.over".split(
        " ",
      ),
    ),
    picks = (line, k) =>
      new RegExp(`(?:^|, )${k}\\*? \\(([^)]*)\\)`)
        .exec(line)?.[1]
        .split(/, | or /)
        .map((x) => x.trim());
  /** Commands that work on what is picked, or at the playhead: Lex names the item, or the second, and the page sets it first. */
  const ALSO = { id: "picks the item", playhead: "sets the second" };
  const LEX = { PICKS, picks, ALSO, EDITS, LEFT_OUT, MEDIA, VIEWS, listed, argsOf, tools };
  globalThis.LEX = LEX;
})();
