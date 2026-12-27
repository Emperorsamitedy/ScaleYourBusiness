"use client";

// The assistant's name (TASKS-TEDI 97): one field on /settings. Saved, every
// sentence on the business's own screens says the new name at once; emptied,
// it is Lex again. An owner's to change (assistant.name).

import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { NAME_MAX, parseAssistantName } from "../../lib/assistant/name";
import { ASSISTANT } from "../../lib/core/assistant";
import { useRole } from "../auth/RoleContext";
import { SheetCard } from "../sheet/PageHead";

const WHY = ["long", "letters", "reserved"] as const;
type Refusal = (typeof WHY)[number] | "failed";

export function AssistantNameCard({ name }: { name: string }) {
  const t = useTranslations("settings.assistant");
  const common = useTranslations("common");
  const role = useRole();
  const router = useRouter();
  const [saved, setSaved] = useState(name);
  const [value, setValue] = useState(name);
  const [state, setState] = useState<"idle" | "saving" | "saved" | Refusal>("idle");
  const notYours = role.why("assistant.name");
  const refused = state !== "idle" && state !== "saving" && state !== "saved" ? state : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseAssistantName(value);
    if (!parsed.ok) return setState(parsed.why);
    setState("saving");
    const answer = await fetch("/api/assistant", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: value }),
    }).catch(() => null);
    if (!answer?.ok) {
      const body = (await answer?.json().catch(() => null)) as { why?: unknown } | null;
      return setState(WHY.find((w) => w === body?.why) ?? "failed");
    }
    const now = parsed.name ?? ASSISTANT;
    setSaved(now);
    setValue(now);
    setState("saved");
    // The words come with the page: read it again with the new name in them.
    router.refresh();
  };

  return (
    <SheetCard title={t("title")}>
      <form className="wt-name" onSubmit={(e) => void save(e)}>
        <label htmlFor="assistant-name">{t("label")}</label>
        <div className="wt-name-row">
          <input
            id="assistant-name"
            type="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={NAME_MAX * 2}
            placeholder={ASSISTANT}
            value={value}
            disabled={notYours !== null}
            aria-invalid={refused !== null && refused !== "failed"}
            aria-describedby="assistant-name-note"
            onChange={(e) => {
              setValue(e.target.value);
              setState("idle");
            }}
          />
          <button
            type="submit"
            className="act"
            disabled={notYours !== null || state === "saving" || value.trim() === saved}
          >
            {state === "saving" ? common("saving") : common("save")}
          </button>
        </div>
        <p
          id="assistant-name-note"
          className={refused ? "wt-quiet-failed" : "wt-why"}
          role={state === "idle" ? undefined : "status"}
        >
          {notYours ??
            (refused
              ? t(`why.${refused}`, { max: NAME_MAX })
              : state === "saved"
                ? common("saved")
                : t("note"))}
        </p>
      </form>
    </SheetCard>
  );
}
