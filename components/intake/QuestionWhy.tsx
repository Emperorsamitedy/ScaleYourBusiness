"use client";

// What stands behind "Why?" on a question, in the interview and in the chat:
// the bank's own help and, for an answer ScaleX can look up, the way to
// where it did (TASKS-TEDI 51: few people know which advertising rules
// bind them).

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { IntakeQuestion } from "@/lib/intake/types";

export function QuestionWhy({
  question,
}: {
  question: Pick<IntakeQuestion, "help" | "writes_to">;
}) {
  const site = useTranslations("site");
  return (
    <>
      <p>{question.help}</p>
      {question.writes_to === "legal.advertising_restrictions" && (
        <p>
          <Link href="/site/outside">{site("outside")}</Link>
        </p>
      )}
    </>
  );
}
