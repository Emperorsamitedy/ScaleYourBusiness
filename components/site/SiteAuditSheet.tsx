"use client";

// The measured site audit on /site — Phase 5 Session C (P5-13), in the
// sheet design system beside the before/after wording. Read-only: the
// findings with their thresholds and € line (or "not computed"), the path
// to buying in clicks, the pages with what Google measured on each at
// phone and computer widths and whether the numbers are real visitors'
// (field) or one test load (lab), and what the audit refused to open.
// "Check my website", at the top of the screen, asks the server to read the site again; the screen says
// when no PageSpeed key is set (speed isn't measured) and when the week's calls run out.
//
// L-3c (TASKS-LANGUAGES.md): the sheet's own words are the "site.audit"
// catalogue; figures and dates in the reader's locale, money in the
// finding's own currency. A finding's title, detail, threshold, formula,
// window and assumptions, the path's step labels and notes, PageSpeed's
// note and a page's speed error come from the server already in the
// reader's language (L-4c, lib/site/localize.ts); a link's own text is the
// site's.
//
// 2026-11-23, the owner: pages a client "can't understand easily". Said
// plainly: each thing to fix is a card, most urgent first, titled in the
// reader's words with no size or time in it ("Your home page is heavy: make
// it faster"), what one fix puts right on one card (lib/site/audit/plain.ts,
// 2026-12-31), with why it matters, the money at stake where a figure
// exists, and the stored technical wording kept under "Details". The pages
// Google loaded and what the audit left alone fold under "Details" too, and
// the note on what isn't built (a fact about ScaleX, not the site) is gone.
//
// 2027-01-01 (TASKS-TEDI 176): a finding about buttons or text shows which
// ones it means, outlined on a cut-out of the page as a phone shows it.

import { Fragment } from "react";
import type { SiteAuditView } from "../../lib/site/audit/view";
import { NEVER_LINES } from "../../lib/site/audit/view";
import type { SiteFinding } from "../../lib/site/audit/findings";
import { ownerFindings, plainTitle, plainWhere, plainWhy } from "../../lib/site/audit/plain";
import { Fold } from "../sheet/Fold";
import { SheetCard } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import {
  basisOf,
  dayWord,
  euroLine,
  marksFor,
  measuredValue,
  neverLine,
  pagePath,
  speedCell,
  weightText,
} from "./site-view";

/** A severity's plain priority: fix first, worth fixing, small (`audit.plain.prio.<prio>`). */
const PRIORITY: Record<SiteFinding["severity"], "first" | "worth" | "small"> = {
  critical: "first",
  high: "first",
  medium: "worth",
  low: "small",
};

/** The check itself is held by SiteScreen: this sheet goes away whenever another tab is opened. */
export function SiteAuditSheet({
  audit,
  notice,
}: {
  audit: SiteAuditView | null;
  notice: string | null;
}) {
  const { tr: t, locale } = useTr("site");
  const tr = (key: string, values?: Record<string, string | number>) => t(`audit.${key}`, values);

  if (!audit) {
    return (
      <SheetCard title={tr("notRun.title")}>
        {notice && (
          <p className="st-note" aria-live="polite">
            {notice}
          </p>
        )}
        <Fold>
          <ul className="st-unread">
            {NEVER_LINES.map((l) => (
              <li key={l}>{neverLine(l, t)}</li>
            ))}
          </ul>
        </Fold>
      </SheetCard>
    );
  }

  const ps = audit.pagespeed;
  const measured = audit.pages.filter((p) => p.mobile || p.desktop);
  const fixes = ownerFindings(audit.findings);
  return (
    <SheetCard
      title={fixes.length === 0 ? tr("plain.none") : tr("plain.some", { count: fixes.length })}
      foot={
        <Fold>
          <p>{tr("footFix")}</p>
          <ul className="st-unread">
            {audit.never.map((l) => (
              <li key={l}>{neverLine(l, t)}</li>
            ))}
          </ul>
        </Fold>
      }
    >
      {notice && (
        <p className="st-note" aria-live="polite">
          {notice}
        </p>
      )}
      {ps.note && <p className="st-note">{ps.note}</p>}
      {ps.next_from && (
        <p className="st-note">{tr("plain.again", { day: dayWord(ps.next_from, locale) })}</p>
      )}

      {fixes.length > 0 && (
        <ol className="st-fixes">
          {fixes.map((fix) => {
            const prio = PRIORITY[fix.severity];
            const where = plainWhere(fix, t, locale);
            const cost = fix.parts.map((f) => f.euro).find((e) => e.computed);
            const marks = marksFor(audit, fix.parts[0], t, locale);
            return (
              <li key={fix.key} className="st-fix">
                <span className={`st-prio ${prio}`}>{tr(`plain.prio.${prio}`)}</span>
                <div className="st-fix-body">
                  <h3>{plainTitle(fix, t)}</h3>
                  <p>{plainWhy(fix, t)}</p>
                  {marks && (
                    <div className="st-shots">
                      {marks.caption !== null && <p>{marks.caption}</p>}
                      {marks.shots.map((s) => (
                        // A cut-out of the page, a few thousand bytes held in the row itself.
                        <img
                          key={s.src}
                          src={s.src}
                          width={s.width}
                          height={s.height}
                          alt={s.alt}
                          loading="lazy"
                        />
                      ))}
                      {marks.names !== null && <p>{marks.names}</p>}
                    </div>
                  )}
                  {cost && (
                    <p className="st-cost">
                      <b>{tr("plain.cost", { range: euroLine(cost, t, locale) })}</b>
                    </p>
                  )}
                  <Fold summary={tr("plain.details")} className="st-fix-more">
                    {where !== null && <p>{where}</p>}
                    {fix.parts.map((f) => (
                      <Fragment key={f.id}>
                        <p>
                          {f.title.en}. {f.detail.en}
                        </p>
                        <p className="src">
                          {measuredValue(f, t, locale)} · {tr(`basis.${f.evidence.basis}`)}
                          {f.evidence.strategy ? ` · ${tr(`strategy.${f.evidence.strategy}`)}` : ""}
                          {" · "}
                          {f.threshold}
                        </p>
                        {f.euro.computed && (
                          <p className="src">
                            {f.euro.formula}.{" "}
                            {f.euro.window.charAt(0).toUpperCase() + f.euro.window.slice(1)}.{" "}
                            {f.euro.assumed.join(" ")}
                          </p>
                        )}
                      </Fragment>
                    ))}
                  </Fold>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <p className="cs-label st-gap">
        {tr("path.label", {
          what:
            audit.path.clicks === null
              ? tr("path.notCounted")
              : tr("path.fromHome", { count: audit.path.clicks }),
        })}
      </p>
      <ol className="st-steps st-path">
        {audit.path.steps.map((s) => (
          <li key={`${s.clicks}-${s.label}`}>
            <span className="st-n">{s.clicks}</span> {s.label}
            {s.kind === "page" && s.url && <span className="src"> · {pagePath(s.url, t)}</span>}
          </li>
        ))}
      </ol>
      {audit.path.notes.map((n) => (
        <p key={n} className="st-note">
          {n}
        </p>
      ))}

      <Fold summary={tr("plain.pagesDetails")} className="st-fix-more">
        {measured.length > 0 && (
          <>
            <p className="cs-label st-gap">{tr("pages.label")}</p>
            <table className="rt st-table">
              <thead>
                <tr>
                  <th scope="col">{tr("pages.page")}</th>
                  <th scope="col">{tr("pages.phone")}</th>
                  <th scope="col">{tr("pages.computer")}</th>
                  <th scope="col">{tr("pages.weight")}</th>
                  <th scope="col">{tr("pages.from")}</th>
                </tr>
              </thead>
              <tbody>
                {measured.map((p) => (
                  <tr key={p.url}>
                    <th scope="row" data-label={tr("pages.page")}>
                      {pagePath(p.url, t)}
                      <span className="st-sub">
                        {tr("pages.role", { role: tr(`role.${p.role}`), count: p.clicks })}
                      </span>
                    </th>
                    <td className="src" data-label={tr("pages.phone")}>
                      {speedCell(p.mobile, t, locale)}
                    </td>
                    <td className="src" data-label={tr("pages.computer")}>
                      {speedCell(p.desktop, t, locale)}
                    </td>
                    <td className="src" data-label={tr("pages.weight")}>
                      {weightText(p.mobile?.lab.page_bytes, t, locale)}
                    </td>
                    <td className="src" data-label={tr("pages.from")}>
                      {basisOf(p.mobile, t)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        {audit.pages.some((p) => p.speed_error) && (
          <ul className="st-unread">
            {audit.pages
              .filter((p) => p.speed_error)
              .map((p) => (
                <li key={p.url}>
                  {pagePath(p.url, t)}: {p.speed_error}
                </li>
              ))}
          </ul>
        )}

        {audit.refused.length > 0 && (
          <>
            <p className="cs-label st-gap">{tr("refused.label")}</p>
            <ul className="st-unread">
              {audit.refused.slice(0, 8).map((r) => (
                <li key={r.url}>
                  {r.reason === "external_booking" ? new URL(r.url).hostname : pagePath(r.url, t)}:{" "}
                  {tr(`refused.${r.reason}`)}
                </li>
              ))}
            </ul>
          </>
        )}
      </Fold>
    </SheetCard>
  );
}
