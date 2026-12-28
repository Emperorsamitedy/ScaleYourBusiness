// /settings — Your business · Settings (TASKS-TEDI 19): the one place every
// setting is found. The weekly summary, phone notifications and modules are on
// the page itself; language and currency, who can sign in, and accountants and
// agencies open from the list at its top; deleting the business is the last
// line of the page and nowhere in the menu.

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { WatchSettingsScreen } from "../../components/watch/WatchScreen";
import { assistantMannerOf, requestAssistantName } from "../../lib/assistant/name-store";
import { resolveAccess } from "../../lib/auth/access";
import { LANGUAGE_NAMES } from "../../lib/i18n/locales";
import { pickerContext } from "../../lib/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: t("meta") };
}

export default async function SettingsPage() {
  const [picker, access, assistant] = await Promise.all([
    pickerContext(),
    resolveAccess(),
    requestAssistantName(),
  ]);
  const manner = access ? await assistantMannerOf(access.profile_id) : null;
  return (
    <WatchSettingsScreen
      assistant={manner ? { name: assistant, manner } : null}
      language={[LANGUAGE_NAMES[picker.data.language], picker.business?.currency]
        .filter(Boolean)
        .join(" · ")}
      signedIn={access?.session != null}
    />
  );
}
