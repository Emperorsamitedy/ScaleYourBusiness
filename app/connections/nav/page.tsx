// /connections/nav — NAV Online Számla, Hungary's invoice data (the
// multi-market spec §E.4). The owner's guide to creating a read-only
// technical user, step by step with real screenshots, then the form that
// proves it with NAV at once and shows the business's own registered name.
// The guide is offered only when every screenshot is in place and SYB's NAV
// software identity is configured; until then the page says it isn't
// available yet. In Hungarian for an owner reading in Hungarian, and in
// English for everyone else.

import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { getLocale } from "next-intl/server";
import { NavConnect } from "../../../components/connections/nav/NavConnect";
import { BusinessKicker } from "../../../components/nav/BusinessKicker";
import { PageHead, SheetCard } from "../../../components/sheet/PageHead";
import { AUTH_COOKIE } from "../../../lib/auth/access";
import { currentSession } from "../../../lib/auth/service";
import { NAV_GUIDE_STEPS, navGuideReady } from "../../../lib/connectors/nav/guide";
import { navSoftwareFromEnv, navStanding } from "../../../lib/connectors/nav/service";
import "../../plain.css";

export const metadata: Metadata = { title: "NAV Online Számla · ScaleX" };
export const dynamic = "force-dynamic";

export default async function NavPage() {
  const locale = await getLocale();
  const hu = locale === "hu-HU";
  let configured: boolean;
  try {
    configured = navSoftwareFromEnv() !== null;
  } catch {
    configured = false;
  }
  const ready = configured && navGuideReady();
  // Where this screen sits: under the business's own name, in the menu's words.
  const kicker = <BusinessKicker screen="connections" />;
  if (!ready) {
    return (
      <main className="screen pg">
        <PageHead kicker={kicker} title="NAV Online Számla" />
        <SheetCard>
          <p className="auth-copy">
            {hu ? "A NAV-kapcsolat még nem érhető el." : "Connecting NAV isn't available yet."}
          </p>
          <Link className="act" href="/connections">
            {hu ? "Összekapcsolt platformok" : "Connected platforms"}
          </Link>
        </SheetCard>
      </main>
    );
  }
  const session = await currentSession((await cookies()).get(AUTH_COOKIE)?.value);
  const standing = session === null ? null : await navStanding(session.account_id);
  const saved = standing && {
    stopped: standing.stopped,
    error: hu ? standing.error_hu : standing.error_en,
  };
  return (
    <main className="screen pg">
      <PageHead kicker={kicker} title="NAV Online Számla">
        <p className="ph-lede">
          {hu
            ? "Csak olvassa a kiállított és a befogadott számláit. Semmit nem küld be és nem módosít."
            : "Only reads the invoices you issued and received. Never submits or changes anything."}
        </p>
      </PageHead>
      <div className="pg-stack">
        <SheetCard>
          <ol className="nav-guide">
            {NAV_GUIDE_STEPS.map((s) => (
              <li key={s.image}>
                <p className="auth-copy">{hu ? s.hu : s.en}</p>
                <img src={`/nav-guide/${s.image}`} alt="" width={600} loading="lazy" />
              </li>
            ))}
          </ol>
          <NavConnect hu={hu} saved={saved} />
        </SheetCard>
      </div>
    </main>
  );
}
