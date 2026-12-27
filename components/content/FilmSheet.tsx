"use client";

// What to film, in the order it is filmed (D110): the first second and the
// line on screen, the shots with their seconds, what to say, and the ask at the
// end. Rows and rules only. The shots are the ones the owner approved; the rest
// is the brief's (lib/content/film.ts), and a part that is missing is left out.

import type { FilmSheetData } from "../../lib/content/film";
import { shotWords } from "../../lib/content/shown-words";
import { Fold } from "../sheet/Fold";
import { num } from "../sheet/num";
import { useTr } from "../sheet/useTr";

export function FilmSheet({ film }: { film: FilmSheetData }) {
  const { tr, locale } = useTr("content.film");
  const stored = useTr("content.stored").tr;
  const { opening } = film;
  return (
    <div className="ct-film">
      {opening && (
        <section>
          <h3 className="cs-label">{tr("first")}</h3>
          <p className="ct-film-first">{opening.first_frame}</p>
          <p className="ct-film-line">{tr("onScreen", { text: opening.on_screen_text })}</p>
        </section>
      )}
      <section>
        <h3 className="cs-label">{tr("shots")}</h3>
        <ol>
          {film.shots.map((s) => (
            <li key={s.order}>
              <span className="ct-film-n">{num(s.order, 0, locale)}.</span>
              <div>
                {shotWords(s.shot, stored)}
                {s.why && (
                  <Fold label="why">
                    <p>{shotWords(s.why, stored)}</p>
                  </Fold>
                )}
              </div>
              {s.seconds !== undefined && (
                <span className="ct-film-s">
                  {tr("seconds", {
                    n: num(s.seconds, Number.isInteger(s.seconds) ? 0 : 1, locale),
                  })}
                </span>
              )}
            </li>
          ))}
        </ol>
        {film.bridge && <p className="ct-film-line">{tr("turn", { bridge: film.bridge })}</p>}
      </section>
      {film.script && (
        <section>
          <h3 className="cs-label">
            {film.seconds === null
              ? tr("say")
              : tr("sayFor", { seconds: num(film.seconds, 0, locale) })}
          </h3>
          <p className="ct-film-say">{film.script}</p>
        </section>
      )}
      {opening && (
        <section>
          <h3 className="cs-label">{tr("ask")}</h3>
          <p className="ct-film-first">{opening.cta}</p>
        </section>
      )}
    </div>
  );
}
