"use client";

// Audit 2026-12-20, S6: the details a row on the fact sheet was entered
// without, added in place. One card under "Still open": each row, the
// core and important details it is missing, and a small form for one at a
// time. The server checks the value with the intake's own coercion and
// writes a new record (POST /api/profile/row-field); the sheet reloads.

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { rowCurrencyChoices } from "../../lib/intake/row-currency";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import type { RowFieldGap } from "./model";
import { byRow, wireFor } from "./row-details-model";

const ROWS_SHOWN = 6;

function DetailForm({
  gap,
  onDone,
  onCancel,
}: {
  gap: RowFieldGap;
  onDone: () => void;
  onCancel: () => void;
}) {
  const r = useTr("factsheet.plain.rows").tr;
  const [raw, setRaw] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [currency, setCurrency] = useState(gap.currency);
  const [estimate, setEstimate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const wire = wireFor(gap, raw, picked, currency);
  const id = `rd-${gap.row}-${gap.field}`;

  const save = async (): Promise<void> => {
    if (wire === null) return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/profile/row-field", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ row: gap.row, field: gap.field, value: wire, estimate }),
      });
      if (!res.ok) throw new Error(String(res.status));
      onDone();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const input = (() => {
    switch (gap.input_type) {
      case "long_text":
        return <textarea id={id} rows={3} value={raw} onChange={(e) => setRaw(e.target.value)} />;
      case "number":
        return (
          <input
            id={id}
            type="text"
            inputMode="decimal"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
          />
        );
      case "date":
        return <input id={id} type="date" value={raw} onChange={(e) => setRaw(e.target.value)} />;
      case "money":
        return (
          <span className="rd-money">
            <input
              id={id}
              type="text"
              inputMode="decimal"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
            <select
              aria-label={gap.currency}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {rowCurrencyChoices(gap.currency).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </span>
        );
      case "boolean":
        return (
          <select id={id} value={raw} onChange={(e) => setRaw(e.target.value)}>
            <option value="">{r("choose")}</option>
            <option value="yes">{r("yes")}</option>
            <option value="no">{r("no")}</option>
          </select>
        );
      case "single_select":
        return (
          <select id={id} value={raw} onChange={(e) => setRaw(e.target.value)}>
            <option value="">{r("choose")}</option>
            {gap.options.map((o) => (
              <option key={o.code} value={o.code}>
                {o.label}
              </option>
            ))}
          </select>
        );
      case "multi_select":
        return (
          <span className="rd-picks" id={id}>
            {gap.options.map((o) => (
              <label key={o.code} className="fs-check">
                <input
                  type="checkbox"
                  checked={picked.includes(o.code)}
                  onChange={(e) =>
                    setPicked((p) =>
                      e.target.checked ? [...p, o.code] : p.filter((c) => c !== o.code),
                    )
                  }
                />
                {o.label}
              </label>
            ))}
          </span>
        );
      default:
        return <input id={id} type="text" value={raw} onChange={(e) => setRaw(e.target.value)} />;
    }
  })();

  return (
    <form
      className="rd-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor={id} className="fs-gap-q">
        {gap.label}
      </label>
      {input}
      {(gap.input_type === "money" || gap.input_type === "number") && (
        <label className="fs-check">
          <input
            type="checkbox"
            checked={estimate}
            onChange={(e) => setEstimate(e.target.checked)}
          />
          {r("estimate")}
        </label>
      )}
      <span className="rd-actions">
        <button type="submit" className="fs-btn" disabled={busy || wire === null}>
          {r("save")}
        </button>
        <button type="button" className="fs-btn" onClick={onCancel}>
          {r("cancel")}
        </button>
      </span>
      {failed && (
        <p className="fs-note" role="alert">
          {r("failed")}
        </p>
      )}
    </form>
  );
}

export function RowDetails({ gaps, onSaved }: { gaps: RowFieldGap[]; onSaved: () => void }) {
  const t = useTranslations("factsheet");
  const { tr: r, locale } = useTr("factsheet.plain.rows");
  const rows = useMemo(() => byRow(gaps), [gaps]);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, ROWS_SHOWN);

  return (
    <section className="fs-card fs-open" aria-labelledby="fs-rows-h">
      <h2 id="fs-rows-h">{r("heading")}</h2>
      <p className="fs-lead">{r("lede")}</p>
      <ul className="fs-gaps rd-rows">
        {shown.map(({ row, gaps: list }) => {
          const first = list[0];
          const name = first?.row_name ?? (first ? r(`noun.${first.schema}`) : row);
          return (
            <li key={row}>
              <div className="rd-row">
                <p className="fs-gap-q">{name}</p>
                <ul className="rd-fields">
                  {list.map((g) => {
                    const key = `${g.row}.${g.field}`;
                    return (
                      <li key={key}>
                        {open === key ? (
                          <DetailForm
                            gap={g}
                            onCancel={() => setOpen(null)}
                            onDone={() => {
                              setOpen(null);
                              onSaved();
                            }}
                          />
                        ) : (
                          <>
                            <span className="fs-sub">{g.label}</span>
                            <button type="button" className="fs-btn" onClick={() => setOpen(key)}>
                              {r("add")}
                            </button>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > ROWS_SHOWN && (
        <button className="fs-btn fs-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? t("showFewer") : t("showAll", { count: num(rows.length, 0, locale) })}
        </button>
      )}
    </section>
  );
}
