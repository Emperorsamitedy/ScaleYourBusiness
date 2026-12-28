"use client";

// Guided page set-up (specs/page-setup-v1.md; TASKS-FEEDBACK.md "Guided page
// set-up"). For an owner with no Facebook Page or Instagram business account:
// what to type into the platforms' own forms, taken from the fact sheet, each
// piece with where it came from and a button that copies it; the platforms'
// own guides, in a new tab; and what the publishing connection holds once
// the owner has come back and given write access.
//
// Three rules ride with it. The owner creates and ScaleX prepares: nothing
// here creates or claims a Page. No platform password: there is no field for
// one, and the owner signs in on the platform's own site. And it is free on
// every plan: nothing here asks what the owner pays.
//
// G-5 adds a fourth step, the first three posts: the one request here that
// changes anything, and what it makes is a proposal waiting for the owner's
// yes (rule 12). And the other places customers look (a Google Business
// Profile, X, TikTok), each made by the owner on the platform's own site.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { DerivedPiece, KitFactKey, PageKit } from "../../lib/pages/kit";
import type { GoogleKit, PlaceFactKey, SocialKit } from "../../lib/pages/places";
import { TIKTOK_LIMITS, X_LIMITS } from "../../lib/pages/places";
import { InPlaceLink } from "../ui/InPlaceLink";
import { useCn } from "./useCn";
import { storedDay } from "./words";

interface View {
  kit: PageKit;
  google: GoogleKit;
  x: SocialKit;
  tiktok: SocialKit;
  connected: { page: boolean; instagram: boolean };
  first_posts: { channels: number; watching_until: string | null };
  links: {
    facebook_guide: string;
    instagram_guide: string;
    google_add: string;
    google_guide: string;
    google_verify: string;
    x_guide: string;
    tiktok_guide: string;
  };
}

type FirstPostsState = "idle" | "asking" | "done" | "waiting" | "denied" | "no_channel" | "failed";

/**
 * G-5: ask for the first three posts. This is the guide's one request that
 * changes anything, and what it makes is a proposal in the owner's queue
 * (rule 12): nothing is drafted or published until the owner approves it.
 */
async function askForFirstPosts(): Promise<FirstPostsState> {
  try {
    const res = await fetch("/api/content", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "first_posts" }),
    });
    if (res.ok) return "done";
    if (res.status === 409) return "waiting";
    if (res.status === 403) return "denied";
    if (res.status === 422) return "no_channel";
    return "failed";
  } catch {
    return "failed";
  }
}

/** Which sentence says how a short line was made. */
const SHORT_SOURCE: Readonly<Record<DerivedPiece["formula"], string>> = {
  as_given: "src.shortAsGiven",
  first_sentence: "src.shortFirst",
  cut_at_clause: "src.shortCut",
  cut_at_word: "src.shortCut",
  handle: "src.username",
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function PageSetupSection({
  onRead,
}: {
  /** What Meta's connection holds, once read: the screen's Instagram row says it too. */
  onRead?: (connected: View["connected"]) => void;
}) {
  const { t, locale } = useCn("connections.pageSetup");
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  /** The row last copied, and whether it worked: said beside its button and to a screen reader. */
  const [copied, setCopied] = useState<{ row: string; ok: boolean } | null>(null);
  const [firstPosts, setFirstPosts] = useState<FirstPostsState>("idle");
  /**
   * One sentence and its link until asked for (TASKS-TEDI 93): most owners
   * already have a Page, and the steps are a lot to meet unasked. An address that names it
   * ("?guide=page", which is where Lex sends someone) arrives with it open.
   * Read once; it is only drawn after the kit has been fetched, so the
   * server's first paint and the browser's agree whatever the address says.
   */
  const [open, setOpen] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("guide") === "page",
  );

  /** The link that opened it is gone once it is open: the reader goes on from the title. */
  const heading = useRef<HTMLHeadingElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (open && pressed.current) heading.current?.focus();
  }, [open]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const res = await fetch("/api/page-setup");
        if (!res.ok) throw new Error("not ok");
        const data = (await res.json()) as View;
        if (live) {
          setView(data);
          onRead?.(data.connected);
        }
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [onRead]);

  // Closed, it is one sentence or nothing: a guide nobody opened has no news to give.
  if (!open && (failed || view === null)) return null;
  if (failed) {
    return (
      <section className="cs cn-setup" aria-label={t("label")}>
        <div className="cs-body">
          <p className="cn-note">{t("failed")}</p>
        </div>
      </section>
    );
  }
  if (view === null) {
    return (
      <section className="cs cn-setup" aria-label={t("label")}>
        <div className="cs-body">
          <p className="cn-note">{t("reading")}</p>
        </div>
      </section>
    );
  }

  const { kit, google, x, tiktok, connected, first_posts, links } = view;
  const title = !connected.page
    ? t("title.todo")
    : connected.instagram
      ? t("title.doneBoth")
      : t("title.done");

  /** One piece of the kit: its name, the text, where it came from, and a button that copies it. */
  const row = (key: string, label: string, value: string, source: string) => (
    <div className="cn-kit-row" key={key}>
      <dt>{label}</dt>
      <dd>
        <span className="cn-kit-value">{value}</span>
        <span className="cn-kit-src">{source}</span>
      </dd>
      <dd className="cn-kit-act">
        <button
          type="button"
          className="ghost"
          aria-label={t("copyWhat", { what: label })}
          onClick={() => void copyText(value).then((ok) => setCopied({ row: key, ok }))}
        >
          {copied?.row === key && copied.ok ? t("copied") : t("copy")}
        </button>
      </dd>
    </div>
  );

  /** A link out to a platform's own page, in a new tab. */
  const out = (href: string, label: string) => (
    <a className="ghost" href={href} target="_blank" rel="noopener noreferrer">
      {label}
      <span className="sr-only"> {t("newTab")}</span>
    </a>
  );

  /** An X or TikTok kit: a display name, a bio and an @name idea. */
  const social = (id: "x" | "tiktok", s: SocialKit) => (
    <dl className="cn-kit">
      {s.name &&
        row(
          `${id}-name`,
          t("row.displayName"),
          s.name.value,
          s.name.formula === "as_given" ? t("src.name") : t("src.nameCut"),
        )}
      {s.bio && row(`${id}-bio`, t("row.bio"), s.bio.value, t(SHORT_SOURCE[s.bio.formula]))}
      {s.username &&
        row(
          `${id}-username`,
          t("row.username"),
          s.username.value,
          id === "x"
            ? t("src.usernameX", { max: X_LIMITS.username })
            : t("src.usernameTiktok", { max: TIKTOK_LIMITS.username }),
        )}
    </dl>
  );

  const placeGaps = [...google.gaps, ...x.gaps, ...tiktok.gaps].filter(
    (g, i, all) => all.findIndex((o) => o.key === g.key) === i,
  );
  const watchingUntil =
    first_posts.watching_until === null ? null : storedDay(first_posts.watching_until, locale);

  const firstPostsStep = (
    <li>
      <h3 className="cn-setup-step">{t("step4.title")}</h3>
      {!connected.page ? (
        <p className="cn-note">{t("step4.afterPage")}</p>
      ) : watchingUntil !== null ? (
        <p className="cn-note">{t("step4.watching", { date: watchingUntil })}</p>
      ) : first_posts.channels === 0 || firstPosts === "no_channel" ? (
        <p className="cn-note">
          {t("step4.noChannel")} <Link href="/intake?ask=7.1">{t("gaps.answer")}</Link>
        </p>
      ) : firstPosts === "done" ? (
        <p className="cn-note">
          {t("step4.done")} <Link href="/proposals">{t("step4.queue")}</Link>
        </p>
      ) : (
        <>
          <p className="cn-note">{t("step4.lede")}</p>
          <p className="cn-setup-go">
            <button
              type="button"
              className="ghost"
              disabled={firstPosts === "asking"}
              onClick={() => {
                setFirstPosts("asking");
                void askForFirstPosts().then(setFirstPosts);
              }}
            >
              {firstPosts === "asking" ? t("step4.asking") : t("step4.ask")}
            </button>
          </p>
          {firstPosts === "waiting" && (
            <p className="cn-note">
              {t("step4.waiting")} <Link href="/proposals">{t("step4.queue")}</Link>
            </p>
          )}
          {firstPosts === "denied" && <p className="cn-error">{t("step4.denied")}</p>}
          {firstPosts === "failed" && <p className="cn-error">{t("step4.failed")}</p>}
        </>
      )}
    </li>
  );

  const places = (
    <div className="cn-setup-more">
      <h3 className="cn-sub">{t("more.title")}</h3>
      <p className="cn-note">{t("more.lede")}</p>
      <ol className="cn-setup-steps">
        <li>
          <h3 className="cn-setup-step">{t("google.title")}</h3>
          <p className="cn-note">{t("google.lede")}</p>
          <dl className="cn-kit">
            {google.name && row("g-name", t("row.businessName"), google.name.value, t("src.name"))}
            {google.category_hint && (
              <div className="cn-kit-row">
                <dt>{t("row.category")}</dt>
                <dd>
                  <span className="cn-kit-value">
                    {t("row.categoryHint", { type: google.category_hint.value })}
                  </span>
                  <span className="cn-kit-src">{t("src.type")}</span>
                </dd>
              </div>
            )}
            {google.address &&
              row("g-address", t("row.address"), google.address.value, t("src.address"))}
            {google.hours && row("g-hours", t("row.hours"), google.hours.value, t("src.hours"))}
            {google.website &&
              row("g-website", t("row.website"), google.website.value, t("src.website"))}
          </dl>
          {google.service_area && <p className="cn-note">{t("google.serviceArea")}</p>}
          <p className="cn-note">{t("google.phone")}</p>
          <p className="cn-note">{t("google.verify")}</p>
          <p className="cn-setup-go">
            {out(links.google_add, t("google.open"))} {out(links.google_guide, t("google.guide"))}{" "}
            {out(links.google_verify, t("google.verifyGuide"))}
          </p>
        </li>
        <li>
          <h3 className="cn-setup-step">{t("x.title")}</h3>
          <p className="cn-note">{t("x.lede")}</p>
          {social("x", x)}
          <p className="cn-setup-go">{out(links.x_guide, t("x.open"))}</p>
        </li>
        <li>
          <h3 className="cn-setup-step">{t("tiktok.title")}</h3>
          <p className="cn-note">{t("tiktok.lede")}</p>
          {social("tiktok", tiktok)}
          <p className="cn-setup-go">{out(links.tiktok_guide, t("tiktok.open"))}</p>
        </li>
      </ol>
      {placeGaps.length > 0 && (
        <div className="cn-setup-gaps">
          <p className="cn-sub">{t("gaps.title")}</p>
          <ul>
            {placeGaps.map((g) => (
              <li key={g.key}>
                {t(`placeGap.${g.key satisfies PlaceFactKey}`)}{" "}
                <Link href={`/intake?ask=${encodeURIComponent(g.question)}`}>
                  {t("gaps.answer")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  const guide = (
    <>
      <ol className="cn-setup-steps">
        <li>
          <h3 className="cn-setup-step">{t("step1.title")}</h3>
          <p className="cn-note">{t("step1.lede")}</p>
          <dl className="cn-kit">
            {kit.name && row("name", t("row.name"), kit.name.value, t("src.name"))}
            {kit.category_hint && (
              <div className="cn-kit-row">
                <dt>{t("row.category")}</dt>
                <dd>
                  <span className="cn-kit-value">
                    {t("row.categoryHint", { type: kit.category_hint.value })}
                  </span>
                  <span className="cn-kit-src">{t("src.type")}</span>
                </dd>
              </div>
            )}
            {kit.short_line &&
              row(
                "short",
                t("row.short"),
                kit.short_line.value,
                t(SHORT_SOURCE[kit.short_line.formula]),
              )}
            {kit.about &&
              kit.about.value !== kit.short_line?.value &&
              row("about", t("row.about"), kit.about.value, t("src.about"))}
            {kit.website && row("website", t("row.website"), kit.website.value, t("src.website"))}
          </dl>
          <p className="cn-setup-go">
            <a
              className="ghost"
              href={links.facebook_guide}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("step1.open")}
              <span className="sr-only"> {t("newTab")}</span>
            </a>
          </p>
        </li>
        <li>
          <h3 className="cn-setup-step">{t("step2.title")}</h3>
          <p className="cn-note">{t("step2.lede")}</p>
          {kit.username && (
            <dl className="cn-kit">
              {row("username", t("row.username"), kit.username.value, t("src.username"))}
            </dl>
          )}
          <p className="cn-setup-go">
            <a
              className="ghost"
              href={links.instagram_guide}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("step2.open")}
              <span className="sr-only"> {t("newTab")}</span>
            </a>
          </p>
        </li>
        <li>
          <h3 className="cn-setup-step">{t("step3.title")}</h3>
          <p className="cn-note">{t("step3.lede")}</p>
          <ul className="cn-setup-state">
            <li>
              <span className={`word ${connected.page ? "ok" : "low"}`}>
                {connected.page ? t("state.pageYes") : t("state.pageNo")}
              </span>
            </li>
            <li>
              <span className={`word ${connected.instagram ? "ok" : "low"}`}>
                {connected.instagram ? t("state.instagramYes") : t("state.instagramNo")}
              </span>
            </li>
          </ul>
        </li>
        {firstPostsStep}
      </ol>

      {kit.gaps.length > 0 && (
        <div className="cn-setup-gaps">
          <p className="cn-sub">{t("gaps.title")}</p>
          <ul>
            {kit.gaps.map((g) => (
              <li key={g.key}>
                {t(`gap.${g.key satisfies KitFactKey}`)}{" "}
                <Link href={`/intake?ask=${encodeURIComponent(g.question)}`}>
                  {t("gaps.answer")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {places}
      <p className="cn-note cn-own-line">
        <Link href="/profile">{t("change")}</Link>
      </p>
      {/* One polite line for whoever cannot see the button's word change. */}
      <p className="sr-only" role="status">
        {copied === null ? "" : copied.ok ? t("copied") : t("copyFailed")}
      </p>
      {copied !== null && !copied.ok && <p className="cn-error">{t("copyFailed")}</p>}
    </>
  );

  if (!open) {
    return (
      <p className="cn-setup-line">
        {title}{" "}
        <InPlaceLink
          href="/connections?guide=page"
          onOpen={() => {
            pressed.current = true;
            setOpen(true);
          }}
        >
          {t("show")}
        </InPlaceLink>
      </p>
    );
  }
  return (
    <section className="cs cn-setup" aria-labelledby="cn-setup-title">
      <header className="cs-head">
        <div>
          <h2 className="cs-title" id="cn-setup-title" ref={heading} tabIndex={-1}>
            {title}
          </h2>
        </div>
      </header>
      <div className="cs-body cn-setup-body">
        <p className="cn-setup-lede">{t("lede")}</p>
        {guide}
      </div>
      <footer className="cs-foot">{t("foot")}</footer>
    </section>
  );
}
