// /warnings/stop/<token> — where a warning email's "stop these emails" link
// lands (W-6). No rail, no sign-in, no cookie: GET shows one button and
// writes nothing, so a link scanner or a mail preview stops nothing. The
// button POSTs to /api/warnings/stop/<token>, which switches the warning
// emails off and comes back here. It changes nothing else: the phone alert,
// the weekly summary and the warnings on screen are untouched.

import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { viewWarningStop } from "../../../../lib/warnings/prefs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("warningStop");
  // The token is in this page's own URL: no Referer may carry it away.
  return {
    title: t("meta"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}
export const dynamic = "force-dynamic";

export default async function StopWarningsPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await viewWarningStop(token);
  const t = await getTranslations("warningStop");
  return (
    <main className="desk unsub-desk">
      <section className="sheet unsub-sheet" aria-labelledby="stop-title">
        <p className="label">{t("label")}</p>
        {view === null ? (
          <>
            <h1 className="display unsub-title" id="stop-title">
              {t("unknown.title")}
            </h1>
            <p className="prose">{t("unknown.body")}</p>
          </>
        ) : view.stopped ? (
          <>
            <h1 className="display unsub-title" id="stop-title">
              {t("stopped.title")}
            </h1>
            <p className="prose">
              {t.rich(view.phone ? "stopped.body" : "stopped.bodyNoPhone", {
                alerts: (chunks) => <Link href="/settings">{chunks}</Link>,
              })}
            </p>
          </>
        ) : (
          <>
            <h1 className="display unsub-title" id="stop-title">
              {t("ask.title")}
            </h1>
            <p className="prose">{t("ask.body")}</p>
            <form method="post" action={`/api/warnings/stop/${encodeURIComponent(token)}`}>
              <input type="hidden" name="confirm" value="1" />
              <button type="submit" className="act solid">
                {t("ask.button")} <span aria-hidden="true">→</span>
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
