// GET /api/words — the words the frame asks for once it is up, in this
// reader's language and with this business's name for Lex
// (components/locale/Words.tsx). The catalogue is the same for everyone and
// public; nothing about a business is in it but the name it gave Lex, which
// is read through the one door (lib/assistant/name-store).

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getMessages } from "next-intl/server";
import { pickWords } from "@/lib/i18n/page-words";
import type { Words } from "@/lib/i18n/page-words";
import list from "@/lib/i18n/page-words.json";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const all = (await getMessages()) as Words;
  const whole = req.nextUrl.searchParams.get("of") === "all";
  return NextResponse.json(whole ? all : pickWords(all, list.later), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
