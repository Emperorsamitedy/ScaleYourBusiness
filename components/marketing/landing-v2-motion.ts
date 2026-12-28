// The v2 landing page's motion (specs/ux-spec-v1.md §7.1b) — everything
// that moves once LandingV2 has rendered: the filmed scenes mixed by
// scroll, the product tour, and each screen's own demonstration. It
// works on the rendered page through [data-m] hooks and never decides
// what a figure is: every word and amount arrives formatted, in the
// reader's language, from the component (MotionWords).
//
// Reduced motion: no video, no loops, no leaning or pinned screens — each
// screen stands in its finished state and the scenes are their still frames.

import {
  V2,
  chartSeries,
  scanLeaks,
  scanTotal,
  type Candle,
  type CheckKind,
} from "../../lib/marketing/landing-v2";
import {
  FIRST_AT,
  FIRST_MS,
  YES_AT,
  glide,
  glideMs,
  heldFor,
  leakShown,
  part,
  pinFits,
  samePlace,
  settle,
  stepMs,
  yesBy,
} from "../../lib/marketing/tour";
import { isPlainClick } from "../../lib/nav/new-tab";

export interface MotionQuestion {
  question: string;
  options: string[];
  /** Which option the demo's pointer picks. */
  pick: number;
  label: string;
  value: string;
  source: string;
}

export interface MotionWords {
  /** The tour's five screen names, in order. */
  screens: string[];
  facts: (count: number) => string;
  questions: MotionQuestion[];
  /** What the campaign loses a month, before it is paused. */
  leak_minor: number;
  onRecord: (count: number) => string;
  scanned: (pct: number) => string;
  found: (count: number, unpriced: number) => string;
  aMonth: (low_minor: number, high_minor: number) => string;
  dayOf: (day: number) => string;
  money: (amount_minor: number) => string;
  /** The free-check demo's own sales figure, in the money the free check shows this reader. */
  checkSales: (amount_minor: number) => string;
  /** A count of sales, on the tour's plan. */
  sales: (count: number) => string;
  range: (low_minor: number, high_minor: number) => string;
  /** The margin, a percent with one decimal. */
  margin: (pct: number) => string;
  /** The free-check demo: sales per person a month, and the EU average's line. */
  checkBeside: (kind: CheckKind, sales_minor: number) => { own: string; average: string };
  sorted: string;
  clock: () => string;
}

const VIEW = { W: 560, H: 230, L: 14, R: 14, T: 14, B: 22 } as const;

/** Where a candle sits in the chart's 560 × 230 view; the component draws with it, the motion reads with it. */
export function chartGeo(series: Candle[]) {
  const lo = Math.min(...series.map((d) => d.low_minor)) * 0.97;
  const hi = Math.max(...series.map((d) => d.slipped_minor)) * 1.02;
  const slot = (VIEW.W - VIEW.L - VIEW.R) / series.length;
  return {
    ...VIEW,
    bw: slot * 0.58,
    x: (i: number) => VIEW.L + (i + 0.5) * slot,
    y: (v: number) => VIEW.T + (1 - (v - lo) / (hi - lo)) * (VIEW.H - VIEW.T - VIEW.B),
  };
}

/** The tour opens on the diagnosis: the money at stake is the first thing a visitor reads. */
export const TOUR_START = 2;

/** Where each demonstration stood when the page changed its language. */
export interface Kept {
  step: number;
  played: number;
  lasts: number;
  /** How many of the interview's questions had been answered. */
  asked: number;
  sealed: boolean;
  approved: boolean;
  plan: number;
  sorted: boolean;
  kind: string;
  sales: string;
  /** Which questions at the foot of the page were open. */
  open: boolean[];
}

/**
 * Remember which part of which section is in the middle of the screen; the
 * returned function scrolls back to it after the words, and so the heights,
 * have changed.
 */
export function holdPlace(): () => void {
  if (window.scrollY < 1) return () => undefined;
  const vh = window.innerHeight;
  const at = Array.from(document.querySelectorAll<HTMLElement>(".lx .s")).find(
    (s) => s.getBoundingClientRect().bottom > vh / 2,
  );
  if (!at) return () => undefined;
  const r = at.getBoundingClientRect();
  const share = (vh / 2 - r.top) / r.height;
  return () => {
    const s = document.getElementById(at.id)?.getBoundingClientRect();
    if (!s) return;
    const top = samePlace(share, s.top + window.scrollY, s.height, vh);
    window.scrollTo({ top, behavior: "instant" });
  };
}

/**
 * Start the page's motion on a rendered LandingV2; the returned function
 * stops all of it and says where each demonstration stood, for the page to
 * go on from in another language (`was`).
 */
export function mountLandingV2(
  root: HTMLElement,
  w: MotionWords,
  was: Kept | null = null,
): () => Kept {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** One column (the breakpoint of app/landing-v2.css). */
  const oneColumn = window.matchMedia("(max-width: 900px)");
  const narrow = () => oneColumn.matches;
  let alive = true;
  const timers = new Set<number>();
  const offs: (() => void)[] = [];

  const later = (ms: number, fn: () => void): number => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (alive) fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const on = (el: EventTarget, ev: string, fn: EventListener, opts?: AddEventListenerOptions) => {
    el.addEventListener(ev, fn, opts);
    offs.push(() => el.removeEventListener(ev, fn, opts));
  };
  const one = <T extends Element = HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-m="${name}"]`);
    if (!el) throw new Error(`landing-v2: the page has no "${name}"`);
    return el;
  };
  const all = <T extends Element = HTMLElement>(sel: string): T[] =>
    Array.from(root.querySelectorAll<T>(sel));
  const el = (tag: string, cls: string, text?: string): HTMLElement => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  // Opened on a link to one of its parts: the pinned sections above grow once the motion
  // starts, so the reader is put back on that part after they have (in "the filmed world").
  const linked = was ? null : document.getElementById(window.location.hash.slice(1));
  const landed = linked && Math.abs(linked.getBoundingClientRect().top) < 2 ? linked : null;

  root.classList.add("js");
  offs.push(() => root.classList.remove("js"));

  // What the reader already sees stands as it is: it is never taken away to be shown again.
  root.classList.add("steady");
  for (const n of all(".rv, .win.pre")) {
    if (n.getBoundingClientRect().top >= window.innerHeight) continue;
    n.classList.add("shown", "stood");
  }
  const loose = () => root.classList.remove("steady");
  requestAnimationFrame(() => requestAnimationFrame(loose));
  offs.push(loose);

  // Reveals: copy rises in; a screen is printed top to bottom, then tells its demo to start.
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("shown");
        e.target.dispatchEvent(new Event("shown"));
        io.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -14% 0px" },
  );
  all(".rv, .win.pre")
    .filter((n) => !n.classList.contains("stood"))
    .forEach((n) => io.observe(n));
  offs.push(() => io.disconnect());

  /** Run `then` once this screen is on the page: now, if it already stands. */
  const whenShown = (screen: HTMLElement, then: () => void) => {
    if (screen.classList.contains("shown")) then();
    else on(screen, "shown", then, { once: true });
  };
  /** One of two texts in the same place shows; the change between them is the stylesheet's. */
  const turn = (first: string, second: string, done: boolean) => {
    one(first).classList.toggle("off", done);
    one(second).classList.toggle("off", !done);
  };

  // ── a link to a part of the page glides there, and the keyboard goes with it ──
  {
    let frame = 0;
    const halt = () => cancelAnimationFrame(frame);
    const go = (to: HTMLElement) => {
      halt();
      const from = window.scrollY;
      // A section's own top room is taller than the fixed header, so its top is where to stop.
      const end = () =>
        Math.min(
          to.getBoundingClientRect().top + window.scrollY,
          document.documentElement.scrollHeight - window.innerHeight,
        );
      const lasts = reduced ? 0 : glideMs(end() - from, window.innerHeight);
      const start = performance.now();
      const move = () => {
        const k = lasts === 0 ? 1 : part(performance.now() - start, 0, lasts);
        window.scrollTo({ top: from + (end() - from) * glide(k), behavior: "instant" });
        if (k < 1) frame = requestAnimationFrame(move);
      };
      move();
    };
    on(root, "click", (ev) => {
      const e = ev as MouseEvent;
      if (e.defaultPrevented || !isPlainClick(e)) return;
      const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
      const hash = link?.getAttribute("href") ?? "";
      const to = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
      if (!to) return;
      e.preventDefault();
      if (window.location.hash !== hash) window.history.pushState(null, "", hash);
      go(to);
      const heading = to.querySelector<HTMLElement>("h1, h2");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
    });
    // The reader's own hand always wins.
    for (const ev of ["wheel", "touchstart", "keydown"]) on(window, ev, halt, { passive: true });
    offs.push(halt);
  }

  /** Move a screen's pointer onto something inside the same box, the way a screen recording looks. */
  const pointTo = (cur: HTMLElement, target: Element, then?: () => void) => {
    const boxEl = cur.parentElement;
    if (!boxEl) return;
    const box = boxEl.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    const k = box.width / boxEl.offsetWidth || 1;
    const x = (r.left - box.left + Math.min(r.width * 0.6, r.width - 14)) / k;
    const y = (r.top - box.top + r.height * 0.55) / k;
    cur.classList.add("show");
    cur.style.transform = `translate(${x}px,${y}px)`;
    if (then) later(950, then);
  };

  /** Each demonstration says here where it stands. */
  const state = {
    tour: () => ({ step: TOUR_START, played: 0, lasts: stepMs(0) }),
    asked: () => 0,
    sealed: () => false,
    approved: () => false,
    plan: () => 0,
    sorted: () => false,
  };

  // ── hero: the product tour, five steps on a loop ──
  // One clock runs it. A step is drawn from how much of it has played (k, 0
  // to 1), so it can pause in the middle, go on from there, and play slower
  // when its tab is pressed again (lib/marketing/tour.ts).
  {
    const tour = one("tour");
    const scenes = all(".scene");
    const tabs = all<HTMLButtonElement>(".tabs button");
    const lines = tabs.map((t) => t.querySelector<HTMLElement>("i"));
    const cur = one("tourCur");
    const scr = one("tourScr");

    /** A line's share of the step: the later its number (--i), the later it lands. */
    const landed = scenes.map((s) =>
      Array.from(s.querySelectorAll<HTMLElement>(".st")).map((node) => {
        const from = 0.03 + Number(node.style.getPropertyValue("--i") || 0) * 0.055;
        return { node, from };
      }),
    );
    const show = (name: string, on: boolean) => one(name).classList.toggle("off", !on);
    /** Fresh ink: the marker runs under the figure, then dries. */
    const ink = (name: string, k: number, from: number) => {
      const node = one(name);
      node.style.setProperty("--s", settle(part(k, from, from + 0.16)).toFixed(3));
      node.style.setProperty("--m", (1 - part(k, from + 0.3, from + 0.5)).toFixed(3));
    };

    // Connect: each source's own line is drawn, and only then does it say connected.
    const conns = all(".conn").map((row) => ({
      wire: row.querySelector<HTMLElement>(".wire"),
      flags: Array.from(row.querySelectorAll(".flag")),
    }));
    const connect = (k: number) =>
      conns.forEach((c, i) => {
        const made = part(k, 0.14 + i * 0.19, 0.36 + i * 0.19);
        if (c.wire) c.wire.style.transform = `scaleX(${settle(made).toFixed(3)})`;
        c.flags[0]?.classList.toggle("off", made >= 1);
        c.flags[1]?.classList.toggle("off", made < 1);
      });

    // Facts: the figures are read in and written down; the count is of the whole sheet.
    const count = one("tourFacts");
    const revenue = one("tourRevenue");
    const margin = one("tourMargin");
    const facts = (k: number) => {
      const whole = settle(part(k, 0.05, 0.66));
      count.textContent = w.facts(Math.round(V2.tourFacts * whole));
      const read = settle(part(k, 0.1, 0.5));
      revenue.textContent = w.money(Math.round((V2.revenue_minor / 100) * read) * 100); // not money: a figure counting up on its way to V2's own
      margin.textContent = w.margin(V2.marginPct * settle(part(k, 0.16, 0.56)));
      ink("tourRevenue", k, 0.14);
      ink("tourMargin", k, 0.24);
      ink("tourShipping", k, 0.34);
    };

    // Diagnosis: every priced finding that lands adds its own range to the money at risk.
    const stake = one("tourStake");
    const meter = one("tourMeter");
    const found = Array.from(scenes[2]?.querySelectorAll<HTMLElement>(".fnd") ?? []).map((n) => ({
      sev: n.querySelector<HTMLElement>(".sev"),
      from: 0.03 + Number(n.style.getPropertyValue("--i") || 0) * 0.055,
    }));
    const priced = scanLeaks().filter((l) => l.high_minor !== null);
    const diagnosis = (k: number) => {
      let low = 0;
      let high = 0;
      found.forEach((f, i) => {
        const in_ = settle(part(k, f.from, f.from + 0.2));
        low += (priced[i]?.low_minor ?? 0) * in_; // not money: the total rolling to the next sum
        high += (priced[i]?.high_minor ?? 0) * in_; // not money: as above
        if (f.sev) f.sev.style.transform = `scaleY(${in_.toFixed(3)})`;
      });
      const euros = (n: number) => Math.round(n / 100) * 100; // not money: whole euros while it rolls
      stake.textContent = w.range(euros(low), euros(high));
      meter.style.width = `${(part(k, 0.05, 0.62) * 100).toFixed(1)}%`;
    };

    // Plan: the sales that pay for the ads land one by one: the losing ad's item first, then the few gift sets.
    const covers = all(".cover").map((row, i) => ({
      figure: row.querySelector<HTMLElement>(".ink"),
      marks: Array.from(row.querySelectorAll<HTMLElement>(".marks i")),
      from: i === 0 ? 0.14 : 0.42,
      to: i === 0 ? 0.38 : 0.5,
    }));
    const plan = (k: number) => {
      for (const c of covers) {
        const q = part(k, c.from, c.to);
        c.marks.forEach((m, i) => {
          m.style.opacity = leakShown(q, i, c.marks.length).toFixed(3);
        });
        const n = Math.floor(q * c.marks.length);
        if (!c.figure) continue;
        c.figure.textContent = w.sales(n);
        c.figure.style.opacity = n > 0 ? "1" : "0";
      }
      ink("tourCover", k, 0.5);
    };

    // Your yes: the pointer reaches Approve and presses, unless the reader does first; the yes is
    // recorded on the button itself, and the set's price is inked.
    const btn = one("tourBtn");
    const yesScene = scenes[4];
    const yes = (k: number) => {
      const way = part(k, 0.3, 0.54);
      const e = way * way * (3 - 2 * way);
      const x = btn.offsetLeft + btn.offsetWidth * 0.6;
      const y = (yesScene?.offsetTop ?? 0) + btn.offsetTop + btn.offsetHeight * 0.55;
      const x0 = btn.offsetLeft + btn.offsetWidth * 0.92;
      cur.style.transform = `translate(${(x0 + (x - x0) * e).toFixed(1)}px,${(40 + (y - 40) * e).toFixed(1)}px)`;
      cur.classList.toggle("show", k > 0.28 && k < 0.8);
      btn.classList.toggle("press", k > 0.55 && k < 0.61);
      const done = k >= YES_AT;
      yesScene?.classList.toggle("is-done", done);
      btn.setAttribute("aria-disabled", done ? "true" : "false");
      show("tourIf", !done);
      show("tourAsks", !done);
      show("tourDone", done);
      show("tourWaits", !done);
      show("tourSaved", done);
      ink("tourSet", k, 0.62);
    };

    const acts = [connect, facts, diagnosis, plan, yes];
    const draw = (i: number, k: number) => {
      landed[i]?.forEach(({ node, from }) => {
        const r = settle(part(k, from, from + 0.14));
        node.style.opacity = r.toFixed(3);
        node.style.transform = r < 1 ? `translateY(${((1 - r) * 10).toFixed(1)}px)` : "";
      });
      acts[i]?.(k);
      const line = lines[i];
      if (line) line.style.transform = `scaleX(${k.toFixed(4)})`;
    };

    let step = TOUR_START;
    let played = 0;
    let lasts = stepMs(0);
    let pressed = -1;
    let presses = 0;
    const open = (i: number, ms: number) => {
      step = i;
      played = 0;
      lasts = ms;
      scr.textContent = w.screens[i] ?? "";
      scenes.forEach((s, j) => s.classList.toggle("on", j === i));
      cur.classList.remove("show");
      tabs.forEach((t, j) => {
        t.classList.toggle("on", j === i);
        t.setAttribute("aria-selected", j === i ? "true" : "false");
        t.tabIndex = j === i ? 0 : -1;
        const line = lines[j];
        if (line) line.style.transform = "scaleX(0)";
      });
      draw(i, reduced ? 1 : 0);
    };
    const press = (i: number) => {
      presses = i === pressed ? presses + 1 : 1;
      pressed = i;
      open(i, stepMs(presses));
    };
    tabs.forEach((t, j) => {
      on(t, "click", () => press(j));
      on(t, "keydown", (e) => {
        const to = {
          ArrowRight: (j + 1) % tabs.length,
          ArrowLeft: (j + tabs.length - 1) % tabs.length,
          Home: 0,
          End: tabs.length - 1,
        }[(e as KeyboardEvent).key];
        if (to === undefined) return;
        e.preventDefault();
        press(to);
        tabs[to]?.focus();
      });
    });
    on(btn, "click", () => {
      if (yesScene?.classList.contains("is-done")) return;
      played = yesBy(played, lasts);
      draw(step, played / lasts);
    });
    open(was?.step ?? TOUR_START, was?.lasts ?? FIRST_MS);
    if (!reduced) {
      played = was?.played ?? FIRST_AT * FIRST_MS;
      draw(step, Math.min(1, played / lasts));
    }
    state.tour = () => ({ step, played, lasts });

    if (!reduced) {
      // It plays only while someone can see it, and goes on from where it stopped.
      let seen = false;
      let frame = 0;
      let last = 0;
      const tick = (now: number) => {
        played += Math.min(1000, now - last); // real time, even on a machine that draws slowly
        last = now;
        // The next screen would take the button from under a keyboard's focus: it waits.
        if (played >= lasts && !btn.matches(":focus-visible"))
          open((step + 1) % scenes.length, stepMs(0));
        else draw(step, Math.min(1, played / lasts));
        frame = requestAnimationFrame(tick);
      };
      const run = () => {
        cancelAnimationFrame(frame);
        if (!seen || document.hidden) return;
        last = performance.now();
        frame = requestAnimationFrame(tick);
      };
      const watch = new IntersectionObserver(
        (entries) => {
          seen = entries[entries.length - 1]?.isIntersecting ?? false;
          run();
        },
        { threshold: 0.25 },
      );
      watch.observe(tour);
      on(document, "visibilitychange", run);
      offs.push(() => {
        watch.disconnect();
        cancelAnimationFrame(frame);
      });
    }
  }

  // ── 1 · interview: the pointer picks an answer, the fact lands on the sheet with fresh ink ──
  {
    const qText = one("qText");
    const qOpts = one("qOpts");
    const facts = one("facts");
    const counter = one("factCount");
    const cur = one("qCur");
    let i = 0;
    let n: number = V2.facts;
    const options = (q: MotionQuestion, picked: boolean) =>
      qOpts.replaceChildren(
        ...q.options.map((o, k) =>
          el("span", picked && k === q.pick ? "lx-opt pick" : "lx-opt", o),
        ),
      );
    /** The answer is written on the sheet, newest first. */
    const write = (q: MotionQuestion, cls: string): HTMLElement => {
      // A newer answer supersedes the older row for the same fact; it is not stacked beside it.
      Array.from(facts.children).forEach((r) => {
        if (r instanceof HTMLElement && r.dataset.k === q.label) r.remove();
      });
      const row = el("div", cls);
      row.dataset.k = q.label;
      const left = el("span", "", q.label);
      left.append(el("small", "", q.source));
      const right = el("span", "v");
      const ink = el("span", "mk", q.value);
      right.append(ink);
      row.append(left, right);
      facts.prepend(row);
      while (facts.children.length > 4) facts.lastElementChild?.remove();
      if (i < w.questions.length) n += 1;
      counter.textContent = w.facts(n);
      i += 1;
      return ink;
    };
    const show = () => {
      const q = w.questions[i % w.questions.length];
      if (!q) return;
      qText.textContent = q.question;
      options(q, false);
      later(1300, () => {
        const target = qOpts.children[q.pick];
        if (!target) return;
        pointTo(cur, target, () => {
          target.classList.add("pick");
          later(600, () => {
            const ink = write(q, "rw fact new");
            requestAnimationFrame(() => ink.classList.add("dry"));
            later(2400, show);
          });
        });
      });
    };
    for (let answered = was?.asked ?? 0; answered > 0; answered -= 1) {
      const q = w.questions[i % w.questions.length];
      if (q) write(q, "rw fact").classList.add("dry");
    }
    state.asked = () => i;
    const first = w.questions[i % w.questions.length];
    if (first) {
      qText.textContent = first.question;
      options(first, reduced);
    }
    if (!reduced) whenShown(one("w1"), () => later(1500, show));
  }

  // ── 2 · the box stops on the screen, then the scan follows the scroll: five leaks, an equal
  //        share of it each. The total only counts what has been found so far ──
  const leakRows = all(".leak");
  const scanBar = one("scanBar");
  const scanPct = one("scanPct");
  const scanFound = one("scanFound");
  const scanSum = one("scanSum");
  const scanHud = (q: number) => {
    scanBar.style.width = `${(q * 100).toFixed(2)}%`;
    scanPct.textContent = w.scanned(Math.round(q * 100));
    leakRows.forEach((row, i) =>
      row.style.setProperty("--r", leakShown(q, i, leakRows.length).toFixed(3)),
    );
    const total = scanTotal(q);
    scanFound.textContent = w.found(total.found, total.unpriced);
    scanSum.textContent = total.high_minor > 0 ? w.aMonth(total.low_minor, total.high_minor) : "—";
  };

  // ── 3 · seal the leak: "Leaking" fades to "Paused" while the loss runs down to nothing ──
  {
    const btn = one("sealBtn");
    const amount = one("leakNum");
    const lost = one("splitLost");
    const back = one("splitBack");
    const open = {
      lost: lost.style.getPropertyValue("--w"),
      back: back.style.getPropertyValue("--w"),
    };
    let sealed = false;
    let left = 1; // the share of the loss still shown
    let frame = 0;
    const write = (share: number) => {
      left = share;
      amount.textContent = w.money(Math.round((w.leak_minor / 100) * share) * 100); // not money: the figure running down to V2's own
    };
    const set = (to: boolean, still: boolean) => {
      sealed = to;
      amount.classList.toggle("sealed", to);
      turn("leakOn", "leakOff", to);
      turn("sealAsks", "sealUndo", to);
      lost.style.setProperty("--w", to ? "0%" : open.lost);
      back.style.setProperty("--w", to ? "100%" : open.back);
      cancelAnimationFrame(frame);
      const from = left;
      const start = performance.now();
      const run = () => {
        const k = still ? 1 : part(performance.now() - start, 0, 600);
        write(from + ((to ? 0 : 1) - from) * settle(k));
        if (k < 1) frame = requestAnimationFrame(run);
      };
      run();
    };
    on(btn, "click", () => {
      lost.parentElement?.classList.add("now"); // its first drawing waits a moment; an answer to a press does not
      set(!sealed, reduced);
    });
    if (was?.sealed) set(true, true);
    state.sealed = () => sealed;
    offs.push(() => cancelAnimationFrame(frame));
  }

  // ── 4 · approval: the stamp lands and the record's next line is written. Both texts of that
  //        line are always there (LandingV2), so nothing on the page changes its place ──
  {
    const sheet = one("dsheet");
    const btn = one("approveBtn");
    const record = one("ledgerCount");
    const waits = one("ledgerWaits");
    const row = one("ledgerRow");
    const clock = one("ledgerClock");
    const inked = row.querySelector(".mk");
    clock.textContent = w.clock();
    const press = () => {
      const yes = !sheet.classList.contains("is-done");
      sheet.classList.toggle("is-done", yes);
      turn("approveAsks", "approveUndo", yes);
      record.textContent = w.onRecord(V2.ledger.onRecord + (yes ? 1 : 0));
      waits.classList.toggle("off", yes);
      row.classList.toggle("off", !yes);
      inked?.classList.remove("dry");
      if (!yes) return;
      clock.textContent = w.clock();
      requestAnimationFrame(() => inked?.classList.add("dry"));
    };
    on(btn, "click", press);
    if (was?.approved) press();
    state.approved = () => sheet.classList.contains("is-done");
  }

  // ── 5 · market view: a reading line follows the scroll across sixty daily candles ──
  const series = chartSeries();
  const geo = chartGeo(series);
  const seen = one<SVGRectElement>("chartSeen");
  const hair = one<SVGLineElement>("chartHair");
  const dot = one<SVGCircleElement>("chartDot");
  const dayLabel = one("dayLabel");
  const ohlc = (["open", "high", "low", "close"] as const).map((k) => one(`ohlc-${k}`));
  let lastDay = -1;
  const chartHud = (p: number) => {
    const i = Math.min(series.length - 1, Math.max(0, Math.round(p * (series.length - 1))));
    if (i === lastDay) return;
    lastDay = i;
    const c = series[i];
    if (!c) return;
    const x = geo.x(i);
    seen.setAttribute("width", String(x + geo.bw));
    hair.setAttribute("x1", String(x));
    hair.setAttribute("x2", String(x));
    dot.setAttribute("cx", String(x));
    dot.setAttribute("cy", String(geo.y(c.close_minor)));
    dayLabel.textContent = w.dayOf(i + 1);
    [c.open_minor, c.high_minor, c.low_minor, c.close_minor].forEach((v, k) => {
      const cell = ohlc[k];
      if (cell) cell.textContent = w.money(v);
    });
  };

  // ── 6 · choosing a plan lights the ladder up to that step ──
  {
    const steps = Array.from(one("ladder").children);
    const plans = all(".plan");
    let at = was?.plan || 3;
    const set = (n: number) => {
      at = n;
      steps.forEach((d, i) => {
        d.classList.toggle("lit", i < n - 1);
        d.classList.toggle("at", i === n - 1);
      });
      plans.forEach((p) => p.classList.toggle("on", Number(p.dataset.step) === n));
    };
    plans.forEach((p) => {
      const pick = () => set(Number(p.dataset.step));
      on(p, "mouseenter", pick);
      on(p, "click", pick);
    });
    set(at);
    state.plan = () => at;
  }

  // ── 7 · the client book arrives A–Z, then sorts itself by money leaking ──
  {
    const book = one("book");
    const head = one("bookSort");
    const byLeak = () =>
      Array.from(book.children).sort(
        (a, b) => Number((b as HTMLElement).dataset.v) - Number((a as HTMLElement).dataset.v),
      );
    let sorted = false;
    const sort = (still = reduced) => {
      sorted = true;
      const rows = Array.from(book.children) as HTMLElement[];
      const before = rows.map((r) => r.getBoundingClientRect().top);
      byLeak().forEach((r) => book.appendChild(r));
      head.textContent = w.sorted;
      if (still) return;
      rows.forEach((r, i) => {
        const dy = (before[i] ?? 0) - r.getBoundingClientRect().top;
        r.style.transition = "none";
        r.style.transform = `translateY(${dy}px)`;
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            r.style.transition = "transform .9s cubic-bezier(.16,1,.3,1)";
            r.style.transform = "";
          }),
        );
      });
    };
    if (reduced || was?.sorted) sort(true);
    else whenShown(one("w7"), () => later(1900, () => sort()));
    state.sorted = () => sorted;
  }

  // ── 8 · free check ──
  const kind = one<HTMLSelectElement>("ckType");
  const sales = one<HTMLInputElement>("ckRev");
  {
    if (was) {
      kind.value = was.kind;
      sales.value = was.sales;
    }
    const salesOut = one("ckRevOut");
    const out = one("ckOut");
    const average = one("ckAvg");
    const update = () => {
      const minor = Number(sales.value);
      salesOut.textContent = w.checkSales(minor);
      const beside = w.checkBeside(kind.value as CheckKind, minor);
      out.textContent = beside.own;
      average.textContent = beside.average;
    };
    on(kind, "change", update);
    on(sales, "input", update);
    update();
  }

  // ── 9 · the questions stay open that were ──
  const questions = all<HTMLDetailsElement>("details");
  questions.forEach((d, i) => {
    if (was?.open[i]) d.open = true;
  });

  // ══ the filmed world: one scene per section, mixed by scroll ══
  {
    const sections = all(".s");
    const layers = all(".bg");
    const shade = one("shade");
    const prog = one("prog");
    const rail = all(".rail a");
    const fx = all(".fx");
    const lean = fx.map(() => 0);
    const shadeOf = layers.map((l) => Number(l.dataset.shade));
    const N = layers.length;

    /** The still frame, before the reader gets to it. */
    const loadStill = (layer: HTMLElement | undefined) => {
      const im = layer?.querySelector("img");
      if (!im?.dataset.src) return;
      if (im.dataset.srcset) im.srcset = im.dataset.srcset;
      im.src = im.dataset.src;
      delete im.dataset.src;
    };
    const load = (layer: HTMLElement) => {
      const v = layer.querySelector("video");
      if (!v || v.dataset.on || reduced) return;
      v.dataset.on = "1";
      v.querySelectorAll("source").forEach((s) => {
        if (s.dataset.src) s.src = s.dataset.src;
      });
      v.load();
      v.addEventListener("playing", () => v.classList.add("playing"), { once: true });
    };

    // The other scenes' stills come once the page is drawn and the browser is idle, so
    // nobody who scrolls fast or takes a link meets a scene still dark. Not where the
    // reader has asked for less data: there each comes as its scene draws near.
    const quiet = navigator as Navigator & { connection?: { saveData?: boolean } };
    const loadRest = () => {
      if (quiet.connection?.saveData) return;
      later(1200, () => layers.forEach(loadStill));
    };
    if (document.readyState === "complete") loadRest();
    else on(window, "load", loadRest);

    // The two pinned sections: what is held (both columns, or the screen alone in one column),
    // and how far through its hold it is, smoothed a little so a wheel's steps do not show.
    const pins = all(".s.tall").map((section, i) => ({
      section,
      inner: section.querySelector<HTMLElement>(".stickyin"),
      demo: section.querySelector<HTMLElement>(".demo"),
      win: section.querySelector<HTMLElement>(".win"),
      hud: i === 0 ? scanHud : chartHud,
      q: -1,
    }));
    const held = (p: (typeof pins)[number]) => (narrow() ? p.win : p.inner);
    const header = root.querySelector<HTMLElement>(".hd");
    const measure = () =>
      pins.forEach((p) => {
        const box = held(p);
        if (!box) return;
        // Asked of the stylesheet as pinned: where would the box be held?
        p.section.classList.remove("loose");
        p.section.style.setProperty("--pin-h", `${box.offsetHeight}px`);
        const top = parseFloat(getComputedStyle(box).top);
        const under = header?.getBoundingClientRect().bottom ?? 0;
        p.section.classList.toggle("loose", !pinFits(top, under));
      });
    if (!reduced) {
      const size = new ResizeObserver(measure);
      pins.forEach((p) => {
        if (p.inner) size.observe(p.inner);
        if (p.win) size.observe(p.win);
      });
      offs.push(() => size.disconnect());
      on(window, "resize", measure);
      measure();
    }
    landed?.scrollIntoView({ behavior: "instant", block: "start" });
    const holds = (dt: number) =>
      pins.forEach((p) => {
        const box = held(p);
        const track = narrow() ? p.demo : p.section;
        let to = 1;
        if (!reduced && box && track) {
          const css = getComputedStyle(track);
          const above = parseFloat(css.paddingTop);
          const room = track.clientHeight - above - parseFloat(css.paddingBottom);
          const moved = box.getBoundingClientRect().top - track.getBoundingClientRect().top - above;
          to = heldFor(moved, room - box.offsetHeight);
        }
        if (p.q === to) return;
        const near = p.q < 0 || Math.abs(to - p.q) < 0.002;
        p.q = near ? to : p.q + (to - p.q) * (1 - Math.pow(0.00001, dt));
        p.hud(p.q);
      });

    /** Each section's pull on the scene (0–1) and how far the reader is through it (0–1). */
    const weights = () => {
      const vh = window.innerHeight;
      const mid = vh / 2;
      return sections.map((s) => {
        const r = s.getBoundingClientRect();
        const c = Math.max(r.top, Math.min(mid, r.bottom));
        const d = Math.abs(mid - c) / vh;
        const p = Math.min(1, Math.max(0, (mid - r.top) / Math.max(1, r.height)));
        if (r.top < vh * 2 && r.bottom > -vh) loadStill(layers[Number(s.dataset.g)]);
        return { w: Math.max(0, 1 - d * 2.2), p, g: Number(s.dataset.g) };
      });
    };

    let t = 0;
    let last = performance.now();
    let active = -1;
    let sh = 0.3;
    let first = true;
    let frame = 0;

    const step = (now: number) => {
      if (!alive) return;
      const since = Math.max(0, (now - last) / 1000);
      const dt = Math.min(0.05, since);
      last = now;
      if (!reduced) t += dt;
      const ws = weights();
      const gw = new Array<number>(N).fill(0);
      const gp = new Array<number>(N).fill(0);
      let best = 0;
      ws.forEach((x, i) => {
        const pull = x.w * x.w;
        if (pull > (gw[x.g] ?? 0)) {
          gw[x.g] = pull;
          gp[x.g] = x.p;
        }
        if (x.w > (ws[best]?.w ?? 0)) best = i;
      });
      if (best !== active) {
        active = best;
        rail.forEach((a, i) => a.classList.toggle("on", i === best));
      }

      // Painter's mix: each layer covers the ones under it by its share of the weight so far.
      let acc = 0;
      let sum = 0;
      let shT = 0;
      layers.forEach((l, i) => {
        const pull = gw[i] ?? 0;
        const p = gp[i] ?? 0;
        acc += pull;
        sum += pull;
        shT += pull * (shadeOf[i] ?? 0.3);
        const a = pull > 0 ? pull / acc : 0;
        if (a > 0.004) {
          load(l);
          l.style.visibility = "visible";
          l.style.opacity = a.toFixed(3);
          const drift =
            l.classList.contains("still") && !reduced ? 0.025 * (1 + Math.sin(t * 0.22 + i)) : 0;
          l.style.transform = `translate3d(0,${((p - 0.5) * -34).toFixed(1)}px,0) scale(${(1 + drift).toFixed(4)})`;
          if (l.classList.contains("pan")) {
            const im = l.firstElementChild as HTMLElement | null;
            if (im) {
              const over = Math.max(0, im.offsetWidth - l.offsetWidth);
              im.style.transform = `translate3d(${(-p * over).toFixed(1)}px,0,0)`;
            }
          }
        } else {
          l.style.visibility = "hidden";
          l.style.opacity = "0";
        }
        const v = l.querySelector("video");
        if (v?.dataset.on) {
          if (a > 0.02) {
            if (v.paused) v.play().catch(() => {});
          } else if (!v.paused) v.pause();
        }
      });
      header?.classList.toggle("past", window.scrollY > 24);
      if (sum > 0) {
        sh += (shT / sum - sh) * (reduced || first ? 1 : 1 - Math.pow(0.01, dt));
        shade.style.setProperty("--sh", sh.toFixed(3));
      }

      // Each screen leans in from below as it arrives and tips away as it leaves.
      const vh = window.innerHeight;
      const flat = narrow() || reduced;
      fx.forEach((node, i) => {
        if (flat) {
          node.style.transform = "";
          node.style.opacity = "";
          return;
        }
        const r = (node.parentElement ?? node).getBoundingClientRect();
        const target = Math.max(-1, Math.min(1, (r.top + r.height / 2 - vh / 2) / vh));
        const k = first
          ? target
          : (lean[i] ?? 0) + (target - (lean[i] ?? 0)) * (1 - Math.pow(0.0008, dt));
        lean[i] = k;
        const e = Math.max(0, Math.abs(k) - 0.12);
        const o = 1 - Math.max(0, (Math.abs(k) - 0.42) / 0.34);
        node.style.transform =
          `translate3d(0,${(k > 0 ? e * 110 : -e * 70).toFixed(1)}px,0) ` +
          `rotateX(${(k > 0 ? e * 26 : -e * 16).toFixed(2)}deg) ` +
          `rotateY(${(e * (i % 2 ? 7 : -7)).toFixed(2)}deg) scale(${(1 - e * 0.1).toFixed(4)})`;
        node.style.opacity = Math.max(0, Math.min(1, o)).toFixed(3);
      });

      const doc = document.documentElement;
      prog.style.width = `${(window.scrollY / Math.max(1, doc.scrollHeight - vh)) * 100}%`;
      holds(since);
      first = false;
      if (!reduced) frame = requestAnimationFrame(step);
    };

    if (reduced) {
      const again = () => requestAnimationFrame(step);
      on(window, "scroll", again, { passive: true });
      on(window, "resize", again);
    }
    // In another language the page is drawn whole before anyone sees it.
    if (was) step(performance.now());
    else frame = requestAnimationFrame(step);
    offs.push(() => cancelAnimationFrame(frame));
    on(document, "visibilitychange", () => {
      last = performance.now();
    });
  }

  return () => {
    alive = false;
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
    offs.forEach((off) => off());
    return {
      ...state.tour(),
      asked: state.asked(),
      sealed: state.sealed(),
      approved: state.approved(),
      plan: state.plan(),
      sorted: state.sorted(),
      kind: kind.value,
      sales: sales.value,
      open: questions.map((d) => d.open),
    };
  };
}
