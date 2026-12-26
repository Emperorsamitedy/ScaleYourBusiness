// /chat — the conversation channel (step 46a + P3-36).

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ChatScreen } from "../../components/chat/ChatScreen";
import { interviewAsked } from "../../components/chat/interview-model";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("chat.meta");
  return { title: t("title") };
}

// The address is read here: a link followed inside the app draws the screen
// before the browser's own address changes.
export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <ChatScreen asked={interviewAsked(await searchParams)} />;
}
