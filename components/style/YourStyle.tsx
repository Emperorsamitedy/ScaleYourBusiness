"use client";

// "Your style" (TASKS-TEDI 124): the one place an owner says how their posts,
// videos, ads and emails should look and sound. Three steps on one card:
// their own words, the short lines read from them (theirs to change), and
// the yes that puts them into every brief. Nothing is used before that yes,
// and what the interview already knows about tone is shown, not asked again.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { num } from "../sheet/num";
import { Fold } from "../sheet/Fold";
import { SheetCard } from "../sheet/PageHead";
import { useTr } from "../sheet/useTr";
import { FILES_API, sendFile, takeBack } from "../intake/send-file";
import type { StyleLine, StyleLines } from "../../lib/style/rules";
import { NEVER_SHOW, STYLE_LIMITS, STYLE_LINES } from "../../lib/style/rules";
import type { UploadMode } from "../../lib/uploads/kinds";
import "../../app/style.css";

export interface StyleOnFile {
  id: string;
  own_words: string;
  lines: StyleLines;
  say: string[];
  never_say: string[];
  never_show: string[];
  links: string[];
  picture_ids: string[];
  since: string | null;
}
export interface StyleView {
  draft: StyleOnFile | null;
  confirmed: StyleOnFile | null;
  already_said: string[];
  pictures: { id: string; name: string }[];
  upload_mode: UploadMode;
  how?: "read" | "limit" | "failed" | "nothing_to_read";
  unread?: { links: string[]; pictures: string[] };
}
export type StyleStep = "rest" | "write" | "check";

const EXAMPLES = ["calm", "bold", "maker"] as const;
const CODES = ["empty", "too_long", "link", "never_and_say", "nothing", "no_draft", "sign_in"];
const PICTURE_TYPES = ".jpg,.jpeg,.png,.webp,.gif";

interface Form {
  own_words: string;
  say: string;
  never_say: string;
  never_show: string[];
  other: string;
  links: string;
  picture_ids: string[];
}
const isTicked = (s: string) => (NEVER_SHOW as readonly string[]).includes(s);
const formOf = (s: StyleOnFile | null): Form => ({
  own_words: s?.own_words ?? "",
  say: s?.say.join(", ") ?? "",
  never_say: s?.never_say.join(", ") ?? "",
  never_show: s?.never_show.filter(isTicked) ?? [],
  other: s?.never_show.filter((n) => !isTicked(n)).join(", ") ?? "",
  links: s?.links.join("\n") ?? "",
  picture_ids: s?.picture_ids ?? [],
});
const split = (s: string) =>
  s
    .split(/[,;、，\n]/)
    .map((w) => w.trim())
    .filter((w) => w !== "");

export function StyleCard({ first, start }: { first: StyleView; start?: StyleStep }) {
  const { tr, locale } = useTr("style");
  const id = useId();
  const [view, setView] = useState(first);
  const [step, setStep] = useState<StyleStep>(start ?? (first.draft ? "check" : "rest"));
  const [form, setForm] = useState<Form>(() => formOf(first.draft ?? first.confirmed));
  const [lines, setLines] = useState<StyleLines>(first.draft?.lines ?? {});
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badLine, setBadLine] = useState<StyleLine | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const used = [...form.own_words].length;
  const optional =
    form.say + form.never_say + form.other + form.links !== "" ||
    form.never_show.length + form.picture_ids.length > 0;

  const go = (next: StyleStep) => {
    setStep(next);
    setError(null);
    setBadLine(null);
    setStopping(false);
    requestAnimationFrame(() => top.current?.focus());
  };

  const post = async (body: Record<string, unknown>): Promise<StyleView | null> => {
    setBusy(true);
    setError(null);
    setBadLine(null);
    try {
      const res = await fetch("/api/style", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const answer = (await res.json().catch(() => ({}))) as StyleView & {
        code?: string;
        line?: StyleLine;
        error?: string;
      };
      if (!res.ok) {
        if (answer.line) setBadLine(answer.line);
        else
          setError(
            answer.error ??
              tr(`error.${CODES.includes(answer.code ?? "") ? answer.code : "failed"}`),
          );
        return null;
      }
      setView(answer);
      return answer;
    } catch {
      setError(tr("error.failed"));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const read = async () => {
    const next = await post({
      action: "read",
      style: {
        own_words: form.own_words,
        say: split(form.say),
        never_say: split(form.never_say),
        never_show: [...form.never_show, ...split(form.other)],
        links: form.links.split(/\s+/).filter((l) => l !== ""),
        picture_ids: form.picture_ids,
      },
    });
    if (!next?.draft) return;
    setLines(next.draft.lines);
    go("check");
  };
  const confirm = async () => {
    if (await post({ action: "confirm", draft_id: view.draft?.id, lines })) go("rest");
  };
  const stop = async () => {
    if (await post({ action: "stop" })) {
      setForm(formOf(null));
      go("rest");
    }
  };

  const addPictures = async (files: FileList | null) => {
    if (!files) return;
    setSending(true);
    setError(null);
    for (const file of Array.from(files).slice(
      0,
      STYLE_LIMITS.pictures - form.picture_ids.length,
    )) {
      try {
        const saved = await sendFile({
          file,
          mode: view.upload_mode,
          signal: new AbortController().signal,
          onId: () => undefined,
          on: () => undefined,
        });
        if (!saved) continue;
        setView((v) => ({
          ...v,
          pictures: [...v.pictures, { id: saved.id, name: saved.name }],
        }));
        setMine((m) => [...m, saved.id]);
        setForm((f) => ({ ...f, picture_ids: [...f.picture_ids, saved.id] }));
      } catch {
        setError(tr("error.picture", { name: file.name }));
      }
    }
    setSending(false);
  };
  const dropPicture = (pid: string) => {
    setForm((f) => ({ ...f, picture_ids: f.picture_ids.filter((p) => p !== pid) }));
    // Sent from this card just now: taken back whole. One given earlier stays where it was given.
    if (mine.includes(pid)) void takeBack(pid);
  };

  const canUpload = view.upload_mode === "blob" || view.upload_mode === "direct";
  const lineName = (k: StyleLine) => tr(`line.${k}`);
  const now = view.confirmed;

  const problem = error && (
    <p className="ys-bad" role="alert">
      {error}
    </p>
  );
  const pictures = (ids: readonly string[], drop?: (id: string) => void) => (
    <ul className="ys-pics">
      {ids.map((pid) => {
        const name = view.pictures.find((p) => p.id === pid)?.name ?? tr("write.picture");
        return (
          <li key={pid}>
            <img src={`${FILES_API}/${pid}`} alt={name} />
            {drop && (
              <button type="button" className="prop-btn quiet" onClick={() => drop(pid)}>
                {tr("write.remove")}
                <span className="sr-only"> {name}</span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );

  if (step === "write") {
    return (
      <SheetCard id="style" title={tr("title")} className="ys">
        <div ref={top} tabIndex={-1} className="ys-in">
          <div className="ys-q">
            <label htmlFor={`${id}w`}>{tr("write.ask")}</label>
            <textarea
              id={`${id}w`}
              className="field"
              rows={4}
              value={form.own_words}
              aria-describedby={`${id}n`}
              onChange={(e) => setForm({ ...form, own_words: e.target.value })}
            />
            <p id={`${id}n`} className={`ys-count${used > STYLE_LIMITS.own_words ? " over" : ""}`}>
              {num(used, 0, locale)} / {num(STYLE_LIMITS.own_words, 0, locale)}
            </p>
          </div>
          {view.already_said.length > 0 && (
            <p className="ys-known">
              {tr("write.already", {
                words: view.already_said.map((w) => tr("quoted", { word: w })).join(", "),
              })}
            </p>
          )}
          <div className="ys-examples">
            <p>{tr("write.examples")}</p>
            <ul>
              {EXAMPLES.map((e) => (
                <li key={e}>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, own_words: tr(`example.${e}`) })}
                  >
                    {tr(`example.${e}`)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <Fold label={tr("write.more")} open={optional} className="ys-more">
            <div className="ys-grid">
              <div className="ys-q">
                <label htmlFor={`${id}s`}>{tr("write.say")}</label>
                <input
                  id={`${id}s`}
                  className="field"
                  value={form.say}
                  placeholder={tr("write.comma")}
                  onChange={(e) => setForm({ ...form, say: e.target.value })}
                />
              </div>
              <div className="ys-q">
                <label htmlFor={`${id}v`}>{tr("write.neverSay")}</label>
                <input
                  id={`${id}v`}
                  className="field"
                  value={form.never_say}
                  placeholder={tr("write.comma")}
                  onChange={(e) => setForm({ ...form, never_say: e.target.value })}
                />
              </div>
            </div>
            <fieldset className="ys-never">
              <legend>{tr("write.neverShow")}</legend>
              <div className="ys-ticks">
                {NEVER_SHOW.map((n) => (
                  <label key={n}>
                    <input
                      type="checkbox"
                      checked={form.never_show.includes(n)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          never_show: e.target.checked
                            ? [...form.never_show, n]
                            : form.never_show.filter((x) => x !== n),
                        })
                      }
                    />
                    {tr(`never.${n}`)}
                  </label>
                ))}
              </div>
              <input
                className="field"
                aria-label={tr("write.neverOther")}
                placeholder={tr("write.neverOther")}
                value={form.other}
                onChange={(e) => setForm({ ...form, other: e.target.value })}
              />
            </fieldset>
            <div className="ys-q">
              <label htmlFor={`${id}l`}>{tr("write.links")}</label>
              <textarea
                id={`${id}l`}
                className="field ys-links"
                rows={2}
                value={form.links}
                placeholder={tr("write.linksHint", { count: STYLE_LIMITS.links })}
                onChange={(e) => setForm({ ...form, links: e.target.value })}
              />
            </div>
            {(canUpload || form.picture_ids.length > 0) && (
              <div className="ys-q">
                <p className="ys-name">{tr("write.pictures")}</p>
                {form.picture_ids.length > 0 && pictures(form.picture_ids, dropPicture)}
                {canUpload && form.picture_ids.length < STYLE_LIMITS.pictures && (
                  <>
                    <input
                      ref={picker}
                      type="file"
                      accept={PICTURE_TYPES}
                      multiple
                      hidden
                      onChange={(e) => {
                        void addPictures(e.target.files);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="prop-btn"
                      disabled={sending}
                      onClick={() => picker.current?.click()}
                    >
                      {tr(sending ? "write.sending" : "write.addPicture")}
                    </button>
                  </>
                )}
              </div>
            )}
          </Fold>
          {problem}
          <div className="ys-acts">
            <button
              type="button"
              className="next"
              disabled={busy || sending || used > STYLE_LIMITS.own_words}
              onClick={() => void read()}
            >
              {tr(busy ? "write.reading" : "write.go")}
            </button>
            <button
              type="button"
              className="prop-btn quiet"
              disabled={busy}
              onClick={() => {
                setForm(formOf(view.draft ?? view.confirmed));
                go(view.draft ? "check" : "rest");
              }}
            >
              {tr("write.cancel")}
            </button>
          </div>
        </div>
      </SheetCard>
    );
  }

  if (step === "check" && view.draft) {
    const unread = (view.unread?.links.length ?? 0) + (view.unread?.pictures.length ?? 0);
    return (
      <SheetCard id="style" title={tr("title")} className="ys" meta={tr("check.meta")}>
        <div ref={top} tabIndex={-1} className="ys-in">
          <p className="ys-lead">
            {tr(view.how && view.how !== "read" ? `check.${view.how}` : "check.lead")}
            {unread > 0 && ` ${tr("check.unread", { count: unread })}`}
          </p>
          <div className="ys-lines">
            {STYLE_LINES.map((k) => (
              <div key={k} className="ys-line">
                <label htmlFor={`${id}${k}`}>{lineName(k)}</label>
                <input
                  id={`${id}${k}`}
                  className="field"
                  maxLength={STYLE_LIMITS.line}
                  value={lines[k] ?? ""}
                  placeholder={tr("check.open")}
                  aria-invalid={badLine === k}
                  aria-describedby={badLine === k ? `${id}bad` : undefined}
                  onChange={(e) => setLines({ ...lines, [k]: e.target.value })}
                />
                {badLine === k && (
                  <p id={`${id}bad`} className="ys-bad" role="alert">
                    {tr("error.line")}
                  </p>
                )}
              </div>
            ))}
          </div>
          <Words s={view.draft} />
          {problem}
          <div className="ys-acts">
            <button type="button" className="next" disabled={busy} onClick={() => void confirm()}>
              {tr("check.use")}
            </button>
            <button
              type="button"
              className="prop-btn quiet"
              disabled={busy}
              onClick={() => {
                setForm(formOf(view.draft));
                go("write");
              }}
            >
              {tr("check.back")}
            </button>
          </div>
        </div>
      </SheetCard>
    );
  }

  // With nothing on file it stands under the line that says what it is for; else beside the title.
  const describe = (
    <button
      type="button"
      className={now ? "prop-btn quiet" : "prop-btn"}
      onClick={() => {
        setForm(formOf(now));
        go("write");
      }}
    >
      {tr(now ? "rest.change" : "rest.start")}
    </button>
  );
  return (
    <SheetCard id="style" title={tr("title")} className="ys" meta={now ? describe : undefined}>
      <div ref={top} tabIndex={-1} className="ys-in">
        {now ? (
          <>
            <dl className="ys-read">
              {STYLE_LINES.filter((k) => now.lines[k]).map((k) => (
                <div key={k}>
                  <dt>{lineName(k)}</dt>
                  <dd>{now.lines[k]}</dd>
                </div>
              ))}
            </dl>
            <Words s={now} />
            {now.picture_ids.length > 0 && pictures(now.picture_ids)}
            {stopping ? (
              <div className="ys-acts">
                <p>{tr("rest.stopAsk")}</p>
                <button
                  type="button"
                  className="prop-btn"
                  disabled={busy}
                  onClick={() => void stop()}
                >
                  {tr("rest.stopYes")}
                </button>
                <button
                  type="button"
                  className="prop-btn quiet"
                  disabled={busy}
                  onClick={() => setStopping(false)}
                >
                  {tr("rest.keep")}
                </button>
              </div>
            ) : (
              <p className="ys-foot">
                {tr("rest.used")}{" "}
                <button type="button" className="prop-btn quiet" onClick={() => setStopping(true)}>
                  {tr("rest.stop")}
                </button>
              </p>
            )}
          </>
        ) : (
          <div className="ys-start">
            <p className="ys-lead">{tr("rest.none")}</p>
            {describe}
          </div>
        )}
        {problem}
      </div>
    </SheetCard>
  );
}

/** The word lists and what is never shown, as they stand. */
function Words({ s }: { s: StyleOnFile }) {
  const { tr } = useTr("style");
  const rows = [
    ["write.say", s.say],
    ["write.neverSay", s.never_say],
    ["write.neverShow", s.never_show.map((n) => (isTicked(n) ? tr(`never.${n}`) : n))],
  ] as const;
  const full = rows.filter(([, items]) => items.length > 0);
  if (full.length === 0) return null;
  return (
    <dl className="ys-read ys-words">
      {full.map(([name, items]) => (
        <div key={name}>
          <dt>{tr(name)}</dt>
          <dd>{items.join(", ")}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The card, once it has read what is on file. Nothing shows until then, or when it can't be read. */
export function YourStyle() {
  const [first, setFirst] = useState<StyleView | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/style", { cache: "no-store" });
      if (res.ok) setFirst((await res.json()) as StyleView);
    } catch {
      // The rest of the page works without it.
    }
  }, []);
  useEffect(() => void load(), [load]);
  // Opened from the studio's link: the card arrives after the page did.
  useEffect(() => {
    if (first && window.location.hash === "#style") {
      document.getElementById("style")?.scrollIntoView({ block: "start" });
    }
  }, [first]);
  return first ? <StyleCard first={first} /> : null;
}
