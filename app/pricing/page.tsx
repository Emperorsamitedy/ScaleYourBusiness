// /pricing — the tiers (v1 spec §8.3): prices from the price book for the
// reader's market, what each one does in short comparable lines, one button
// a plan, and the terms once underneath: the guarantee is Autonomous-only (§8.4).
// Signed in, one line under the intro says what comes off the first payment:
// a discount code, typed on Stripe's page, or the paid diagnosis (D111).
//
// On the entrance's look since 2026-11-20 (app/auth-v2.css): the wordmark,
// the plans side by side on rounded cards, one solid button each. It had
// kept the look from before the entrance was redesigned: square cards one
// under the other with capital labels, and no way back to the front page.

import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BillingButton } from "../../components/billing/BillingButton";
import { Logo } from "../../components/brand/Mark";
import { resolveAccess } from "../../lib/auth/access";
import { planPrices } from "../../lib/billing/plans";
import { firstPaymentOffer } from "../../lib/billing/subscribe";
import { countryCode } from "../../lib/core/country";
import { presentMoney } from "../../lib/i18n/format";
import { requestLocale } from "../../lib/i18n/server";
import { trFor } from "../../lib/i18n/server-tr";
import { readCurrentField } from "../../lib/profile/field-store";
import "../auth-v2.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: trFor(await requestLocale(), "pricing")("meta.title") };
}
export const dynamic = "force-dynamic";

/** What each plan adds, in the order the reader compares them. */
const PLAN: Record<string, { role: string; includes?: "watch" | "act"; lines: string[] }> = {
  watch: {
    role: "roleWatch",
    lines: ["lineNumbers", "lineDiagnosis", "lineCompare", "lineStatement"],
  },
  act: { role: "roleAct", includes: "watch", lines: ["linePosts", "lineSite", "lineStock"] },
  autonomous: {
    role: "roleAutonomous",
    includes: "act",
    lines: ["lineLimits", "lineAds", "lineGuarantee"],
  },
};

export default async function PricingPage() {
  const locale = await requestLocale();
  const tr = trFor(locale, "pricing");
  const t = await getTranslations("pricing");
  const access = await resolveAccess();
  const raw = access ? await readCurrentField<string>(access.profile_id, "legal.country") : null;
  const country = (typeof raw?.value === "string" && countryCode(raw.value)) || "*";
  const prices = await planPrices(country);
  const money = (amount_minor: number, currency: string) =>
    presentMoney({ amount_minor, currency }, locale, { whole: true });
  const words = {
    failed: tr("failed"),
    notArmed: tr("notArmed"),
    refused: {
      watch_only: tr("refused.watchOnly", { tier: tr("tier.watch") }),
      too_large: tr("refused.tooLarge"),
      has_plan: tr("refused.hasPlan", { page: trFor(locale, "billing")("meta.title") }),
    },
  };
  const plans = prices.filter((p) => p.tier !== "extra_business");
  const extra = prices.find((p) => p.tier === "extra_business");
  const first = plans[0];
  const offer = access && first ? await firstPaymentOffer(access.profile_id, first.currency) : null;
  const plain = (chunks: React.ReactNode) => <>{chunks}</>;
  return (
    <div className="ax ax-signin ax-pricing">
      <header className="ax-pricing-bar">
        <Link href="/" className="ax-logo">
          <Logo onDark />
        </Link>
        {!access && <Link href="/login">{tr("signIn")}</Link>}
      </header>
      <main className="ax-pricing-main">
        <div className="ax-pricing-head">
          <h1 className="ax-title">
            {first
              ? tr("title", {
                  amount: money(first.monthly_minor, first.currency),
                })
              : tr("meta.title")}
          </h1>
          <p className="ax-copy">{tr("intro")}</p>
          {offer?.kind === "code" && (
            // The report's own sentence: the code is typed on the same Stripe page.
            <p className="ax-copy">{trFor(locale, "report")("checkout.code")}</p>
          )}
          {offer?.kind === "credit" && (
            <p className="ax-copy">
              {tr("creditFirst", { amount: money(offer.amount_minor, offer.currency) })}
            </p>
          )}
        </div>
        <div className="ax-plans">
          {plans.map((p) => {
            const plan = PLAN[p.tier];
            // One filled button on the page: the plan in the middle.
            const main = p.tier === "act";
            return (
              <section key={p.tier} className="ax-plan" aria-labelledby={`plan-${p.tier}`}>
                <h2 className="ax-plan-name" id={`plan-${p.tier}`}>
                  {tr(`tier.${p.tier}`)}
                </h2>
                {plan && <p className="ax-plan-role">{tr(plan.role)}</p>}
                <p className="ax-plan-price">
                  {t.rich("perMonth", {
                    amount: money(p.monthly_minor, p.currency),
                    fig: (c) => <b>{c}</b>,
                  })}
                </p>
                <p className="ax-note">
                  {tr("perYear", { amount: money(p.yearly_minor, p.currency) })}
                </p>
                <div className="ax-plan-acts">
                  {access ? (
                    <>
                      <BillingButton
                        action="subscribe"
                        extra={{ tier: p.tier, interval: "month" }}
                        label={tr("choose", { tier: tr(`tier.${p.tier}`) })}
                        words={words}
                        className={main ? "ax-btn ax-primary" : "ax-btn ax-door"}
                      />
                      <BillingButton
                        action="subscribe"
                        extra={{ tier: p.tier, interval: "year" }}
                        label={tr("chooseYear")}
                        name={tr("chooseYearFor", { tier: tr(`tier.${p.tier}`) })}
                        words={words}
                        className="ax-textbtn"
                      />
                    </>
                  ) : (
                    <Link className={main ? "ax-btn ax-primary" : "ax-btn ax-door"} href="/signup">
                      {tr("toStart", { tier: tr(`tier.${p.tier}`) })}
                    </Link>
                  )}
                </div>
                {plan && (
                  <ul className="ax-plan-lines">
                    {plan.includes && (
                      <li className="is-all">
                        {tr("everything", { tier: tr(`tier.${plan.includes}`) })}
                      </li>
                    )}
                    {plan.lines.map((l) => (
                      <li key={l}>{tr(l)}</li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
        <dl className="ax-plan ax-terms">
          {plans.some((p) => p.guarantee) && (
            <div>
              <dt>{tr("guaranteeName", { tier: tr("tier.autonomous") })}</dt>
              <dd>{tr("guarantee")}</dd>
            </div>
          )}
          <div>
            <dt>{tr("shadowName")}</dt>
            <dd>{tr("shadow")}</dd>
          </div>
          {extra && (
            <div>
              <dt>{tr("tier.extra_business")}</dt>
              <dd>
                {t.rich("perMonth", {
                  amount: money(extra.monthly_minor, extra.currency),
                  fig: plain,
                })}
                {" · "}
                {tr("perYear", { amount: money(extra.yearly_minor, extra.currency) })}
                {". "}
                {tr("what.extra_business")}
              </dd>
            </div>
          )}
          <div>
            <dt>{tr("creditName")}</dt>
            <dd>{tr("credit")}</dd>
          </div>
        </dl>
        <p className="ax-switch">
          <Link href="/check">{tr("free")}</Link>
        </p>
      </main>
    </div>
  );
}
