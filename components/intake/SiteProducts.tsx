"use client";

// "Check on my website" on the product list (TASKS-TEDI 50), the same on the
// form and with Lex: ScaleX reads the products off the person's own site (or
// their connected shop) and lists them here, each ticked, its name and price
// open to change, with the page it came from. Nothing is saved until "Add
// these": what is sent then is which ones were ticked and what was changed;
// the rest the server has from its own reading.
//
// The list keeps every product in the page but scrolls inside itself, so six
// and five hundred take the same place on the screen.

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toDecimalString } from "@/lib/core/money";
import type { Money } from "@/lib/core/money";
import { readFormFigure, typedDecimal } from "@/lib/intake/amount-input";
import type { ProductPick, ProductSources, ProductsView, ReadWhy } from "@/lib/site-products/types";
import { SITE_PRODUCT_LIMITS, nameKey, usualCurrency } from "@/lib/site-products/types";
import type { AppLocale } from "@/lib/i18n/locales";
import { AmountChoice, settledDecimal } from "./controls/AmountChoice";
import { useIntakeWords } from "./words";
import "@/app/site-products.css";

const API = "/api/intake/products";

/** What "Add these" sends beside the typed rows. */
export interface PickedProducts {
  read_id: string;
  picks: ProductPick[];
}

/** What the person changed on one line; a line they left alone has none. */
interface Edit {
  off?: boolean;
  name?: string;
  price?: string;
  /** Which reading of a price that reads two ways. */
  meant?: string | null;
}

const isWhy = (v: unknown): v is { why: ReadWhy } =>
  typeof v === "object" && v !== null && typeof (v as { why?: unknown }).why === "string";

/** A price as the person writes one: no grouping, their own decimal mark. */
const priceText = (price: { amount_minor: number; currency: string } | null, locale: AppLocale) =>
  price === null ? "" : typedDecimal(toDecimalString(price as Money).replace(/\.0+$/, ""), locale);

export function SiteProducts({
  currency,
  typed,
  busy,
  onAdd,
  onTicked,
}: {
  /** The business's own currency, for a price when the site gave none at all. */
  currency: string;
  /** Names already typed on this list: not added a second time. */
  typed: readonly string[];
  busy: boolean;
  onAdd: (picked: PickedProducts, count: number) => void;
  /** How many products are ticked and not added yet: the card's own Next would drop them. */
  onTicked: (count: number) => void;
}) {
  const { tr, locale } = useIntakeWords();
  const [sources, setSources] = useState<ProductSources | null>(null);
  const [site, setSite] = useState("");
  const [reading, setReading] = useState<"new" | "more" | null>(null);
  const [why, setWhy] = useState<ReadWhy | null>(null);
  const [read, setRead] = useState<ProductsView | null>(null);
  const [edits, setEdits] = useState<Readonly<Record<number, Edit>>>({});
  const [unread, setUnread] = useState<number | null>(null);
  const field = useId();
  const head = useRef<HTMLParagraphElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const shopButton = useRef<HTMLButtonElement>(null);
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    void (async () => {
      const res = await fetch(API).catch(() => null);
      const now = res?.ok ? ((await res.json().catch(() => null)) as ProductSources | null) : null;
      if (gone.current) return;
      setSources(now ?? { website: null, shop: null });
      setSite((s) => s || (now?.website ?? ""));
    })();
    return () => {
      gone.current = true;
    };
  }, []);

  const ask = async (body: Record<string, unknown>, what: "new" | "more") => {
    setReading(what);
    setWhy(null);
    let out: unknown = null;
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      out = await res.json();
    } catch {
      /* worded as a failure below */
    }
    if (gone.current) return;
    setReading(null);
    if (out === null || isWhy(out) || !Array.isArray((out as ProductsView).products)) {
      setWhy(isWhy(out) ? out.why : "failed");
      // Back to where it was asked from, to put it right.
      const from = body.shop === true ? shopButton : box;
      if (what === "new") requestAnimationFrame(() => from.current?.focus({ preventScroll: true }));
      return;
    }
    if (what === "new") setEdits({});
    setUnread(null);
    setRead(out as ProductsView);
    // "Read the next" can be gone with its last page, and the keyboard's place with it.
    if (what === "new" || (out as ProductsView).left === 0) {
      requestAnimationFrame(() => head.current?.focus({ preventScroll: true }));
    }
  };

  const typedKeys = useMemo(() => new Set(typed.map(nameKey)), [typed]);
  const products = read?.products ?? [];
  const priceless = usualCurrency(products, currency);
  const isListed = (i: number) =>
    products[i]!.listed || typedKeys.has(nameKey(edits[i]?.name ?? products[i]!.name));
  const isOn = (i: number) =>
    !isListed(i) && !edits[i]?.off && nameKey(edits[i]?.name ?? products[i]!.name) !== "";
  const ticked = products.flatMap((_, i) => (isOn(i) ? [i] : []));
  const free = products.flatMap((_, i) => (isListed(i) ? [] : [i]));

  const told = useRef(onTicked);
  useEffect(() => {
    told.current = onTicked;
  });
  useEffect(() => told.current(ticked.length), [ticked.length]);

  const edit = (i: number, next: Edit) => {
    setUnread(null);
    setEdits((all) => ({ ...all, [i]: { ...all[i], ...next } }));
  };
  const all = (off: boolean) =>
    setEdits((now) => {
      const next: Record<number, Edit> = { ...now };
      for (const i of free) next[i] = { ...next[i], off };
      return next;
    });

  const add = () => {
    if (!read) return;
    const picks: ProductPick[] = [];
    for (const i of ticked) {
      const p = products[i]!;
      const e = edits[i] ?? {};
      const pick: ProductPick = { i };
      if (e.name !== undefined && e.name.trim() !== p.name) pick.name = e.name.trim();
      if (e.price !== undefined && e.price !== priceText(p.price, locale)) {
        const code = p.price?.currency ?? priceless;
        if (e.price.trim() === "") pick.price = null;
        else {
          const amount = settledDecimal(readFormFigure(e.price, code, locale), e.meant ?? null);
          if (amount === null) {
            setUnread(i);
            list.current?.querySelector<HTMLInputElement>(`[data-price="${i}"]`)?.focus();
            return;
          }
          pick.price = { amount_major: amount, currency: code };
        }
      }
      picks.push(pick);
    }
    onAdd({ read_id: read.read_id, picks }, picks.length);
  };

  if (sources === null) return null;

  if (read === null) {
    return (
      <div className="sp">
        <p className="sp-line">{tr("site.offer")}</p>
        {sources.shop && (
          <p className="sp-ask">
            <button
              ref={shopButton}
              type="button"
              className="act"
              disabled={busy || reading !== null}
              onClick={() => void ask({ shop: true }, "new")}
            >
              {tr("site.fromShop", { shop: sources.shop.label })}
            </button>
          </p>
        )}
        <form
          className="sp-ask"
          onSubmit={(e) => {
            e.preventDefault();
            if (reading === null && !busy) void ask({ website: site }, "new");
          }}
        >
          <label className="sp-label" htmlFor={field}>
            {tr("site.address")}
          </label>
          <input
            id={field}
            ref={box}
            className="sp-site"
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={tr("site.example")}
            value={site}
            readOnly={reading !== null}
            onChange={(e) => {
              setWhy(null);
              setSite(e.target.value);
            }}
          />
          <button type="submit" className="act" disabled={busy || reading !== null}>
            {tr("site.check")}
          </button>
        </form>
        <p className={why === null ? "sp-line" : "sp-line bad"} role="status">
          {reading !== null ? tr("site.reading") : why !== null ? tr(`site.why.${why}`) : null}
        </p>
      </div>
    );
  }

  return (
    <div className="sp" role="group" aria-label={tr("site.list")}>
      <p className="sp-head" ref={head} tabIndex={-1}>
        {read.unsure && read.found > products.length
          ? tr("site.foundSoFar", { count: products.length, from: read.from })
          : read.found > products.length
            ? tr("site.foundMore", { found: read.found, shown: products.length, from: read.from })
            : tr("site.found", { count: products.length, from: read.from })}{" "}
        {tr("site.look")}
      </p>
      <p className="sp-tools">
        <button
          type="button"
          className="sp-link"
          disabled={busy}
          onClick={() => all(ticked.length > 0)}
        >
          {ticked.length > 0 ? tr("site.none") : tr("site.all")}
        </button>
        {read.left > 0 && products.length < SITE_PRODUCT_LIMITS.products && (
          <button
            type="button"
            className="sp-link"
            disabled={busy}
            aria-disabled={reading !== null}
            onClick={() => {
              if (reading === null) void ask({ more: read.read_id }, "more");
            }}
          >
            {reading === "more"
              ? tr("site.reading")
              : tr(read.unsure ? "site.morePages" : "site.more", {
                  count: Math.min(read.left, SITE_PRODUCT_LIMITS.pages),
                })}
          </button>
        )}
      </p>
      <ul className="sp-list" ref={list} aria-label={tr("site.list")}>
        {products.map((p, i) => {
          const listed = isListed(i);
          const e = edits[i] ?? {};
          const code = p.price?.currency ?? priceless;
          const text = e.price ?? priceText(p.price, locale);
          const figure = readFormFigure(text, code, locale);
          return (
            <li key={i} className={isOn(i) ? undefined : "off"}>
              <input
                type="checkbox"
                aria-label={tr("site.tick", { name: p.name })}
                checked={isOn(i)}
                disabled={busy || listed}
                onChange={(ev) => edit(i, { off: !ev.target.checked })}
              />
              <input
                className="sp-name"
                type="text"
                aria-label={tr("site.name", { name: p.name })}
                maxLength={SITE_PRODUCT_LIMITS.name_chars}
                value={e.name ?? p.name}
                disabled={busy || p.listed}
                onChange={(ev) => edit(i, { name: ev.target.value })}
              />
              <span className="sp-price">
                <input
                  data-price={i}
                  type="text"
                  inputMode="decimal"
                  aria-label={tr("site.price", { name: p.name, currency: code })}
                  aria-invalid={unread === i || undefined}
                  placeholder={tr("site.noPrice")}
                  value={text}
                  disabled={busy || p.listed}
                  onChange={(ev) => edit(i, { price: ev.target.value, meant: null })}
                />
                <span className="sp-code">{code}</span>
              </span>
              <span className="sp-where">
                {listed ? (
                  tr("site.listed")
                ) : p.url ? (
                  <a href={p.url} target="_blank" rel="noopener noreferrer">
                    {tr("site.page")}
                  </a>
                ) : (
                  read.from
                )}
                {p.from && e.price === undefined && !listed && <> · {tr("site.lowest")}</>}
              </span>
              {e.price !== undefined && (
                <span className="sp-meant">
                  <AmountChoice
                    reading={figure}
                    picked={e.meant ?? null}
                    onPick={(d) => edit(i, { meant: d })}
                    locale={locale}
                  />
                  {unread === i && (
                    <span className="sp-line bad" role="alert">
                      {tr("amount.unreadable")}
                    </span>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {why !== null && (
        <p className="sp-line bad" role="alert">
          {tr(`site.why.${why}`)}
        </p>
      )}
      <p className="sp-ask">
        <button
          type="button"
          className="act solid"
          disabled={busy || ticked.length === 0}
          onClick={add}
        >
          {tr("site.add", { count: ticked.length })}
        </button>
        <button
          type="button"
          className="sp-link"
          disabled={busy}
          onClick={() => {
            setRead(null);
            setWhy(null);
            requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
          }}
        >
          {tr("site.leave")}
        </button>
      </p>
    </div>
  );
}
