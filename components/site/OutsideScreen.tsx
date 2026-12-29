"use client";

// The business seen from outside (items 69 and 51 of TASKS-TEDI): what is
// worth fixing on its own social profiles, and the rules to check for its
// advertising. Each line says what was seen or where the rule stands, with
// the link and the day. Nothing is asked of anybody until a button is
// pressed, and nothing is written to a platform. The rules are information
// to check: the answer kept is the one the person saves, in their words.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import "../../app/site.css";
import { dayMonthYear } from "../../lib/i18n/format";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import type { AskedQuestion, OutsideView, RulesView } from "../../lib/research/outside-view";
import type { SiteSeen, SocialFinding, SocialProfile } from "../../lib/research/social-profiles";
import { CONNECTABLE, PLATFORM_NAME } from "../../lib/research/social-profiles";
import { Fold } from "../sheet/Fold";
import { PageHead } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import { bareUrl } from "./site-view";

type Busy = "look" | "find" | "confirm" | null;
type Post = (action: NonNullable<Busy>, body?: Record<string, unknown>) => Promise<boolean>;

export function OutsideScreen({ initial }: { initial: OutsideView | null }) {
  const { tr, locale } = useTr("outside");
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<{ at: NonNullable<Busy>; text: string } | null>(null);

  const post: Post = async (action, body = {}) => {
    setBusy(action);
    setNotice(null);
    try {
      const res = await fetch("/api/outside", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...body }),
      });
      const j = (await res.json().catch(() => null)) as (OutsideView & { error?: string }) | null;
      if (!res.ok || j === null) {
        setNotice({ at: action, text: j?.error ?? tr("error.failed") });
        return false;
      }
      setView(j);
      if (action === "confirm") setNotice({ at: action, text: tr("rules.saved") });
      return true;
    } catch {
      setNotice({ at: action, text: tr("error.failed") });
      return false;
    } finally {
      setBusy(null);
    }
  };
  const said = (at: NonNullable<Busy>) => (
    <p className="ou-notice" role="status">
      {notice?.at === at ? notice.text : ""}
    </p>
  );

  return (
    <main className="screen st-screen">
      <PageHead kicker={<Link href="/site">{tr("kicker")}</Link>} title={tr("title")} />
      {view && (
        <>
          <Profiles view={view} busy={busy} post={post} said={said} tr={tr} locale={locale} />
          <Rules view={view} busy={busy} post={post} said={said} tr={tr} locale={locale} />
        </>
      )}
    </main>
  );
}

interface PartProps {
  view: OutsideView;
  busy: Busy;
  post: Post;
  said: (at: NonNullable<Busy>) => React.ReactNode;
  tr: Tr;
  locale: AppLocale;
}

/** A day that stays on one line. */
const wholeDay = (iso: string, locale: AppLocale) =>
  dayMonthYear(iso, locale).replace(/ /g, "\u00a0");

/** A link out of the app, opened beside it. */
function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/**
 * Reopen an answered question, as the interview's own Back does: the old
 * answer stays in the record. True when the question is open to answer,
 * also when it already was (409).
 */
export async function reopenAnswer(id: string, ask: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await ask("/api/intake", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        question_id: id,
        action: { kind: "reopen", reason: "changed from the profiles and advertising rules page" },
      }),
    });
    return res.ok || res.status === 409;
  } catch {
    return false;
  }
}

/** To a question of the interview: straight to it when it is open, reopened first when it is answered. */
export function ToQuestion({
  q,
  fact,
  can,
  answer,
  change,
  failed,
}: {
  q: AskedQuestion;
  /** What the question writes: a new tab opens that answer to change (/intake?change=). */
  fact: string;
  can: boolean;
  /** What the link says while there is no answer, and once there is one. */
  answer: string;
  change: string;
  failed: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const href = `/intake?ask=${encodeURIComponent(q.id)}`;
  if (!q.answered) return <Link href={href}>{answer}</Link>;
  if (!can) return null;
  return (
    <>
      <InPlaceLink
        className="ou-link"
        href={`/intake?change=${encodeURIComponent(fact)}`}
        aria-disabled={state === "busy" || undefined}
        onOpen={() => {
          if (state === "busy") return;
          setState("busy");
          void reopenAnswer(q.id).then((open) => {
            if (open) router.push(href);
            else setState("failed");
          });
        }}
      >
        {change}
      </InPlaceLink>
      <span role="status">{state === "failed" ? failed : ""}</span>
    </>
  );
}

/* ── the profiles ── */

/** Pure: a finding's sentence. */
export function findingText(f: SocialFinding, tr: Tr): string {
  const platforms = f.platforms.map((p) => PLATFORM_NAME[p]);
  return tr(`finding.${f.code}`, { platform: platforms[0] ?? "" });
}

/** Pure: what was seen, as it stood; null for an absence. */
export function seenText(f: SocialFinding, tr: Tr, locale: AppLocale): string | null {
  if (f.code === "pictures_differ") return f.platforms.map((p) => PLATFORM_NAME[p]).join(", ");
  // The address itself is the link beside it.
  if (f.seen === null || f.seen === f.where) return null;
  if (f.code === "quiet") return tr("social.lastPost", { day: dayMonthYear(f.seen, locale) });
  return tr("social.seen", { seen: f.seen });
}

/** Pure: whether connecting it would let ScaleX look. Not when the posting service holds it already. */
const canConnect = (p: Pick<SocialProfile, "platform" | "posting">): boolean =>
  p.posting !== true && CONNECTABLE.has(p.platform);

/** Pure: how a profile was looked at, or why it wasn't. */
export function howText(
  p: Pick<SocialProfile, "platform" | "how" | "posting"> & { seen?: SocialProfile["seen"] },
  tr: Tr,
): string {
  if (p.seen?.not_found) return tr("how.notFound");
  if (p.how === "connection") {
    return tr(p.platform === "tiktok" ? "how.connectionTikTok" : "how.connection");
  }
  if (p.how === "closed") {
    return tr(canConnect(p) ? "how.closedConnect" : "how.closed");
  }
  return tr(`how.${p.how}`);
}

/** Pure: what was read on the business's own site, or why it wasn't. */
export function siteText(site: Pick<SiteSeen, "outcome" | "whole">, tr: Tr): string {
  const said = tr(`site.${site.outcome}`);
  return site.outcome === "read" && !site.whole ? `${said} ${tr("site.part")}` : said;
}

function Profiles({ view, busy, post, said, tr, locale }: PartProps) {
  const s = view.social;
  const day = (iso: string) => wholeDay(iso, locale);
  const looked =
    s !== null &&
    (s.site?.outcome === "read" ||
      s.profiles.some((p) => p.how === "connection" || p.how === "public"));
  return (
    <section className="pr-card" aria-labelledby="ou-social">
      <div className="ou-head">
        <h2 id="ou-social" className="pr-title">
          {tr("social.title")}
        </h2>
        {view.can.look && (
          <button
            type="button"
            className={s ? "prop-btn" : "next"}
            disabled={busy !== null}
            onClick={() => void post("look")}
          >
            {tr(busy === "look" ? "social.looking" : s ? "social.again" : "social.look")}
          </button>
        )}
      </div>
      {said("look")}
      {!s && !view.can.look && <p className="ou-source">{tr("social.never")}</p>}
      {!s && view.can.look && (
        <Fold>
          <p>{tr("social.lede")}</p>
        </Fold>
      )}
      {s && looked && s.findings.length === 0 && (
        <p className="ou-none">{tr("social.nothing", { day: day(s.checked_at) })}</p>
      )}
      {s && s.findings.length > 0 && (
        <ul className="ou-rows">
          {s.findings.map((f, i) => {
            const seen = seenText(f, tr, locale);
            return (
              <li key={`${f.code}-${i}`}>
                <p className="ou-says">{findingText(f, tr)}</p>
                <p className="ou-source">
                  {seen && <span>{seen} </span>}
                  {f.where === null ? (
                    f.platforms.map((p) => PLATFORM_NAME[p]).join(", ")
                  ) : (
                    <Out href={f.where}>{bareUrl(f.where)}</Out>
                  )}
                  , {day(f.seen_at)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {s && !s.bios_judged && <p className="ou-source">{tr("social.biosNotRead")}</p>}
      {s && (
        <Fold label={tr("social.where")} open={!looked}>
          <p>{tr("social.lede")}</p>
          <ul className="ou-rows">
            {s.site && (
              <li>
                <p className="ou-source">
                  <Out href={s.site.url}>{bareUrl(s.site.url)}</Out>. {siteText(s.site, tr)}
                </p>
              </li>
            )}
            {s.profiles.map((p) => {
              const name = `${PLATFORM_NAME[p.platform]} ${p.handle}`.trim();
              return (
                <li key={`${p.platform}-${p.url ?? "connected"}`}>
                  <p className="ou-source">
                    {p.url === null ? name : <Out href={p.url}>{name}</Out>}. {howText(p, tr)}{" "}
                    {p.how === "closed" && canConnect(p) && (
                      <Link href={`/connections?focus=cn-src-${p.platform}`}>
                        {tr("social.connect")}
                      </Link>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </Fold>
      )}
      <div className="ou-act">
        <ToQuestion
          q={view.questions.social}
          fact="marketing.social_accounts"
          can={view.can.save}
          answer={tr("social.addresses")}
          change={tr("social.addresses")}
          failed={tr("error.failed")}
        />
      </div>
    </section>
  );
}

/* ── the rules ── */

/** Pure: the answer with a line put in or taken out; the person's own words stay as they are. */
export function withLine(answer: string, line: string, on: boolean): string {
  const lines = answer.split("\n");
  if (on) {
    if (lines.some((l) => l.trim() === line)) return answer;
    return answer.trim() === "" ? line : `${answer.trimEnd()}\n${line}`;
  }
  return lines.filter((l) => l.trim() !== line).join("\n");
}

/** Pure: a rule's source by name: an EU act in the reader's language, a national law as it is called at home. */
export function lawText(x: { law: string; article: string; celex: string | null }, tr: Tr): string {
  const act = x.celex === null ? null : /^(Directive|Regulation)\D*(\d+\/\d+)/.exec(x.law);
  const law = act ? tr(`law.${act[1]!.toLowerCase()}`, { number: act[2]! }) : x.law;
  const part = act && /^(\d+[a-z]?)( .*)?$/.exec(x.article);
  const article = part
    ? `${tr("law.article", { number: part[1]! })}${part[2] ?? ""}`
    : x.article.replace("Annex", tr("law.annex"));
  return `${law}, ${article}`;
}

/** Pure: rules that say the same (Hungary's own law and the EU's) as one line with each source. */
export function sameLine<R extends { id: string }>(
  list: readonly R[],
  tr: Tr,
): { line: string; rules: R[] }[] {
  const out: { line: string; rules: R[] }[] = [];
  for (const r of list) {
    const line = tr(`rule.${r.id}`);
    const held = out.find((o) => o.line === line);
    if (held) held.rules.push(r);
    else out.push({ line, rules: [r] });
  }
  return out;
}

/**
 * Pure: which countries the list is for, when that isn't simply the answer.
 * "You haven't said" is only for a question without an answer.
 */
export function countriesText(
  r: Pick<RulesView, "countries_from" | "countries">,
  answered: boolean,
  tr: Tr,
): string | null {
  const country = r.countries.map((c) => c.name).join(", ");
  if (r.countries_from === "unread") {
    return country === "" ? tr("rules.unreadNone") : tr("rules.unreadOperates", { country });
  }
  if (r.countries_from === "stated" || answered) return null;
  return country === "" ? tr("rules.noCountry") : tr("rules.operates", { country });
}

const PLATFORM_RULES = new Set(["google", "tiktok"]);

const OPEN_COUNTRY = {
  nothing: "countryNothing",
  not_looked: "countryNotLooked",
  union: "countryUnion",
} as const;

function Rules({ view, busy, post, said, tr, locale }: PartProps) {
  const r = view.rules;
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(view.applies));
  const [answer, setAnswer] = useState(view.answer.text ?? "");
  const day = (iso: string) => wholeDay(iso, locale);
  const tick = (ids: readonly string[], line: string, on: boolean) => {
    const next = new Set(ticked);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setTicked(next);
    setAnswer((a) => withLine(a, line, on));
  };
  const row = (ids: readonly string[], line: string, source: React.ReactNode, lang?: string) => (
    <li key={ids[0]}>
      <label className="ou-tick">
        <input
          type="checkbox"
          checked={ids.some((id) => ticked.has(id))}
          disabled={!view.can.save}
          onChange={(e) => tick(ids, line, e.target.checked)}
        />
        <span className="ou-says" lang={lang}>
          {line}
        </span>
      </label>
      {source}
    </li>
  );
  const rules = (list: RulesView["rules"]) => (
    <ul className="ou-rows">
      {sameLine(list, tr).map((g) =>
        row(
          g.rules.map((x) => x.id),
          g.line,
          g.rules.map((x) => (
            <p key={x.id} className="ou-source ou-under">
              <Out href={x.url}>{lawText(x, tr)}</Out>
              {oneDay ? "" : `. ${tr("rules.readOn", { day: day(x.read_on) })}`}
              {x.applies_from && ` ${tr("rules.appliesFrom", { day: day(x.applies_from) })}`}
            </p>
          )),
        ),
      )}
    </ul>
  );
  // The day the sources were read is said once when it is the same for all of them.
  const days = new Set((r?.rules ?? []).map((x) => day(x.read_on)));
  const oneDay = days.size === 1 ? [...days][0]! : null;
  const laws = r?.rules.filter((x) => !PLATFORM_RULES.has(x.where)) ?? [];
  const platforms = r?.rules.filter((x) => PLATFORM_RULES.has(x.where)) ?? [];
  const open = r?.countries.filter((c) => c.how !== "table" && c.how !== "looked") ?? [];
  const forCountries = r && countriesText(r, view.questions.countries.answered, tr);

  return (
    <section className="pr-card" aria-labelledby="ou-rules">
      <div className="ou-head">
        <h2 id="ou-rules" className="pr-title">
          {tr("rules.title")}
        </h2>
        {view.rules_due && view.can.save && (
          <button
            type="button"
            className="prop-btn"
            disabled={busy !== null}
            onClick={() => void post("find")}
          >
            {tr(busy === "find" ? "rules.finding" : r ? "rules.again" : "rules.find")}
          </button>
        )}
      </div>
      <p className="pr-lede">{tr("rules.lede")}</p>
      {said("find")}
      {view.rules_due && !view.can.save && !r && <p className="ou-source">{tr("rules.never")}</p>}
      {r && (
        <>
          <p className="ou-source">
            {tr("rules.from", { day: day(r.found_at) })}
            {oneDay && ` ${tr("rules.sourcesRead", { day: oneDay })}`}
            {r.topics.map((t) => {
              const topic = tr(`topic.${t.topic}`);
              return ` ${
                t.quote === null
                  ? tr("rules.byKind", { topic })
                  : tr("rules.byWords", { topic, quote: t.quote })
              }`;
            })}
          </p>
          {r.unread.map((name) => (
            <p key={name} className="ou-source">
              {tr("rules.countryUnread", { name })}
            </p>
          ))}
          {(forCountries || r.unread.length > 0) && (
            <p className="ou-source">
              {forCountries}{" "}
              <ToQuestion
                q={view.questions.countries}
                fact="customers.countries"
                can={view.can.save}
                answer={tr("rules.sayCountries")}
                change={tr("rules.changeCountries")}
                failed={tr("error.failed")}
              />
            </p>
          )}
          {!r.words_read && <p className="ou-source">{tr("rules.wordsNotRead")}</p>}
          {laws.length > 0 && <h3 className="ou-sub">{tr("rules.laws")}</h3>}
          {laws.length > 0 && rules(laws)}
          {r.quotes.length > 0 && (
            <>
              <h3 className="ou-sub">{tr("rules.quotes")}</h3>
              <ul className="ou-rows">
                {r.quotes.map((q) =>
                  row(
                    [q.id],
                    q.quote,
                    <p className="ou-source ou-under">
                      {q.country_name}. <Out href={q.url}>{q.title || bareUrl(q.url)}</Out>
                      {". "}
                      {tr("rules.readOn", { day: day(q.read_at) })}
                    </p>,
                    // The page's own language, which nobody has named.
                    "",
                  ),
                )}
              </ul>
            </>
          )}
          {open.map((c) => (
            <p key={c.code} className="ou-source">
              {tr(`rules.${OPEN_COUNTRY[c.how as keyof typeof OPEN_COUNTRY]}`, { country: c.name })}
            </p>
          ))}
          {platforms.length > 0 && <h3 className="ou-sub">{tr("rules.platforms")}</h3>}
          {platforms.length > 0 && rules(platforms)}
          {view.unread.map((u) => (
            <p key={u.url} className="ou-source">
              {tr("rules.unread")} <Out href={u.url}>{bareUrl(u.url)}</Out>
            </p>
          ))}
        </>
      )}
      {view.can.save && (r || view.answer.text !== null) && (
        <form
          className="ou-answer"
          onSubmit={(e) => {
            e.preventDefault();
            void post("confirm", {
              answer,
              applies: [...ticked],
              was: view.answer.recorded_at,
            });
          }}
        >
          <label htmlFor="ou-answer" className="ou-sub">
            {tr("rules.answer")}
          </label>
          {/* There is something to tick only once the rules have been looked up. */}
          {r && (
            <p id="ou-answer-hint" className="ou-source">
              {tr("rules.answerHint")}
            </p>
          )}
          <textarea
            id="ou-answer"
            aria-describedby={r ? "ou-answer-hint" : undefined}
            rows={6}
            maxLength={4000}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <div className="ou-act">
            <button
              type="submit"
              className={r && view.social ? "next" : "prop-btn"}
              disabled={busy !== null || answer.trim() === ""}
            >
              {tr(busy === "confirm" ? "rules.saving" : "rules.save")}
            </button>
          </div>
        </form>
      )}
      {said("confirm")}
    </section>
  );
}
