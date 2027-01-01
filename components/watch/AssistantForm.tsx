"use client";

// What the assistant is called (TASKS-TEDI 97) and how it talks (110): asked
// on Getting started, changed in Settings. Saved, every sentence on the
// business's own screens says the new name at once; emptied, it is Lex
// again. The way of talking is kept as it is picked. An owner's to change
// (assistant.name).

import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { MANNERS, type Manner } from "../../lib/assistant/manner";
import { NAME_MAX, parseAssistantName } from "../../lib/assistant/name";
import { ASSISTANT } from "../../lib/core/assistant";
import { useRole } from "../auth/RoleContext";
import { useTakeUp } from "../forms/useTakeUp";
import { SheetCard } from "../sheet/PageHead";
import "../../app/assistant-form.css";

const WHY = ["long", "letters", "reserved"] as const;
type Refusal = (typeof WHY)[number] | "failed";

const put = (body: { name: string } | { manner: Manner }) =>
  fetch("/api/assistant", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);

export function AssistantForm({ name, manner }: { name: string; manner: Manner }) {
  const t = useTranslations("settings.assistant");
  const common = useTranslations("common");
  const role = useRole();
  const router = useRouter();
  const [saved, setSaved] = useState(name);
  const [value, setValue] = useState(name);
  const [talk, setTalk] = useState(manner);
  const [state, setState] = useState<"idle" | "saving" | "saved" | Refusal>("idle");
  const notYours = role.why("assistant.name");
  const refused = state !== "idle" && state !== "saving" && state !== "saved" ? state : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseAssistantName(value);
    if (!parsed.ok) return setState(parsed.why);
    setState("saving");
    const answer = await put({ name: value });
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

  const pick = async (next: Manner) => {
    const before = talk;
    setTalk(next);
    setState("saving");
    const answer = await put({ manner: next });
    if (!answer?.ok) setTalk(before);
    setState(answer?.ok ? "saved" : "failed");
  };

  // Typed or picked before the page worked.
  const form = useTakeUp<HTMLFormElement>((shown) => {
    if (shown.name !== undefined && shown.name !== name) setValue(shown.name);
    const picked = MANNERS.find((m) => m === shown.manner);
    if (picked && picked !== manner) void pick(picked);
  });

  const note = notYours ?? (refused ? t(`why.${refused}`, { max: NAME_MAX }) : null);

  return (
    // "off" for the whole form: a browser that puts back an older choice must not save it.
    <form ref={form} className="af" autoComplete="off" onSubmit={(e) => void save(e)}>
      <div className="af-field">
        <label htmlFor="assistant-name">{t("label")}</label>
        <div className="af-row">
          <input
            id="assistant-name"
            data-take="name"
            type="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={NAME_MAX * 2}
            placeholder={ASSISTANT}
            value={value}
            disabled={notYours !== null}
            aria-invalid={refused !== null && refused !== "failed"}
            aria-describedby="assistant-note"
            onChange={(e) => {
              setValue(e.target.value);
              setState("idle");
            }}
          />
          {value.trim() !== saved && (
            <button
              type="submit"
              className="act"
              disabled={notYours !== null || state === "saving"}
            >
              {state === "saving" ? common("saving") : common("save")}
            </button>
          )}
        </div>
      </div>
      <fieldset className="af-field" disabled={notYours !== null}>
        <legend>{t("talk.label")}</legend>
        <div className="af-pick">
          {MANNERS.map((m) => (
            <label key={m}>
              <input
                type="radio"
                name="assistant-manner"
                data-take="manner"
                value={m}
                checked={talk === m}
                onChange={() => void pick(m)}
              />
              {t(`talk.${m}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="af-example">{t(`talk.example.${talk}`)}</p>
      <p id="assistant-note" className={refused ? "af-note is-bad" : "af-note"} role="status">
        {note ?? (state === "saved" ? common("saved") : "")}
      </p>
    </form>
  );
}

export function AssistantCard({ name, manner }: { name: string; manner: Manner }) {
  const t = useTranslations("settings.assistant");
  return (
    <SheetCard title={t("title")}>
      <AssistantForm name={name} manner={manner} />
    </SheetCard>
  );
}
