// /partner — the Partner Console (v1 spec §7): the firm's book, sorted by the
// size of leak found (§7.2), the firm-level proof ledger (§7.4), and — for a
// principal — the branding (§7.3) and the people at the firm. A signed-in
// person with no firm yet sets one up here.

import type { Metadata } from "next";
import Link from "next/link";
import { PostForm } from "../../components/partner/PostForm";
import { BusinessKicker } from "../../components/nav/BusinessKicker";
import { Fold } from "../../components/sheet/Fold";
import { PageHead, SheetCard } from "../../components/sheet/PageHead";
import { loadFactWords } from "../../lib/bank/words";
import { dayMonthYear, presentMoney } from "../../lib/i18n/format";
import { rangeOf } from "../../lib/i18n/range";
import { requestLocale } from "../../lib/i18n/server";
import { trFor } from "../../lib/i18n/server-tr";
import { firmOf } from "../../lib/partners/access";
import { bookView, firmRollup } from "../../lib/partners/book";
import { FIRM_TYPES } from "../../lib/partners/firm";
import { partnerSession } from "../../lib/partners/session";
import "../plain.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: trFor(await requestLocale(), "partner")("meta.title") };
}
export const dynamic = "force-dynamic";

const COUNTRIES = [
  "AT",
  "BE",
  "BG",
  "CH",
  "CY",
  "CZ",
  "DE",
  "DK",
  "EE",
  "ES",
  "FI",
  "FR",
  "GB",
  "GR",
  "HR",
  "HU",
  "IE",
  "IS",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "NO",
  "PL",
  "PT",
  "RO",
  "SE",
  "SI",
  "SK",
];

/** The columns that hold figures: right-aligned, tabular. */
const FIGURES: ReadonlySet<string> = new Set(["leaks", "verified", "awaiting"]);

export default async function PartnerPage() {
  const locale = await requestLocale();
  const tr = trFor(locale, "partner");
  const session = await partnerSession();
  const failed = tr("failed", { why: "{why}" });
  // Where this screen sits: under the business's own name, in the menu's words.
  const kicker = <BusinessKicker screen="partner" />;
  if (!session) {
    return (
      <main className="screen pg">
        <PageHead kicker={kicker} title={tr("noSession")}>
          <p className="pg-acts on-desk">
            <Link className="act" href="/login">
              {trFor(locale, "auth")("mast.signIn")}
            </Link>
          </p>
        </PageHead>
      </main>
    );
  }
  const mine = await firmOf(session.user_id);
  if (!mine) {
    const regions = new Intl.DisplayNames([locale], { type: "region" });
    return (
      <main className="screen pg">
        <PageHead kicker={kicker} title={tr("create.title")}>
          <p className="ph-lede">{tr("create.intro")}</p>
        </PageHead>
        <div className="pg-stack">
          <SheetCard>
            <PostForm
              endpoint="/api/partner"
              fixed={{ action: "create_firm" }}
              fields={[
                { name: "name", label: tr("create.name"), kind: "text" },
                {
                  name: "country",
                  label: tr("create.country"),
                  kind: "select",
                  initial: "HU",
                  options: COUNTRIES.map((c) => ({ value: c, label: regions.of(c) ?? c })),
                },
                {
                  name: "type",
                  label: tr("create.type"),
                  kind: "select",
                  initial: "accountancy",
                  options: FIRM_TYPES.map((t) => ({ value: t, label: tr(`type.${t}`) })),
                },
              ]}
              submit={tr("create.submit")}
              failed={failed}
              className="act solid"
            />
          </SheetCard>
        </div>
      </main>
    );
  }

  const [book, rollup, words] = await Promise.all([
    bookView(session.user_id),
    firmRollup(mine.firm.id, session.user_id),
    loadFactWords(locale),
  ]);
  const english = await loadFactWords("en");
  const money = (m: { amount_minor: number; currency: string }) =>
    presentMoney(m, locale, { whole: true });
  const sector = (code: string | null) =>
    code
      ? (words.value("identity.business_type", code) ??
        english.value("identity.business_type", code) ??
        code)
      : null;
  type Row = (typeof book)[number];
  const COLUMNS = {
    client: (r: Row) => (
      <Link href={`/partner/clients/${r.profile_id}`}>{r.name ?? tr("unnamed")}</Link>
    ),
    sector: (r: Row) => sector(r.sector),
    grade: (r: Row) => r.grade,
    leaks: (r: Row) =>
      `${r.leaks_open}${
        r.leaks_money.length > 0
          ? ` · ${r.leaks_money.map((m) => rangeOf(money(m.low), money(m.high), locale)).join(" · ")}`
          : ""
      }`,
    largest: (r: Row) =>
      r.largest_leak
        ? `${r.largest_leak.title}${r.largest_leak.high ? ` · ${money(r.largest_leak.high)}` : ""}`
        : null,
    verified: (r: Row) =>
      r.verified_quarter.length > 0 ? r.verified_quarter.map(money).join(" · ") : null,
    awaiting: (r: Row) => r.awaiting_approval,
    health: (r: Row) => tr(`health.${r.health}`),
    activity: (r: Row) =>
      r.last_activity ? dayMonthYear(r.last_activity.slice(0, 10), locale) : null,
  };
  // A column with nothing in it for any client isn't drawn.
  const columns = (Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]).filter((c) =>
    book.some((r) => COLUMNS[c](r) !== null),
  );
  const sum = (of: (r: Row) => number) => book.reduce((n, r) => n + of(r), 0);
  const count = new Intl.NumberFormat(locale);
  const figures = [
    ...(rollup.verified.length > 0
      ? [{ label: tr("col.verified"), value: rollup.verified.map(money).join(" · ") }]
      : []),
    { label: tr("col.leaks"), value: count.format(sum((r) => r.leaks_open)) },
    { label: tr("col.awaiting"), value: count.format(sum((r) => r.awaiting_approval)) },
  ];
  return (
    <main className="screen pg partner-screen">
      <PageHead
        kicker={
          <>
            <span className="ph-here">{tr("kicker")} · </span>
            <span>{mine.firm.name}</span>
          </>
        }
        title={tr("book.title", { count: rollup.clients_active })}
        aside={
          mine.role !== "staff" && (
            <span className="pg-acts on-desk">
              {book.length > 0 && (
                <Link className="act" href="/partner/nav">
                  {tr("nav.link")}
                </Link>
              )}
              <Link className="act solid" href="/partner/import">
                {tr("import.link")}
              </Link>
            </span>
          )
        }
      />
      {book.length > 0 && (
        <SheetCard>
          <dl className="pg-figs">
            {figures.map((x) => (
              <div key={x.label}>
                <dt>{x.label}</dt>
                <dd>{x.value}</dd>
              </div>
            ))}
          </dl>
        </SheetCard>
      )}
      {book.length === 0 ? (
        <SheetCard>
          <p>{tr("book.empty")}</p>
        </SheetCard>
      ) : (
        <div className="cs partner-table-wrap">
          <table className="rt partner-table">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c} scope="col" className={FIGURES.has(c) ? "num" : undefined}>
                    {tr(`col.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {book.map((r) => (
                <tr key={r.profile_id}>
                  {columns.map((c) => (
                    <td key={c} className={FIGURES.has(c) ? "num" : undefined}>
                      {COLUMNS[c](r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {book.some((r) => r.leaks_open > 0 && r.leaks_money.length === 0) && (
            <Fold>
              <p>{tr("hidden")}</p>
            </Fold>
          )}
        </div>
      )}
      {mine.role === "principal" && (
        <div className="pg-cols partner-settings">
          <SheetCard title={tr("settings.title")}>
            <PostForm
              endpoint="/api/partner"
              fixed={{ action: "white_label" }}
              fields={[
                {
                  name: "logo_url",
                  label: tr("settings.logo"),
                  kind: "text",
                  initial: mine.firm.white_label.logo_url ?? "",
                },
                {
                  name: "primary_color",
                  label: tr("settings.primary"),
                  kind: "text",
                  initial: mine.firm.white_label.primary_color ?? "",
                },
                {
                  name: "accent_color",
                  label: tr("settings.accent"),
                  kind: "text",
                  initial: mine.firm.white_label.accent_color ?? "",
                },
                {
                  name: "sender_domain",
                  label: tr("settings.domain"),
                  kind: "text",
                  initial: mine.firm.white_label.sender_domain ?? "",
                },
              ]}
              submit={tr("settings.save")}
              done={tr("done")}
              failed={failed}
            />
          </SheetCard>
          <SheetCard title={tr("members.title")}>
            <PostForm
              endpoint="/api/partner"
              fixed={{ action: "add_member" }}
              fields={[
                { name: "email", label: tr("members.email"), kind: "text" },
                {
                  name: "role",
                  label: trFor(locale, "teamAccess")("members.role"),
                  kind: "select",
                  initial: "staff",
                  options: [
                    { value: "manager", label: tr("role.manager") },
                    { value: "staff", label: tr("role.staff") },
                  ],
                },
              ]}
              submit={tr("members.add")}
              done={tr("done")}
              failed={failed}
            />
          </SheetCard>
        </div>
      )}
    </main>
  );
}
