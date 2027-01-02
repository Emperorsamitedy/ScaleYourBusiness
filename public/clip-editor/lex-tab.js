// The Lex tab: what the person asks, every step with its time, and the way between this page and the server. The server
// thinks and keeps the talk; each edit is made here, on the person's screen, with the editor's own commands. The person
// can go on editing meanwhile, say something more, or press Stop: what is done then stays.
const LEX_ASKS = [
    ["hook", "Make the first second impossible to scroll past"],
    ["words", "Put words on every shot, in one style"],
    ["sound", "Add sounds to the cuts and lower the music under them"],
    ["colour", "Give it one warm look and match the shots"],
    ["short", "Make a 10 second version"],
  ],
  LEX_WAY = Store.api + "/lex",
  LEX_STRIPS = 8;
/** [{who: "you", text} or {who: "lex", text, steps, ...}], oldest first. */
let lexLog = [],
  /** The request that is being worked on, or null. */
  lexNow = null,
  lexDraft = "",
  lexRead = false,
  lexHints = [],
  lexFine = null,
  lexHintT = null,
  lexDrawing = false;
/** Draws the panels again without telling anybody that the video changed. */
const lexDraw = () => {
  if (lexDrawing) return;
  lexDrawing = true;
  requestAnimationFrame(() => {
    lexDrawing = false;
    paint();
  });
};
class LexEnd extends Error {}

/* ── To the server and back ── */
/** Reads the answer line by line as it comes, and gives back its last line; null when it broke off before that. */
async function lexLines(turn, r) {
  const from = r.body.getReader(),
    text = new TextDecoder();
  let rest = "",
    last = null;
  for (;;) {
    const { done, value } = await from.read();
    rest += done ? text.decode() : text.decode(value, { stream: true });
    const L = rest.split("\n");
    rest = L.pop();
    for (const s of L) {
      if (!s) continue;
      const m = JSON.parse(s);
      if (m.t === "talk") turn.talk = m.id;
      else if (m.t === "text") turn.text += m.s;
      else if (m.t === "tool") turn.doing = m.name;
      else last = m;
      lexDraw();
    }
    if (done) return last;
  }
}
/** One question, asked with the version the server has. Gives back the last line of the answer. */
async function lexPost(turn, body) {
  let broke = 0;
  for (let n = 0; n < 12; n++) {
    await saveNow();
    if (turn.stop) throw new LexEnd("stop");
    if (["conflict", "shut"].includes(Store.state)) throw new LexEnd(T(SAVED[Store.state][1]));
    turn.ctl = new AbortController();
    let r = null,
      last = null;
    try {
      r = await fetch(LEX_WAY, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, version: Store.version }),
        signal: turn.ctl.signal,
      });
      if (r.ok) last = await lexLines(turn, r);
    } catch (e) {
      if (turn.stop) throw new LexEnd("stop");
      if (!(e instanceof TypeError || e instanceof SyntaxError)) console.error(e);
      if (r && !r.ok) throw new LexEnd(T("Something went wrong on our side"));
    }
    if (turn.stop) throw new LexEnd("stop");
    if (last && !(last.t === "fail" && last.again)) return last;
    if (r && !r.ok) {
      const d = await r.json().catch(() => ({}));
      // Our own save was on its way at the same moment: then the version is known here by now.
      if (r.status === 409 && d.version) {
        await saveNow();
        if (Store.state !== "conflict" && Store.version >= d.version) continue;
      } else if (r.status === 409 && d.busy && broke) {
        // The call that lost its line is still ending on the server.
        await restFor(3000);
        continue;
      }
      if (r.status < 500) throw new LexEnd(sayNo({ status: r.status, data: d }));
    }
    // The line broke. Once more, from where the talk stands; the server knows what it has already.
    if (++broke > 2 || (!turn.talk && broke > 1))
      throw new LexEnd(last?.error || sayNo({ status: r ? 500 : 0, data: {} }));
    turn.text = "";
    if (turn.talk)
      body = {
        ...body,
        say: undefined,
        ready: undefined,
        ...(body.results && { say: body.say }),
        talk_id: turn.talk,
        again: true,
      };
    await restFor(1200);
  }
  throw new LexEnd(T("Something went wrong on our side"));
}

/* ── What each clip shows, looked at once ── */
async function lexKnow(turn) {
  if (!lexRead) await lexOpen();
  const send = async (L) => {
    const r = await ask(LEX_WAY, "POST", {
      cards: L.map((s) => ({
        file_id: s.id,
        stills: s.at.length,
        seconds: s.dur,
        picture: s.picture,
      })),
    });
    if (r.ok) Object.assign(lexCards, r.data.cards);
    return r.ok;
  };
  let wait = [];
  for await (const s of lexSheets(new Set(Object.keys(lexCards)), () => !turn.stop)) {
    wait.push(s);
    if (wait.length < 4) continue;
    // No card is no fault: Lex then looks at the clip itself.
    if (!(await send(wait))) return;
    wait = [];
  }
  if (wait.length && !turn.stop) await send(wait);
}
/** What was asked here before, and the cards there are. Asked for once. */
async function lexOpen() {
  lexRead = true;
  const r = await ask(LEX_WAY);
  if (!r.ok) return;
  Object.assign(lexCards, r.data.cards);
  const L = (r.data.talks || []).flatMap((t) => [
    { who: "you", text: t.say },
    { who: "lex", steps: [], text: t.answer || T("This one was stopped") },
  ]);
  lexLog = [...L, ...lexLog];
  lexDraw();
}

/* ── The finished video, for the second reader ── */
async function lexFinal(turn) {
  const d = lexTimeline(),
    cuts = S.items
      .filter((i) => i.tr === mainTrack().id && !i.off && i.at > 0.05)
      .map((i) => i.at)
      .sort((a, b) => a - b),
    some =
      cuts.length <= LEX_STRIPS
        ? cuts
        : Array.from(
            { length: LEX_STRIPS },
            (_, k) => cuts[Math.round((k * (cuts.length - 1)) / (LEX_STRIPS - 1))],
          ),
    pictures = [],
    seen = [];
  for (const q of [{ view: "sheet" }, ...some.map((at) => ({ view: "cut", at }))]) {
    if (turn.stop) throw new LexEnd("stop");
    const r = await lexLook(turn, q);
    if (!r.picture) continue;
    pictures.push(r.picture);
    seen.push(
      q.view === "sheet"
        ? "picture 1: the whole video"
        : `a strip round the cut at ${lexR(q.at)} s`,
    );
  }
  const words = S.items
    .filter((i) => i.kind === "text" && !i.off)
    .sort((a, b) => a.at - b.at)
    .map((i) => ({
      at: lexR(i.at),
      dur: lexR(i.dur),
      ...(i.cap ? { caption: 1 } : {}),
      says: String(i.text).slice(0, 160),
    }));
  return {
    pictures,
    facts: JSON.stringify({
      pictures: seen,
      numbers: d.numbers,
      faults: d.faults,
      sound: d.sound,
      words: words.slice(0, 80),
    }),
  };
}

/* ── One request ── */
let lexKeyNo = 0;
async function lexSay(text, ready = null) {
  text = String(text || "")
    .trim()
    .slice(0, 2000);
  if (!text) return;
  if (!Store.can.edit) return note(T("You can look at this project, not change it"));
  // Said while Lex works: it goes along with the next answers.
  if (lexNow) {
    lexNow.also = [lexNow.also, text].filter(Boolean).join("\n");
    lexLog.splice(-1, 0, { who: "you", text });
    return lexDraw();
  }
  const turn = {
    who: "lex",
    key: "lex-" + ++lexKeyNo,
    name: T("Lex: {1}", text.slice(0, 50)),
    text: "",
    steps: [],
    undo: [],
    redo: [],
    changes: 0,
    seen: lexMark(),
    stop: false,
    doing: "clips",
  };
  lexNow = turn;
  lexLog.push({ who: "you", text }, turn);
  lexDraw();
  try {
    await lexKnow(turn);
    turn.doing = "";
    let body = { say: text, ...(ready ? { ready } : {}) };
    for (;;) {
      const m = await lexPost(turn, body).catch((e) => {
        // No second look: the edit is made all the same.
        if (body.check && !turn.stop) return { t: "done", text: "" };
        throw e;
      });
      if (m.t === "calls") {
        turn.text = "";
        const results = [];
        for (const c of m.calls) {
          turn.doing = c.name;
          lexDraw();
          results.push({ id: c.id, ...(await lexTool(turn, c.name, c.input)) });
          if (turn.stop) throw new LexEnd("stop");
        }
        body = { talk_id: turn.talk, results, ...(turn.also ? { say: turn.also } : {}) };
        turn.also = "";
      } else if (m.t === "check") {
        turn.text = "";
        turn.doing = "check";
        lexDraw();
        body = { talk_id: turn.talk, check: await lexFinal(turn) };
      } else if (m.t === "done") {
        turn.text = m.text || T("Done");
        break;
      } else throw new LexEnd(m.error);
    }
  } catch (e) {
    turn.text = turn.stop
      ? turn.steps.length
        ? T("Stopped. What was done so far is on the timeline. Undo takes it back.")
        : T("Stopped. Nothing was changed.")
      : e instanceof LexEnd
        ? e.message
        : T("Something went wrong on our side");
    if (!(e instanceof LexEnd)) console.error(e);
  }
  turn.doing = "";
  lexNow = null;
  lexFine = null;
  changed();
  saveNow();
  if (turn.also && !turn.stop) return lexSay(turn.also);
}
function lexStop() {
  const turn = lexNow;
  if (!turn || turn.stop) return;
  turn.stop = true;
  turn.ctl?.abort();
  if (turn.talk) ask(LEX_WAY, "POST", { talk_id: turn.talk, stop: true });
  lexDraw();
}

/* ── The same rules for a person: a hint, never a refusal ── */
const lexHint = (f) => {
  const t = tc(f.t);
  return {
    short: () => T("The shot at {1} is only {2} frames long", t, f.n.frames),
    file: () => T("The clip at {1} runs past the end of its file", t),
    read: () =>
      T(
        "The words at {1} are there {2} s and take {3} s to read",
        t,
        num(f.n.has, 1),
        num(f.n.need, 1),
      ),
    cover: () => T("The buttons of the apps cover the words at {1}", t),
    product: () => T("The product at {1} has lost its own colour", t),
    word: () =>
      f.n.to == null
        ? T("The cut at {1} is inside a word", t)
        : T("The cut at {1} is inside a word. Between words is {2}", t, tc(f.n.to)),
    peak: () => T("The sound of the whole video goes over {1} dB", LEX_RULES.CRAFT.peak),
  }[f.rule]();
};
/** What the person's own changes broke since the last time all was looked at. */
function lexCheck() {
  if (lexNow) return;
  if (held != null) return lexSoon();
  const F = LEX_RULES.faults(lexFacts());
  lexFine ??= new Set(F.map(lexFault));
  const had = new Set(lexHints.map(lexFault)),
    now = F.filter((f) => !lexFine.has(lexFault(f))),
    fresh = now.find((f) => !had.has(lexFault(f)));
  if (now.map(lexFault).join() === [...had].join()) return;
  lexHints = now;
  if (fresh) note(lexHint(fresh));
  lexDraw();
}
const lexSoon = () => {
  clearTimeout(lexHintT);
  lexHintT = setTimeout(lexCheck, 700);
};

/* ── The tab ── */
const lexDoing = (m) =>
  T(
    {
      clips: "Looking at your clips",
      look: "Looking at the picture",
      read_timeline: "Reading the timeline",
      read_media: "Looking at what there is",
      check: "Watching the finished video once more",
    }[m.doing] || (m.steps.length ? "Working" : "Thinking about your video"),
  );
function lexView() {
  const one = (m, i) =>
      m.who === "you"
        ? `<p class="you">${esc(m.text)}</p>`
        : `<div class="lex">${
            m.steps.length
              ? `<ol>${m.steps.map((s, k) => `<li><button data-act="lex-step" data-id="${i},${k}"><span>${tc(s.t)}</span>${esc(s.what)}</button></li>`).join("")}</ol>`
              : ""
          }${m.text ? `<p>${esc(m.text)}</p>` : ""}${
            m === lexNow && !m.text
              ? `<p class="wait">${m.stop ? T("Stopping") : lexDoing(m)}</p>`
              : ""
          }</div>`,
    may = Store.can.edit;
  return `<div class="log" id="log" role="log" aria-label="${T("What you and Lex said")}" data-scroll="log"><div class="lex"><p>${T("Tell me what to change, or change anything yourself. Every tool you have, I have.")}</p></div>${lexLog.map(one).join("")}</div>${
    lexHints.length && !lexNow
      ? `<ul class="asks" aria-label="${T("Worth a look")}">${lexHints
          .slice(0, 3)
          .map(
            (f, k) =>
              `<li><button data-act="lex-hint" data-id="${k}">${esc(lexHint(f))}</button></li>`,
          )
          .join("")}</ul>`
      : ""
  }${
    lexNow
      ? `<div class="row pad"><button data-act="lex-stop"${lexNow.stop ? " disabled" : ""}>${T("Stop")}</button></div>`
      : // On a phone the talk needs the room once there is one.
        may && !(phone.matches && lexLog.length)
        ? `<ul class="asks" aria-label="${T("Ready requests")}">${LEX_ASKS.map(([k, n]) => `<li><button data-act="lex-ask" data-id="${k}">${T(n)}</button></li>`).join("")}</ul>`
        : ""
  }${
    may
      ? `<form id="say"><textarea id="say-in" rows="1" maxlength="2000" placeholder="${T("Tell Lex what to change")}" aria-label="${T("Tell Lex what to change")}">${esc(lexDraft)}</textarea><button class="go" aria-label="${T("Send")}">${I.send}</button></form>`
      : `<p class="fact">${T("Your role can look at this project and play it, not change it.")}</p>`
  }`;
}
let lexWas = "";
function lexPaint(r) {
  const l = $("#log", r),
    m = lexLog.at(-1),
    n = [lexLog.length, m?.steps?.length ?? 0, m?.text.length ?? 0].join();
  if (l && n !== lexWas) {
    lexWas = n;
    l.scrollTop = 1e6;
  }
}
panel({
  id: "lex",
  name: "Lex",
  icon: I.lex,
  where: "right",
  order: 1,
  html: () => lexView(),
  paint: (r) => lexPaint(r),
});
act("lex-ask", (el) => {
  const a = LEX_ASKS.find((x) => x[0] === el.dataset.id);
  lexSay(T(a[1]), a[0]);
});
act("lex-stop", lexStop);
const lexTo = (id, t) => {
  const i = id && item(id);
  if (i) S.sel = [i.id];
  seek(i ? i.at + 0.05 : t);
  changed();
};
act("lex-step", (el) => {
  const [i, k] = el.dataset.id.split(",").map(Number),
    s = lexLog[i]?.steps[k];
  if (s) lexTo(s.id, s.t);
});
act("lex-hint", (el) => {
  const f = lexHints[+el.dataset.id];
  if (f) lexTo(f.id, f.t);
});
document.addEventListener("input", (e) => {
  if (e.target.id === "say-in") lexDraft = e.target.value;
});
document.addEventListener("submit", (e) => {
  if (e.target.id !== "say") return;
  e.preventDefault();
  const v = lexDraft;
  lexDraft = "";
  $("#say-in").value = "";
  lexSay(v);
});
document.addEventListener("keydown", (e) => {
  if (e.target.id === "say-in" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});

/** Words said to Lex in the chat of ScaleX come along once, in this tab only (components/clips/open-editor.ts). */
function lexBrought() {
  try {
    const d = JSON.parse(sessionStorage.getItem("scalex-lex-say") || "null");
    sessionStorage.removeItem("scalex-lex-say");
    return d && location.pathname === d.href && typeof d.text === "string" ? d.text : null;
  } catch {
    return null;
  }
}
/** The first time the project stands: what was said before, and what was brought along. */
async function lexBegin() {
  const said = lexBrought();
  await lexOpen();
  if (!said) return;
  if (wide.matches ? UI.right !== "lex" : UI.sheet !== "lex") show("lex");
  // With no clip there is nothing to edit yet: the words wait in the box.
  if (media.some((m) => !m.lost && !m.refused)) lexSay(said);
  else {
    lexDraft = said.slice(0, 2000);
    lexDraw();
  }
}
onChange(() => {
  if (!Store.version) return;
  if (!lexRead) lexBegin();
  lexSoon();
});
