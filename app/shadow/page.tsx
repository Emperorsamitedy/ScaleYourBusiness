// /shadow — the owner's day-30 shadow summary (the v1 spec §4.2): what SYB
// would have done in the business's first 30 days, scored, and nothing
// touched. With a link to share it as it is.

import type { Metadata } from "next";
import Link from "next/link";
import { ShadowSummaryView } from "../../components/ladder/ShadowSummaryView";
import { ShareLink } from "../../components/ladder/ShareLink";
import { PageHead } from "../../components/sheet/PageHead";
import { resolveAccess } from "../../lib/auth/access";
import { shareToken } from "../../lib/ladder/share";
import { shadowSummaryFor } from "../../lib/ladder/shadow-summary";
import { requestAssistantName } from "../../lib/assistant/name-store";
import { requestLocale } from "../../lib/i18n/server";
import { trFor } from "../../lib/i18n/server-tr";
import "../plain.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: trFor(await requestLocale(), "shadowSummary")("meta.title") };
}
export const dynamic = "force-dynamic";

export default async function ShadowPage() {
  const locale = await requestLocale();
  const tr = trFor(locale, "shadowSummary", await requestAssistantName());
  const access = await resolveAccess();
  if (!access) {
    return (
      <main className="screen pg">
        <PageHead title={tr("none")} />
      </main>
    );
  }
  const { summary, currency } = await shadowSummaryFor(access.profile_id);
  return (
    <main className="screen pg">
      <PageHead
        title={tr("title")}
        aside={
          <span className="on-desk">
            <ShareLink
              path={`/shared/shadow/${shareToken(access.profile_id)}`}
              label={tr("share")}
              done={tr("copied")}
              className="act"
            />
          </span>
        }
      />
      {/* The summary is drawn by the component the public shared page uses as it is. */}
      <div className="pg-stack pg-said">
        <ShadowSummaryView
          summary={summary}
          tr={tr}
          locale={locale}
          zeroWith={currency}
          whenEmpty={
            <Link className="act" href="/ladder">
              {tr("steps")}
            </Link>
          }
        />
      </div>
    </main>
  );
}
