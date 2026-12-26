"use client";

// Under the words behind a question's "i", in the interview and in the chat:
// for an answer ScaleX can look up, the way to where it did (TASKS-TEDI 51:
// few people know which advertising rules bind them).

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { IntakeQuestion } from "@/lib/intake/types";

export function WhereToLook({ question }: { question: Pick<IntakeQuestion, "writes_to"> }) {
  const site = useTranslations("site");
  if (question.writes_to !== "legal.advertising_restrictions") return null;
  return (
    <Link className="ask-more" href="/site/outside">
      {site("outside")}
    </Link>
  );
}
