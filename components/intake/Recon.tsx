"use client";

// Recon (specs/recon-v1.md): the owner's links in, proposed answers out, each
// beside the words on the page it came from. Nothing is recorded until the
// owner ticks it and presses Record (R1).

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Logo } from "../brand/Mark";
import { useTakeUp } from "../forms/useTakeUp";

interface Proposal {
  question_id: string;
  prompt: string;
  input_type: string;
  wire: unknown;
  /** A choice in the interview's own words, from the server. */
  display: string | null;
  quote: string;
  source_url: string;
}
interface Offer {
  name: string;
  price: string | null;
  other_currency: string | null;
  description: string | null;
  kind: string | null;
  quote: string;
  source_url: string;
}
interface PageRead {
  url: string;
  outcome: "read" | "refused" | "failed";
  reason: string | null;
}
interface Result {
  pages: PageRead[];
  proposals: Proposal[];
  offers: Offer[];
  currency: string;
}
interface Confirmed {
  recorded: string[];
  not_recorded: Record<string, string>;
  offers_recorded: number;
}

const humanize = (code: string) => {
  const w = code.replace(/_/g, " ");
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** The owner's links: as many as they have, up to what one read takes (specs/recon-v1.md R5). */
const MAX_LINKS = 10;

function shown(p: Proposal, yes: string, no: string): string {
  if (typeof p.wire === "boolean") return p.wire ? yes : no;
  if (p.display !== null) return p.display;
  if (Array.isArray(p.wire)) return p.wire.map((c) => humanize(String(c))).join(", ");
  if (p.input_type === "single_select") return humanize(String(p.wire));
  return String(p.wire);
}

export function ReconScreen({ website = "" }: { website?: string }) {
  const t = useTranslations("recon");
  const [links, setLinks] = useState<string[]>([website, ""]);
  const [busy, setBusy] = useState<"read" | "record" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Confirmed | null>(null);

  // Typed before the page worked.
  const form = useTakeUp<HTMLFormElement>((shown) =>
    setLinks((all) => all.map((l, i) => shown[String(i)] || l)),
  );

  const read = async () => {
    setBusy("read");
    setError(null);
    setDone(null);
    try {
      const res = await fetch("/api/intake/recon", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ links: links.filter((l) => l.trim() !== "") }),
      });
      const payload = (await res.json().catch(() => ({}))) as Result & { error?: string };
      if (!res.ok) {
        setError(payload.error ?? t("failed"));
        return;
      }
      setResult(payload);
      // Everything starts ticked: the owner unticks what is wrong, and nothing is kept until Record.
      setTicked(
        new Set([
          ...payload.proposals.map((p) => `q:${p.question_id}`),
          ...payload.offers.map((_, i) => `o:${i}`),
        ]),
      );
    } catch {
      setError(t("failed"));
    } finally {
      setBusy(null);
    }
  };

  const record = async () => {
    if (!result) return;
    setBusy("record");
    setError(null);
    try {
      const res = await fetch("/api/intake/recon/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          answers: result.proposals
            .filter((p) => ticked.has(`q:${p.question_id}`))
            .map((p) => ({ question_id: p.question_id, wire: p.wire, source_url: p.source_url })),
          offers: result.offers.filter((_, i) => ticked.has(`o:${i}`)),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as Confirmed & { error?: string };
      if (!res.ok) {
        setError(payload.error ?? t("failed"));
        return;
      }
      setDone(payload);
    } catch {
      setError(t("failed"));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (id: string) =>
    setTicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const readCount = useMemo(
    () => result?.pages.filter((p) => p.outcome === "read").length ?? 0,
    [result],
  );

  return (
    <main className="rc start">
      <Link className="rc-mark" href="/start" aria-label="ScaleX">
        <Logo onDark />
      </Link>
      <header className="gs-head">
        <h1 className="gs-title">{t("title")}</h1>
        <p className="gs-lede">{t("lede")}</p>
      </header>

      {done === null && (
        <form
          ref={form}
          className="rc-links rc-card"
          onSubmit={(e) => {
            e.preventDefault();
            void read();
          }}
        >
          {links.map((l, i) => (
            <div className="rc-link" key={i}>
              <label htmlFor={`rc-link-${i}`}>
                {i === 0 ? t("website") : t("other")}
                <input
                  id={`rc-link-${i}`}
                  data-take={i}
                  type="text"
                  inputMode="url"
                  autoComplete={i === 0 ? "url" : "off"}
                  placeholder={i === 0 ? "yourshop.com" : t("otherHint")}
                  value={l}
                  onChange={(e) =>
                    setLinks((all) => all.map((x, j) => (j === i ? e.target.value : x)))
                  }
                />
              </label>
              {i > 0 && (
                <button
                  type="button"
                  className="rc-remove"
                  onClick={() => setLinks((all) => all.filter((_, j) => j !== i))}
                >
                  {t("removeLink")}
                </button>
              )}
            </div>
          ))}
          {links.length < MAX_LINKS ? (
            <p>
              <button
                type="button"
                className="rc-remove"
                onClick={() => setLinks((all) => [...all, ""])}
              >
                {t("addLink")}
              </button>
            </p>
          ) : (
            <p className="gs-note">{t("linksFull")}</p>
          )}
          <p className="gs-acts">
            <button
              type="submit"
              className="gs-btn gs-primary"
              disabled={busy !== null || links[0]?.trim() === ""}
            >
              {busy === "read" ? t("reading") : t("read")}
            </button>{" "}
            <Link className="gs-btn" href="/intake">
              {t("skip")}
            </Link>
          </p>
          <p className="gs-note">{t("promise")}</p>
        </form>
      )}

      {error !== null && (
        <p className="rc-status" role="alert">
          {error}
        </p>
      )}

      {result !== null && done === null && (
        <section className="rc-card" aria-labelledby="rc-found">
          <h2 className="rc-h2" id="rc-found">
            {t("found", {
              count: result.proposals.length + result.offers.length,
              pages: readCount,
            })}
          </h2>
          {readCount === 0 && <p className="rc-status">{t("nothingRead")}</p>}
          <ul className="rc-list">
            {result.proposals.map((p) => {
              const id = `q:${p.question_id}`;
              return (
                <li className="rc-item" key={id}>
                  <input
                    type="checkbox"
                    id={`rc-${id}`}
                    checked={ticked.has(id)}
                    onChange={() => toggle(id)}
                  />
                  <label htmlFor={`rc-${id}`}>
                    <p className="rc-q">{p.prompt}</p>
                    <p className="rc-v">{shown(p, t("yes"), t("no"))}</p>
                    <p className="rc-quote">
                      “{p.quote}” ·{" "}
                      <a href={p.source_url} target="_blank" rel="noreferrer noopener">
                        {p.source_url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}
                      </a>
                    </p>
                  </label>
                </li>
              );
            })}
          </ul>

          {result.offers.length > 0 && (
            <>
              <h2 className="rc-h2">{t("offers")}</h2>
              <ul className="rc-list">
                {result.offers.map((o, i) => {
                  const id = `o:${i}`;
                  return (
                    <li className="rc-item" key={id}>
                      <input
                        type="checkbox"
                        id={`rc-${id}`}
                        checked={ticked.has(id)}
                        onChange={() => toggle(id)}
                      />
                      <label htmlFor={`rc-${id}`}>
                        <p className="rc-v">
                          {o.name}
                          {o.price !== null && ` · ${o.price} ${result.currency}`}
                        </p>
                        {o.price === null && (
                          <p className="rc-q">
                            {o.other_currency
                              ? t("otherCurrency", { currency: o.other_currency })
                              : t("noPrice")}
                          </p>
                        )}
                        <p className="rc-quote">
                          <a href={o.source_url} target="_blank" rel="noreferrer noopener">
                            {o.source_url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}
                          </a>
                        </p>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {result.pages.some((p) => p.outcome !== "read") && (
            <details className="rc-pages">
              <summary>{t("pagesSkipped")}</summary>
              <ul>
                {result.pages
                  .filter((p) => p.outcome !== "read")
                  .map((p) => (
                    <li key={p.url}>
                      {p.url} · {p.reason ?? p.outcome}
                    </li>
                  ))}
              </ul>
            </details>
          )}

          <p className="gs-acts">
            <button
              type="button"
              className="gs-btn gs-primary"
              onClick={() => void record()}
              disabled={busy !== null || ticked.size === 0}
            >
              {busy === "record" ? t("recording") : t("record", { count: ticked.size })}
            </button>
          </p>
          <p className="gs-note">{t("recordNote")}</p>
        </section>
      )}

      {done !== null && (
        <section className="rc-card" role="status">
          <h2 className="rc-h2">
            {t("recorded", { count: done.recorded.length + (done.offers_recorded > 0 ? 1 : 0) })}
          </h2>
          {Object.keys(done.not_recorded).length > 0 && (
            <p className="gs-note">
              {t("notRecorded", { count: Object.keys(done.not_recorded).length })}
            </p>
          )}
          <p className="gs-acts">
            <Link className="gs-btn gs-primary" href="/intake">
              {t("continue")}
            </Link>
          </p>
        </section>
      )}
    </main>
  );
}
