"use client";

// "Edit your own clips": a new video in the clip editor, and the open ones
// (/api/clips). A project nobody opens for 30 days lets its clips go, and the
// list says so beforehand with the day; the edit itself is kept.

import { useEffect, useState } from "react";
import { KEEP_DAYS } from "../../lib/clips/rules";
import { openEditor } from "../clips/open-editor";
import { SheetCard } from "../sheet/PageHead";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { dayText } from "./studio-view";

export interface OwnProject {
  id: string;
  title: string;
  updated_at: string;
  seconds: number;
  poster: string | null;
  clips_until: string | null;
  clips_gone: boolean;
}

const SOON_DAYS = 7;

/** Pure: what a project's line says about its clips, and whether it is urgent. */
export function clipsNote(
  p: Pick<OwnProject, "clips_until" | "clips_gone">,
  now: number,
): { key: "gone" | "soon" | "until"; day?: string } | null {
  if (p.clips_gone) return { key: "gone" };
  if (!p.clips_until) return null;
  const soon = Date.parse(p.clips_until) - now < SOON_DAYS * 86_400_000;
  return { key: soon ? "soon" : "until", day: p.clips_until };
}

export function OwnClips() {
  const { tr, locale } = useTr("studio");
  const [projects, setProjects] = useState<OwnProject[] | null>(null);
  const [opening, setOpening] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let here = true;
    void fetch("/api/clips", { cache: "no-store" })
      .then(async (res) => {
        const j = (await res.json()) as { projects?: OwnProject[]; error?: string };
        if (!here) return;
        if (res.ok && j.projects) setProjects(j.projects);
        else setError(j.error ?? tr("editor.failed"));
      })
      .catch(() => here && setError(tr("editor.failed")));
    return () => {
      here = false;
    };
    // Read once, when the screen opens.
  }, []);

  const start = async () => {
    setOpening(true);
    setError(null);
    const why = await openEditor({}, tr);
    if (why) {
      setError(why);
      setOpening(false);
    }
  };
  const remove = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/clips/${id}`, { method: "DELETE" });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok && res.status !== 404) return setError(j.error ?? tr("editor.failed"));
      setProjects((all) => all?.filter((p) => p.id !== id) ?? null);
    } catch {
      setError(tr("editor.failed"));
    } finally {
      setAsking(null);
    }
  };

  return (
    <SheetCard id="own-clips" title={tr("clips.title")}>
      <div className="st-make">
        <button type="button" className="act" disabled={opening} onClick={() => void start()}>
          {opening ? tr("editor.opening") : tr("clips.new")}
        </button>
        <span className="st-note">{tr("clips.what")}</span>
      </div>
      {error && (
        <p className="st-error" role="alert">
          {error}
        </p>
      )}
      {projects && projects.length > 0 && (
        <ul className="st-clips">
          {projects.map((p) => {
            const name = p.title || tr("clips.unnamed");
            const note = clipsNote(p, Date.now());
            return (
              <li key={p.id}>
                {/* A document of its own: a plain link, never the app's router. */}
                <a className="st-clip" href={`/studio/editor/${p.id}`}>
                  <span className="st-clip-pic">
                    {p.poster && <img src={p.poster} alt="" loading="lazy" />}
                  </span>
                  <span>
                    <b>{name}</b>
                    <span className="st-src">
                      {tr("clips.line", {
                        seconds: num(p.seconds, p.seconds < 10 ? 1 : 0, locale),
                        day: dayText(p.updated_at, locale),
                      })}
                    </span>
                    {note && (
                      <span className={note.key === "until" ? "st-src" : "st-error st-clip-note"}>
                        {tr(`clips.note.${note.key}`, {
                          day: note.day ? dayText(note.day, locale) : "",
                          days: KEEP_DAYS,
                        })}
                      </span>
                    )}
                  </span>
                </a>
                {asking === p.id ? (
                  <span
                    className="st-clip-ask"
                    role="group"
                    aria-label={tr("clips.sure", { name })}
                  >
                    <span>{tr("clips.sure", { name })}</span>
                    <button type="button" className="st-link" onClick={() => void remove(p.id)}>
                      {tr("clips.yes")}
                    </button>
                    <button
                      type="button"
                      className="st-link"
                      autoFocus
                      onClick={() => setAsking(null)}
                    >
                      {tr("clips.no")}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="st-link"
                    aria-label={tr("clips.deleteOf", { name })}
                    onClick={() => setAsking(p.id)}
                  >
                    {tr("clips.delete")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SheetCard>
  );
}
