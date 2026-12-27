// /ladder — what SYB may do in this business, right now (the v1 spec §4.6):
// every capability as a row with its station, its ledger record, and its
// raise or lower control. One tap away from every page (the menu).

import type { Metadata } from "next";
import { LadderScreen } from "../../components/ladder/LadderScreen";
import { requestAssistantName } from "../../lib/assistant/name-store";
import { requestLocale } from "../../lib/i18n/server";
import { trFor } from "../../lib/i18n/server-tr";
import "../ladder.css";

export async function generateMetadata(): Promise<Metadata> {
  const tr = trFor(await requestLocale(), "ladder", await requestAssistantName());
  return { title: tr("meta.title") };
}

export default function LadderPage() {
  return <LadderScreen />;
}
