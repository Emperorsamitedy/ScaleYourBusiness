"use client";

// The free check (TASKS-TEDI 7; ux-spec §7.0): two short steps, then the
// result on the same page, with no account before it. The options and each
// trade's own questions arrive from the server in the reader's language.
// The website, when one is given, is read in the background from the moment
// the first step is done; the result never waits for it. Nothing is stored
// until "Start with this filled in" or "Share this result" is pressed.

import { useEffect, useId, useRef, useState } from "react";
import type { CheckResult, FieldFault } from "../../lib/entry/check";
import type { BenchWords } from "../../lib/entry/options";
import type { SiteReading } from "../../lib/entry/read-site";
import { useTakeUp } from "../forms/useTakeUp";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { CheckResultView, SiteBlock } from "./CheckResultView";

type Option = { value: string; label: string };

export interface EntryFormProps {
  sectors: Option[];
  /** Each country with the mark of the money its amounts are typed in. */
  countries: (Option & { unit: string })[];
  /** The figures each kind of business is asked for. */
  questions: Record<string, { id: string; kind: "count" | "money" }[]>;
  /** The country the form opens on; empty for none. */
  country: string;
  people: { min: number; max: number };
  /** Pages of a website that are read at most. */
  sitePages: number;
  /** The share token this visit came from (?ref=), for the referral chain. */
  referredBy: string | null;
}

/** What /api/entry sends back. */
interface Done {
  result: CheckResult;
  bench: BenchWords;
  carries_sales: boolean;
}
type Step = "business" | "figures" | "result";
type Fault = FieldFault | "site";

/** Enough to tell a web address from other words; the server reads it properly. */
const looksLikeAddress = (s: string) => /^[^\s@]+\.\p{L}{2,}(?:[:/?#]\S*)?$/u.test(s.trim());

const post = (path: string, body: unknown) =>
  fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export function EntryForm(p: EntryFormProps) {
  const { tr, locale } = useTr("entry");
  const id = useId();
  const [step, setStep] = useState<Step>("business");
  const [sector, setSector] = useState("");
  const [country, setCountry] = useState(p.country);
  const [site, setSite] = useState("");
  const [noSite, setNoSite] = useState(false);
  const [employees, setEmployees] = useState("");
  /** Last month's sales and the trade's own figures, as typed. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [unknown, setUnknown] = useState<Record<string, boolean>>({});
  const [faults, setFaults] = useState<Record<string, Fault>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [reading, setReading] = useState<{ key: string; site: SiteReading | null } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const heading = useRef<HTMLHeadingElement>(null);
  // Chosen or typed on the first step before the page worked.
  const form = useTakeUp<HTMLFormElement>((shown) => {
    if (shown.sector) setSector(shown.sector);
    if (shown.country) setCountry(shown.country);
    if (shown.site) setSite(shown.site);
    if (shown.noSite === "yes") setNoSite(true);
  });
  const siteKey = useRef("");
  const shownFaults = useRef(0);

  const address = noSite ? "" : site.trim();
  const questions = p.questions[sector] ?? [];
  const unit = p.countries.find((c) => c.value === country)?.unit ?? "";
  const figure = (k: string) => (unknown[k] ? null : (typed[k] ?? ""));
  const siteFound = reading?.site ?? null;
  // A page on a social platform, or an address nothing opens at, is not a website to carry.
  const carriesSite =
    address !== "" &&
    siteFound?.status !== "social" &&
    !(siteFound?.status === "failed" && siteFound.why === "unreachable");
  const answers = {
    sector,
    country,
    employees,
    takings: figure("takings"),
    ops: Object.fromEntries(questions.map((q) => [q.id, figure(q.id)])),
    site: carriesSite ? "given" : noSite || address !== "" ? "none" : "not_said",
  };

  function go(to: Step) {
    setStep(to);
    setError(null);
    setFaults({});
  }
  // A new step's heading takes the focus, so a keyboard and a screen reader are where the eye is.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [step]);
  useEffect(() => {
    // Only when they are first shown: one being put right leaves the focus where it is.
    if (Object.keys(faults).length > shownFaults.current) {
      form.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
    }
    shownFaults.current = Object.keys(faults).length;
  }, [faults]);

  /** A field that is being put right stops saying it is wrong. */
  const clear = (k: string) =>
    setFaults((all) =>
      k in all ? Object.fromEntries(Object.entries(all).filter(([at]) => at !== k)) : all,
    );

  /** Read the website once for this address and kind of business; the result shows without it. */
  async function readSite() {
    const key = address === "" ? "" : `${address}|${sector}`;
    if (key === siteKey.current) return;
    siteKey.current = key;
    setReading(key === "" ? null : { key, site: null });
    if (key === "") return;
    let found: SiteReading | null = null;
    try {
      const res = await post("/api/entry/site", { address, sector });
      if (res.ok) found = (await res.json()) as SiteReading | null;
      else if (res.status === 422) {
        found = { status: "failed", host: address.slice(0, 60), why: "unreachable" };
      }
    } catch {
      // Not reached: the website's block is left out.
    }
    if (siteKey.current === key) setReading(found === null ? null : { key, site: found });
  }

  function next(e: React.FormEvent) {
    e.preventDefault();
    const wrong: Record<string, Fault> = {};
    if (sector === "") wrong.sector = "blank";
    if (country === "") wrong.country = "blank";
    if (address !== "" && !looksLikeAddress(address)) wrong.site = "site";
    shownFaults.current = 0;
    if (Object.keys(wrong).length > 0) return setFaults(wrong);
    void readSite();
    go("figures");
  }

  async function show(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setFaults({});
    try {
      const res = await post("/api/entry", { answers });
      if (res.status === 422) {
        const { fields } = (await res.json()) as { fields?: Record<string, Fault> };
        return setFaults(fields ?? {});
      }
      if (!res.ok) return setError(tr(res.status === 429 ? "tooMany" : "failed"));
      setDone((await res.json()) as Done);
      setLink(null);
      setCopied(false);
      setStep("result");
    } catch {
      setError(tr("failed"));
    } finally {
      setBusy(false);
    }
  }
  // Eurostat's side is worded by the server: in another language it is asked for again.
  const words = useRef(locale);
  useEffect(() => {
    if (words.current === locale) return;
    words.current = locale;
    if (step === "result") void show();
  }, [locale]);

  /** Keep this result and return its token; pressed again, the same one. */
  async function save(why: "start" | "share"): Promise<string | null> {
    setBusy(true);
    setError(null);
    try {
      const res = await post("/api/entry/save", {
        answers,
        locale,
        ref: p.referredBy,
        token,
        why,
        ...(why === "start" && carriesSite ? { site: address } : {}),
      });
      if (!res.ok) {
        setError(tr(res.status === 429 ? "tooMany" : "failed"));
        return null;
      }
      const out = (await res.json()) as { token: string };
      setToken(out.token);
      return out.token;
    } catch {
      setError(tr("failed"));
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    const kept = await save("start");
    if (kept) window.location.assign(`/api/entry/keep?token=${encodeURIComponent(kept)}`);
  }
  async function share() {
    const kept = link ? null : await save("share");
    const url = link ?? (kept ? new URL(`/e/${kept}`, window.location.origin).toString() : null);
    if (!url) return;
    setLink(url);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // The browser keeps its clipboard to itself: the link is on the page to copy.
    }
  }

  const problem = error && (
    <p className="ax-error" role="alert">
      {error}
    </p>
  );

  if (step === "result" && done) {
    const carried = [
      "sector",
      "country",
      "people",
      ...(done.carries_sales ? ["takings"] : []),
      ...(carriesSite ? ["site"] : []),
    ].map((k) => tr(`carried.${k}`));
    return (
      <div className="ck-result">
        <h2 className="ck-title" ref={heading} tabIndex={-1}>
          {tr("result.title")}
        </h2>
        <CheckResultView result={done.result} bench={done.bench} tr={tr} locale={locale}>
          <SiteBlock
            site={noSite ? "none" : siteFound}
            reading={reading && !siteFound ? address.slice(0, 60) : null}
            tr={tr}
            locale={locale}
          />
        </CheckResultView>
        <div className="ck-block ck-acts">
          {problem}
          <button
            type="button"
            className="ax-btn ax-primary"
            disabled={busy}
            onClick={() => void start()}
          >
            {tr("start")}
          </button>
          <p className="ax-note">
            {tr("comes", {
              list: new Intl.ListFormat([locale], { type: "conjunction" }).format(carried),
            })}
          </p>
          <button
            type="button"
            className="ax-btn ax-door"
            disabled={busy}
            onClick={() => void share()}
          >
            {copied ? tr("copied") : tr("share")}
          </button>
          {link && (
            <input
              className="ax-input"
              readOnly
              value={link}
              aria-label={tr("share")}
              onFocus={(e) => e.target.select()}
            />
          )}
          <p className="ax-note">{tr("shareNote")}</p>
          <button type="button" className="ax-textbtn" onClick={() => go("business")}>
            {tr("change")}
          </button>
        </div>
      </div>
    );
  }

  /** What is wrong with a field, in words, tied to its box. */
  const faultOf = (k: string, words: Record<string, string>) => {
    const f = faults[k];
    return {
      box: {
        id: `${id}${k}`,
        "aria-invalid": f !== undefined,
        "aria-describedby": f ? `${id}${k}-fault` : undefined,
      },
      line: f && (
        <span className="ck-fault" id={`${id}${k}-fault`}>
          {words[f] ?? words.blank}
        </span>
      ),
    };
  };
  const select = (
    k: "sector" | "country",
    value: string,
    set: (v: string) => void,
    options: Option[],
  ) => {
    const { box, line } = faultOf(k, { blank: tr("fault.choose") });
    return (
      <div className="ax-field">
        <label className="ax-label" htmlFor={box.id}>
          {tr(`q.${k}`)}
        </label>
        <select
          className="ax-input"
          data-take={k}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            clear(k);
          }}
          {...box}
        >
          <option value="">{tr("pick")}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {line}
      </div>
    );
  };
  const tick = (
    label: string,
    on: boolean,
    set: (v: boolean) => void,
    k: string,
    take?: "noSite",
  ) => (
    <label className="ck-tick">
      <input
        type="checkbox"
        data-take={take}
        checked={on}
        onChange={(e) => {
          set(e.target.checked);
          clear(k);
        }}
      />
      <span>{label}</span>
    </label>
  );
  const box = (k: string, kind: "count" | "money") => {
    const thousand = num(unit === "Ft" || unit === "HUF" ? 120_000 : 1_200, 0, locale);
    const { box, line } = faultOf(k, {
      blank: tr(kind === "count" ? "fault.count" : "fault.figure"),
      unreadable: kind === "count" ? tr("fault.count") : tr("fault.amount", { example: thousand }),
    });
    return (
      <div className="ax-field" key={k}>
        <label className="ax-label" htmlFor={box.id}>
          {tr(`q.${k}`)}
        </label>
        <span className={kind === "money" ? "ck-money" : undefined}>
          <input
            className="ax-input"
            type="text"
            inputMode={kind === "count" ? "numeric" : "decimal"}
            autoComplete="off"
            value={unknown[k] ? "" : (typed[k] ?? "")}
            disabled={unknown[k]}
            onChange={(e) => {
              setTyped((all) => ({ ...all, [k]: e.target.value }));
              clear(k);
            }}
            {...box}
          />
          {kind === "money" && <span className="ck-unit">{unit}</span>}
        </span>
        {line}
        {tick(
          tr("dontKnow"),
          unknown[k] === true,
          (on) => setUnknown((all) => ({ ...all, [k]: on })),
          k,
        )}
      </div>
    );
  };
  const stepHead = (n: number, name: string) => (
    <div className="ck-step">
      <h2 className="ck-title" ref={heading} tabIndex={-1}>
        {name}
      </h2>
      <span className="ax-note">
        {tr("step.of", { n: num(n, 0, locale), total: num(2, 0, locale) })}
      </span>
    </div>
  );

  if (step === "business") {
    const at = faultOf("site", { site: tr("fault.site", { example: "example.com" }) });
    return (
      <form className="ax-form" onSubmit={next} noValidate ref={form}>
        {stepHead(1, tr("step.business"))}
        {select("sector", sector, setSector, p.sectors)}
        {select("country", country, setCountry, p.countries)}
        <div className="ax-field">
          <label className="ax-label" htmlFor={at.box.id}>
            {tr("q.site")}
          </label>
          <input
            className="ax-input"
            type="text"
            inputMode="url"
            autoComplete="url"
            data-take="site"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={300}
            value={noSite ? "" : site}
            disabled={noSite}
            onChange={(e) => {
              setSite(e.target.value);
              clear("site");
            }}
            {...at.box}
          />
          {at.line}
          <span className="ax-note">
            {tr("q.siteNote", { pages: num(p.sitePages, 0, locale) })}
          </span>
          {tick(tr("q.noSite"), noSite, setNoSite, "site", "noSite")}
        </div>
        <button type="submit" className="ax-btn ax-primary">
          {tr("next")}
        </button>
      </form>
    );
  }

  const people = faultOf("employees", {
    blank: tr("fault.people", {
      min: num(p.people.min, 0, locale),
      max: num(p.people.max, 0, locale),
    }),
  });
  return (
    <form className="ax-form" onSubmit={(e) => void show(e)} noValidate ref={form}>
      {stepHead(2, tr("step.figures"))}
      <div className="ax-field">
        <label className="ax-label" htmlFor={people.box.id}>
          {tr("q.employees")}
        </label>
        <input
          className="ax-input"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={employees}
          onChange={(e) => {
            setEmployees(e.target.value);
            clear("employees");
          }}
          {...people.box}
        />
        {people.line}
      </div>
      {box("takings", "money")}
      {questions.map((q) => box(q.id, q.kind))}
      {problem}
      <button type="submit" className="ax-btn ax-primary" disabled={busy}>
        {busy ? tr("working") : tr("submit")}
      </button>
      <button type="button" className="ax-textbtn" onClick={() => go("business")}>
        {tr("previous")}
      </button>
    </form>
  );
}
