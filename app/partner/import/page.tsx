// /partner/import — §7.6's bulk onboarding: one CSV of clients, one
// engagement-letter reference and one scope list; each client is asked by
// email, in their own language.

import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MANDATE_SCOPES } from "../../../db/schema";
import { BusinessKicker } from "../../../components/nav/BusinessKicker";
import { PostForm } from "../../../components/partner/PostForm";
import { PageHead, SheetCard } from "../../../components/sheet/PageHead";
import { requestLocale } from "../../../lib/i18n/server";
import { trFor } from "../../../lib/i18n/server-tr";
import { firmOf } from "../../../lib/partners/access";
import { DEFAULT_MONTHS } from "../../../lib/partners/mandates";
import { partnerSession } from "../../../lib/partners/session";
import "../../plain.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: trFor(await requestLocale(), "partner")("import.title") };
}
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const locale = await requestLocale();
  const tr = trFor(locale, "partner");
  // Without a firm, or as its staff, sending would be refused: the console says what to do.
  const session = await partnerSession();
  const mine = session ? await firmOf(session.user_id) : null;
  if (!mine || mine.role === "staff") redirect("/partner");
  return (
    <main className="screen pg">
      <PageHead
        kicker={<BusinessKicker screen="partner" />}
        title={tr("import.title")}
        aside={
          <span className="pg-acts on-desk">
            <Link className="act" href="/partner">
              {tr("client.back")}
            </Link>
          </span>
        }
      >
        <p className="ph-lede">{tr("import.intro")}</p>
      </PageHead>
      <div className="pg-stack">
        <SheetCard>
          <PostForm
            endpoint="/api/partner"
            fixed={{ action: "import", default_language: locale }}
            fields={[
              {
                name: "csv",
                label: tr("import.csv"),
                kind: "textarea",
                initial: "Business,Email,Country,Language\n",
              },
              { name: "evidence_ref", label: tr("import.evidence"), kind: "text" },
              {
                name: "scopes",
                label: tr("import.scopes"),
                kind: "checkboxes",
                initial: ["read_diagnosis", "receive_reports"],
                options: MANDATE_SCOPES.map((s) => ({ value: s, label: tr(`scope.${s}`) })),
              },
              {
                name: "months",
                label: tr("import.months"),
                kind: "number",
                initial: String(DEFAULT_MONTHS),
              },
            ]}
            submit={tr("import.submit")}
            done={tr("import.done", {
              requested: "{requested}",
              skipped: "{skipped}",
              sent: "{sent}",
              notConfigured: "{notConfigured}",
              failed: "{failed}",
            })}
            failed={tr("failed", { why: "{why}" })}
            className="act solid"
          />
        </SheetCard>
      </div>
    </main>
  );
}
