// GET /api/words — the words the frame asks for once it is up, in this
// page's language and with this business's name for Lex
// (components/locale/Words.tsx). The catalogue is the same for everyone and
// public; nothing about a business is in it but the name it gave Lex, which
// is read through the one door (lib/assistant/name-store).

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getMessages } from "next-intl/server";
import { namedCatalogue } from "@/lib/assistant/name";
import { requestAssistantName } from "@/lib/assistant/name-store";
import { isAppLocale } from "@/lib/i18n/locales";
import { pickWords } from "@/lib/i18n/page-words";
import type { Words } from "@/lib/i18n/page-words";
import list from "@/lib/i18n/page-words.json";

export const dynamic = "force-dynamic";

/** The page says its own language; with none said, or none we have, the reader's. */
async function catalogue(asked: string | null): Promise<Words> {
  if (!isAppLocale(asked)) return (await getMessages()) as Words;
  const [file, name] = await Promise.all([
    import(`@/messages/${asked}.json`),
    requestAssistantName(),
  ]);
  return namedCatalogue(file.default, name, asked) as Words;
}

export async function GET(req: NextRequest) {
  const all = await catalogue(req.nextUrl.searchParams.get("in"));
  const whole = req.nextUrl.searchParams.get("of") === "all";
  return NextResponse.json(whole ? all : pickWords(all, list.later), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
