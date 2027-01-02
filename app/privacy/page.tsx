// /privacy — a placeholder until SYB supplies the privacy notice, with the
// facts that already hold about how the product handles data.

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalPlaceholder } from "../../components/auth/LegalPlaceholder";
import { SOCIAL_KEEP } from "../../lib/social/keep";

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
          <h2 className="au-sheet-label">{t("postingHead")}</h2>
          <p>{t("postingWho")}</p>
          <p>{t("postingWhat")}</p>
          <p>{t("postingPeople")}</p>
          <p>{t("postingWhere")}</p>
          <p>
            {t("postingKeep", {
              messages: SOCIAL_KEEP.messages,
              comments: SOCIAL_KEEP.comments,
              aside: SOCIAL_KEEP.set_aside,
              gone: SOCIAL_KEEP.disconnected,
            })}
          </p>
          <p>{t("postingErase")}</p>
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
          <h2 className="au-sheet-label">{t("writersHead")}</h2>
          <p>{t("writers")}</p>
        </>
      }
    />
  );
}
