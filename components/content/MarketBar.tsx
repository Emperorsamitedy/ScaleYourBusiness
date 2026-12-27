"use client";

// D108 (the store team's note of 2026-12-13, A1 and A2): where a business's
// buyers are, on /content. The clock posts go out on, which the owner can
// change, and the place an ad is shown in, which the owner can pick per ad.

import Link from "next/link";
import { useState } from "react";
import { useTr } from "../sheet/useTr";

export interface MarketView {
  sell_to: { codes: string[]; basis: "stated" | "operates" | "unknown"; unread: string[] };
  clock: {
    hour: number;
    zone: string | null;
    basis: "owner" | "buyers" | "business" | "none";
    how: "only" | "most_people" | null;
    country: string | null;
  };
  /** Zones worth offering: the current one, the buyers', the business's own. */
  zones: string[];
}

/** "America/New_York" → "New York". */
export function zoneCity(zone: string): string {
  return (zone.split("/").pop() ?? zone).replace(/_/g, " ");
}

function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** "Posts go out at 10:00, New York time (where most people in the United States live)". */
export function PostingClockLine({
  market,
  busy,
  onSave,
}: {
  market: MarketView;
  busy: boolean;
  onSave: (hour: number, zone: string | null) => void;
}) {
  const { tr, locale } = useTr("content.market");
  const [hour, setHour] = useState(market.clock.hour);
  const [zone, setZone] = useState(market.clock.zone ?? "");
  const c = market.clock;
  const why =
    c.basis === "owner"
      ? tr("why.owner")
      : c.basis === "buyers" && c.country
        ? tr(c.how === "most_people" ? "why.buyersMost" : "why.buyersOnly", {
            country: countryName(c.country, locale),
          })
        : c.basis === "business"
          ? tr("why.business")
          : tr("why.none");
  const changed = hour !== c.hour || (zone !== "" && zone !== c.zone);
  return (
    <form
      className="ct-clock"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(hour, zone === "" ? null : zone);
      }}
    >
      <span className="ct-clock-label">{tr("clock")}</span>
      <select
        aria-label={tr("hourLabel")}
        value={hour}
        onChange={(e) => setHour(Number(e.target.value))}
      >
        {Array.from({ length: 24 }, (_, h) => (
          <option key={h} value={h}>
            {hh(h)}
          </option>
        ))}
      </select>
      {/* One zone is nothing to choose between: it is said, not offered. */}
      {market.zones.length === 1 && zone === market.zones[0] ? (
        <span>{tr("zoneTime", { city: zoneCity(zone) })}</span>
      ) : (
        market.zones.length > 0 && (
          <select
            aria-label={tr("zoneLabel")}
            value={zone}
            onChange={(e) => setZone(e.target.value)}
          >
            {market.zones.map((z) => (
              <option key={z} value={z}>
                {tr("zoneTime", { city: zoneCity(z) })}
              </option>
            ))}
          </select>
        )
      )}
      {changed && (
        <button type="submit" className="prop-btn" disabled={busy}>
          {tr("save")}
        </button>
      )}
      <span className="ct-clock-why">{why}</span>
    </form>
  );
}

/** Where ads are shown by default, and a way to answer 1.1c when it's only a stand-in. */
export function SellToLine({ market }: { market: MarketView }) {
  const { tr, locale } = useTr("content.market");
  const names = market.sell_to.codes.map((c) => countryName(c, locale)).join(", ");
  if (market.sell_to.basis === "stated") {
    return <p className="ct-sell">{tr("sellTo", { countries: names })}</p>;
  }
  return (
    <p className="ct-sell">
      {market.sell_to.basis === "operates"
        ? tr("sellToOperates", { countries: names })
        : tr("sellToUnknown")}{" "}
      <Link href="/intake?ask=1.1c">{tr("askLink")}</Link>
    </p>
  );
}

/** The value sent as the ad's country: "" for every sell-to country, else what the owner picked or typed. */
export function AdCountryPick({
  market,
  value,
  onChange,
}: {
  market: MarketView;
  value: string;
  onChange: (country: string) => void;
}) {
  const { tr, locale } = useTr("content.market");
  const listed = market.sell_to.codes;
  const [other, setOther] = useState(value !== "" && !listed.includes(value));
  return (
    <span className="ct-clock">
      <span className="ct-clock-label">{tr("adWhere")}</span>
      <select
        aria-label={tr("adWhere")}
        value={other ? "__other" : value}
        onChange={(e) => {
          if (e.target.value === "__other") {
            setOther(true);
            onChange("");
          } else {
            setOther(false);
            onChange(e.target.value);
          }
        }}
      >
        <option value="">{tr("adAll")}</option>
        {listed.length > 1 &&
          listed.map((c) => (
            <option key={c} value={c}>
              {countryName(c, locale)}
            </option>
          ))}
        <option value="__other">{tr("adOther")}</option>
      </select>
      {other && (
        <input
          aria-label={tr("adOtherLabel")}
          placeholder={tr("adOtherLabel")}
          value={value}
          maxLength={60}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </span>
  );
}
