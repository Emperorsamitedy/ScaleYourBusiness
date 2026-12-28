"use client";

// The plan as a funnel (TASKS-MARKETING M-8), in the look of the approved
// figures: three stages from left to right, a band as wide as the people who
// go on, and under each stage its posts as dots, filled once they are out.
// What each stage still needs stands under it, one short line each. A stage
// nobody counts has no band and says what would count it.

import { useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import type { FunnelMean, FunnelStage, FunnelStep, FunnelView } from "../../lib/marketing/funnel";
import { inHow } from "../../lib/marketing/funnel";
import { dayMonth } from "../../lib/i18n/format";
import { textWidth } from "../charts/useChartWidth";
import { FigureCard, type Drawn } from "../graphs/FigureCard";
import { C, P, R, T, ribbon, useHatch, type Pt } from "../graphs/draw";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";

/** A band from one height to another round one middle line, eased so it narrows like a funnel. */
function band(x0: number, x1: number, mid: number, from: number, to: number): string {
  const top: Pt[] = [];
  const foot: Pt[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const half = (from + (to - from) * (t * t * (3 - 2 * t))) / 2;
    top.push([x0 + (x1 - x0) * t, mid - half]);
    foot.push([x0 + (x1 - x0) * t, mid + half]);
  }
  return ribbon(top, foot);
}

/** Words on as many lines as the room asks for; a word too long for a line keeps its own. */
export function wrapped(text: string, room: number, px: number): string[] {
  // Chinese is written without spaces: it may break after any character.
  const parts =
    /\s/.test(text) || !/[\u2e80-\uffff]/.test(text) ? text.split(/(?<=\s)/) : [...text];
  const out: string[] = [];
  for (const part of parts) {
    const last = out.at(-1);
    if (last !== undefined && textWidth([(last + part).trimEnd()], px) <= room) {
      out[out.length - 1] = last + part;
    } else out.push(part);
  }
  return out.map((l) => l.trim());
}

function Left({ d, most }: { d: string; most: boolean }) {
  const hatch = useHatch();
  return (
    <>
      <P d={d} f={most ? C.r[0] : C.inset} />
      {most && (
        <g opacity={0.45}>
          <P d={d} f={hatch} />
        </g>
      )}
    </>
  );
}

/** A tick once it is there, a ring while it is to do, a dash while it waits, a dot for a habit. */
function Mark({ of }: { of: FunnelMean["state"] }) {
  return (
    <svg className={`mp-mean-mark ${of}`} viewBox="0 0 16 16" aria-hidden="true">
      {of === "done" ? (
        <path d="M3 8.5l3.2 3.2L13 4.8" />
      ) : of === "todo" ? (
        <circle cx="8" cy="8" r="4.6" />
      ) : of === "held" ? (
        <path d="M4 8h8" />
      ) : (
        <circle className="full" cx="8" cy="8" r="2" />
      )}
    </svg>
  );
}

export function FunnelFigure({ of: f }: { of: FunnelView }) {
  const { tr, locale } = useTr("marketingPlan.funnel");
  const raw = useTranslations("marketingPlan.funnel" as "common") as unknown as {
    rich: (k: string, v: Record<string, unknown>) => ReactNode;
  };
  const n = (v: number) => num(v, 0, locale);
  const name = (s: FunnelStage) => tr(`stage.${s.key}`);
  const unit = (s: FunnelStage): string =>
    s.count === null
      ? // A missing connection is named by what it would count: posts, visits or sales.
        tr(`why.${s.why === null || s.why === "connect" ? s.key : s.why}`)
      : s.seen !== null
        ? tr("unit.viewsSome", { count: s.count, read: n(s.seen.read), posts: s.seen.posts })
        : tr(
            s.key === "get_noticed"
              ? "unit.views"
              : s.key === "build_trust"
                ? "unit.visits"
                : `unit.${f.sales_kind}`,
            { count: s.count },
          );
  const social =
    f.from_posts !== null && f.look !== null
      ? tr("unit.social", { count: f.from_posts, n: n(f.from_posts) })
      : null;
  /** A step's share in words; `short` on a phone, where the band says the rest. */
  const share = (s: FunnelStep, short = false): string => {
    const { n: some, per } = inHow(s, s === f.look ? f.buy : f.look);
    if (some > 0) return tr(short ? "share.short" : "share.some", { n: n(some), per: n(per) });
    if (s.through > 0)
      return tr(short ? "share.shortUnder" : "share.under", { one: n(1), per: n(per) });
    return short ? n(0) : tr("share.none");
  };
  const most = Math.max(0, ...f.stages.map((s) => s.count ?? 0));
  const steps = [f.look, f.buy] as const;
  const stopAt = f.stop === "look" ? 0 : f.stop === "buy" ? 1 : null;

  const draw = (w: number, m: boolean): Drawn => {
    const gap = m ? 10 : 28;
    const col = (w - gap * 2) / 3;
    const x = (i: number) => i * (col + gap);
    const s = m ? 12 : 15;
    const names = f.stages.map((g) => wrapped(name(g), col, m ? 6.6 : 8.2));
    const units = f.stages.map((g, i) => [
      ...wrapped(unit(g), col, 6.2),
      ...(i === 1 && social ? wrapped(social, col, 6.2) : []),
    ]);
    const nameH = Math.max(...names.map((l) => l.length)) * (m ? 15 : 19);
    const big = m ? 20 : 28;
    const numberY = nameH + (most > 0 ? big + 2 : 0);
    const unitH = Math.max(...units.map((l) => l.length)) * 15;
    const top = numberY + unitH + (m ? 14 : 18);
    // The bands compare one stage with the next; with nothing to compare, the counts stand alone.
    const H = most > 0 && (f.look || f.buy) ? (m ? 110 : 150) : 0;
    const mid = top + H / 2;
    const tall = (v: number) => (v <= 0 || H === 0 ? 0 : Math.max(3, (v / most) * H));
    const bar = m ? 6 : 10;
    const dotsY = top + H + (H > 0 ? 22 : 4);
    const r = m ? 4 : 5;
    const pitch = r * 2 + (m ? 4 : 6);
    const inRow = Math.max(1, Math.floor((col + pitch - r * 2) / pitch));
    const rows = Math.max(1, ...f.stages.map((g) => Math.ceil(g.planned / inRow)));
    const h = dotsY + rows * pitch + 20;
    return {
      h,
      marks: [
        [Math.min(col - 12, Math.min(inRow, f.stages[0]!.planned) * pitch + 10), dotsY],
        ...(f.look || f.buy ? [[x(f.look ? 0 : 1) + bar + 22, top + 14] as Pt] : []),
        ...(stopAt !== null ? [[x(stopAt + 1) - 24, top + 14] as Pt] : []),
      ],
      read: {
        by: "xy",
        y0: top + H,
        y1: top,
        stops: f.stages.flatMap((g, i) => [
          {
            x: x(i) + bar / 2,
            y: H > 0 ? mid : dotsY,
            text: `${name(g)}: ${g.count === null ? unit(g) : `${n(g.count)} ${unit(g)}`}`,
          },
          ...(steps[i as 0 | 1]
            ? [{ x: x(i) + (col + gap) / 2, y: mid, text: share(steps[i as 0 | 1]!) }]
            : []),
        ]),
      },
      body: (
        <>
          {f.stages.map((g, i) => {
            const step = i < 2 ? steps[i as 0 | 1] : null;
            const here = tall(g.count ?? 0);
            return (
              <g key={g.key}>
                {H > 0 && step && (
                  <>
                    <Left d={band(x(i) + bar, x(i + 1), mid, here, here)} most={stopAt === i} />
                    <P d={band(x(i) + bar, x(i + 1), mid, here, tall(step.through))} f={C.g[3]} />
                  </>
                )}
              </g>
            );
          })}
          {f.stages.map((g, i) => {
            const step = i < 2 ? steps[i as 0 | 1] : null;
            const lines = step ? wrapped(share(step, m), col - bar - 6, 6.6) : [];
            return (
              <g key={g.key}>
                {names[i]!.map((l, k) => (
                  <T key={k} x={x(i)} y={(m ? 12 : 15) + k * (m ? 15 : 19)} b c={C.ink} s={s}>
                    {l}
                  </T>
                ))}
                {g.count !== null && (
                  <>
                    <T
                      x={x(i)}
                      y={numberY}
                      b
                      c={C.ink}
                      s={Math.min(big, (big * (col - 8)) / textWidth([n(g.count)], big * 0.58))}
                    >
                      {n(g.count)}
                    </T>
                    <R x={x(i)} y={mid - tall(g.count) / 2} w={bar} h={tall(g.count)} f={C.ink} />
                    {i === 1 && f.look && f.from_posts !== null && (
                      <R
                        x={x(i)}
                        y={mid - tall(f.from_posts) / 2}
                        w={bar}
                        h={tall(f.from_posts)}
                        f={C.ok}
                      />
                    )}
                  </>
                )}
                {units[i]!.map((l, k) => (
                  <T key={k} x={x(i)} y={(g.count === null ? nameH + 2 : numberY) + 16 + k * 15}>
                    {l}
                  </T>
                ))}
                {lines.map((l, k) => (
                  <T
                    key={k}
                    x={x(i) + bar + (col + gap - bar) / 2}
                    y={mid + 4 + (k - (lines.length - 1) / 2) * 16}
                    a="middle"
                    b
                    c={C.ink}
                    s={m ? 12 : 13}
                    halo
                  >
                    {l}
                  </T>
                ))}
                {Array.from({ length: g.planned }, (_, k) => (
                  <circle
                    key={k}
                    cx={x(i) + r + (k % inRow) * pitch}
                    cy={dotsY + Math.floor(k / inRow) * pitch}
                    r={k < g.out ? r : r - 0.75}
                    fill={k < g.out ? C.ok : C.paper}
                    stroke={k < g.out ? "none" : C.ink2}
                    strokeWidth={1.5}
                  />
                ))}
                <T
                  x={x(i)}
                  y={dotsY + Math.max(1, Math.ceil(g.planned / inRow)) * pitch + 8}
                  s={m ? 12 : 13}
                >
                  {m
                    ? `${n(g.out)} / ${n(g.planned)}`
                    : tr("out", { out: n(g.out), planned: n(g.planned) })}
                </T>
              </g>
            );
          })}
        </>
      ),
    };
  };

  const mean = (one: FunnelMean) => {
    const words = tr(`mean.${one.say}`, one.values);
    return (
      <li key={one.say} className={one.state}>
        <Mark of={one.state} />
        <span>{one.href ? <Link href={one.href}>{words}</Link> : words}</span>
      </li>
    );
  };

  return (
    <div className="mp-funnel-card">
      <FigureCard
        id="funnel"
        name={tr("name")}
        title={raw.rich(`title.${f.title}`, {
          g: (c: ReactNode) => <span className="is-kept">{c}</span>,
          b: (c: ReactNode) => <span className="is-lost">{c}</span>,
        })}
        label={tr("label")}
        draw={draw}
        how={[
          tr("how.dots"),
          ...(f.look || f.buy ? [tr(f.look ? "how.band" : "how.bandBuy")] : []),
          ...(stopAt !== null ? [tr("how.stop")] : []),
        ]}
        source={
          f.sources.length > 0
            ? tr("src", {
                from: dayMonth(f.window.from, locale),
                to: dayMonth(f.window.to, locale),
                sources: f.sources.join(", "),
              })
            : tr("srcNone")
        }
        next={f.next && { href: f.next.href, label: tr(`next.${f.next.say}`) }}
        table={{
          head: ["stage", "people", "out", "planned"].map((k) => tr(`table.${k}`)),
          rows: f.stages.map((g) => [
            name(g),
            g.count === null ? unit(g) : `${n(g.count)} ${unit(g)}`,
            n(g.out),
            n(g.planned),
          ]),
        }}
      >
        <div className="mp-means">
          {f.stages.map((g) => (
            <div key={g.key}>
              <h3>{name(g)}</h3>
              <ul>
                {g.next !== null &&
                  mean({ say: "next", state: "todo", values: { day: dayMonth(g.next, locale) } })}
                {g.means.map(mean)}
              </ul>
            </div>
          ))}
        </div>
      </FigureCard>
    </div>
  );
}
