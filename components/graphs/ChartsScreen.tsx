"use client";

// Insights · Charts: every figure this business has the history for, laid out
// as the approved board (specs/chart-screens/advanced/Main.dc.html): cash
// across the whole width, then two by two. One request reads them all. Where
// the sales or the ads are too thin for their figure, the simple charts stand
// in for it. What the rest still need is one quiet list at the end; a figure
// with no meaning for this business is not mentioned.

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { ChartsBundle } from "../../lib/charts/load";
import { useFigures, readyOf, FigureHold, Waiting, type Waits } from "./Figures";
import { FigureOf } from "./FigureOf";
import { BOARD, laidOut, simpleFor } from "./board";
import { AdsChart } from "../charts/AdsChart";
import { SalesUsual } from "../charts/SalesUsual";
import { WeekChange } from "../charts/WeekChange";
import { PageHead, SheetCard } from "../sheet/PageHead";
import { Retry } from "../sheet/Retry";

/** How many days the simple sales chart draws; the days before them say what is usual. */
const SALES_DAYS = 28;
/** The room kept on a first visit, before this browser knows which figures there are. */
const FIRST = BOARD.slice(0, 3);

function Frame({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <main className="screen ch-screen">
      <PageHead title={title} />
      {children}
    </main>
  );
}

/**
 * The simple charts, read only once a figure they stand in for is known not to
 * be ready. Undefined while they are read; null when they could not be.
 */
function useSimple(wanted: boolean): ChartsBundle | null | undefined {
  const [read, setRead] = useState<ChartsBundle | null | undefined>(undefined);
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    fetch("/api/charts", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<ChartsBundle>) : null))
      .catch(() => null)
      .then((b) => {
        if (here) setRead(b);
      });
    return () => {
      here = false;
    };
  }, [wanted]);
  return wanted ? read : null;
}

export function ChartsScreen() {
  const t = useTranslations("graphs.screen");
  const none = useTranslations("benchmarks.signedOut");
  const nav = useTranslations("nav.item");
  const market = useTranslations("charts.market.price");
  const { figures, failed, expected, again } = useFigures(BOARD);
  const need = simpleFor(figures);
  const simple = useSimple(need.length > 0);
  // Drawn all at once, so no chart moves down when another one arrives.
  const drawn = figures !== null && simple !== undefined;

  // "/charts#charts-price": the button under a reply opens its own chart.
  useEffect(() => {
    if (!drawn) return;
    const at = window.location.hash.slice(1);
    if (at.startsWith("charts-")) document.getElementById(at)?.scrollIntoView({ block: "start" });
  }, [drawn]);

  if (failed === "signed_out") {
    return (
      <Frame title={none("title")}>
        <p className="ch-copy on-desk">
          {none.rich("body", { link: (c) => <Link href="/start">{c}</Link> })}
        </p>
      </Frame>
    );
  }
  if (failed) {
    return (
      <Frame title={t("failed.title")}>
        <p className="ch-copy on-desk">{t("failed.body")}</p>
        <Retry onRetry={again} />
      </Frame>
    );
  }
  if (figures === null || simple === undefined) {
    const room = expected.length > 0 ? expected : FIRST;
    return (
      <Frame title={t("title.loading")}>
        <div className="ch-grid">
          {laidOut(room.map((key) => ({ key }))).map((c) => (
            <div key={c.key} className={c.wide ? "fig-wide" : undefined}>
              <FigureHold />
            </div>
          ))}
        </div>
      </Frame>
    );
  }

  const ready = new Map(readyOf(figures).map((m) => [m.key, m]));
  const sales = simple?.market.status === "drawn" ? simple.market : null;
  const cells = BOARD.flatMap((key): { key: string; node: ReactNode }[] => {
    const m = ready.get(key);
    if (m) return [{ key, node: <FigureOf m={m} /> }];
    if (key === "parts" && sales) {
      return [
        {
          key: "sales",
          node: (
            <SalesUsual
              days={sales.days.map((d) => ({ date: d.date, value: d.value_minor }))}
              show={SALES_DAYS}
              currency={sales.currency}
              metric={market(
                sales.price.metric.startsWith("booking") ? "bookingRevenue" : "revenue",
              )}
              source={sales.price.source}
            />
          ),
        },
        ...(simple?.week
          ? [{ key: "week", node: <WeekChange model={simple.week} source={sales.price.source} /> }]
          : []),
      ];
    }
    if (key === "ads" && simple?.ads) return [{ key, node: <AdsChart model={simple.ads} /> }];
    return [];
  });
  const waits = figures.filter((f): f is Waits => f.status === "not_yet");

  return (
    <Frame title={cells.length > 0 ? t("title.ready", { count: cells.length }) : t("title.none")}>
      {cells.length > 0 ? (
        <div className="ch-grid">
          {laidOut(cells).map((c) => (
            <div
              key={c.key}
              id={(BOARD as readonly string[]).includes(c.key) ? `charts-${c.key}` : undefined}
              className={c.wide ? "fig-wide" : undefined}
            >
              {c.node}
            </div>
          ))}
        </div>
      ) : (
        <SheetCard>
          <p className="ch-copy">{t("empty")}</p>
          <Link className="act solid" href="/connections">
            {nav("connections")}
          </Link>
        </SheetCard>
      )}
      {waits.length > 0 && (
        <SheetCard className="ch-rest" title={t(cells.length > 0 ? "rest" : "need")}>
          {waits.map((f) => (
            <Waiting key={f.key} f={f} />
          ))}
        </SheetCard>
      )}
    </Frame>
  );
}
