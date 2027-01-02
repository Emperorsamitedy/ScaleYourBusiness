// /privacy — a placeholder until SYB supplies the privacy notice, with the
// facts that already hold about how the product handles data.

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalPlaceholder } from "../../components/auth/LegalPlaceholder";
import { clipLexOn } from "../../lib/env";

/** What Zernio publishes about itself; the facts said here were read there on 2027-01-01. */
const ZERNIO_PRIVACY = "https://zernio.com/privacy-policy";
const ZERNIO_HELPERS = "https://zernio.com/subprocessors";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal.privacy");
  return { title: t("meta") };
}

export default async function PrivacyPage() {
  const t = await getTranslations("legal.privacy");
  return (
    <LegalPlaceholder
      title={t("title")}
      facts={
        <>
          <h2 className="au-sheet-label">{t("speakingHead")}</h2>
          <p>{t("speaking")}</p>
          {/* TASKS-TEDI 196: said only where Lex edits clips at all. */}
          {clipLexOn() && (
            <>
              <h2 className="au-sheet-label">{t("lexClipsHead")}</h2>
              <p>{t("lexClips")}</p>
            </>
          )}
          <h2 className="au-sheet-label">{t("postingHead")}</h2>
          <p>{t("postingWho")}</p>
          <p>{t("postingWhat")}</p>
          <p>{t("postingWhere")}</p>
          <p>{t("postingEnd")}</p>
          <p>
            <a href={ZERNIO_PRIVACY} rel="noopener noreferrer">
              {t("postingPolicy")}
            </a>
          </p>
          <p>
            <a href={ZERNIO_HELPERS} rel="noopener noreferrer">
              {t("postingHelpers")}
            </a>
          </p>
        </>
      }
    />
  );
}
