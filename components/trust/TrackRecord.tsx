// "Lex's forecasts" on /history — idea 54 (I-54.4). SYB grading its own
// forecasts in public, beside the record that grades its proposals. The
// view arrives in words from the server (lib/forecasts/view); this only
// lays it out.
//
// Said plainly on 2026-11-28 (the canvas design the owner approved, then
// made calmer at the owner's word): a slim column beside the record, on the
// desk. One line on how a forecast is checked, a thin bar, the counts in
// words, then only the forecasts already checked, each in three short
// lines; the ones still waiting and every basis fold away. A miss gets the
// same weight as a hit: the word is the content.

import { useTranslations } from "next-intl";
import type { TrackView, TrackWord } from "../../lib/forecasts/view";

const BAR: readonly { word: TrackWord; cls: string }[] = [
  { word: "inside", cls: "in" },
  { word: "above", cls: "off" },
  { word: "below", cls: "off" },
  { word: "cant_tell", cls: "cant" },
  { word: "waiting", cls: "wait" },
];

export function TrackRecord({ track }: { track: TrackView }) {
  const t = useTranslations("history.plain.forecasts");
  const why = useTranslations("history.track");
  const checked = track.entries.filter((e) => e.word !== "waiting");
  const waiting = track.entries.filter((e) => e.word === "waiting");
  const backdated = track.entries.find((e) => e.backdated)?.backdated ?? null;
  const total = BAR.reduce((s, b) => s + track[b.word], 0);
  return (
    <aside className="hi-fc" aria-labelledby="hi-fc-title">
      <h2 id="hi-fc-title">{t("title")}</h2>
      <p className="hi-fc-lead">{t("lead")}</p>
      {total > 0 && (
        <>
          <div className="hi-fc-bar" aria-hidden="true">
            {BAR.map((b) =>
              track[b.word] > 0 ? (
                <span key={b.word} className={b.cls} style={{ flexGrow: track[b.word] }} />
              ) : null,
            )}
          </div>
          <p className="hi-fc-legend">
            {t("legend", {
              inside: track.inside,
              off: track.above + track.below,
              cant: track.cant_tell,
              waiting: track.waiting,
            })}
          </p>
        </>
      )}
      {checked.length > 0 && (
        <ul className="hi-fc-list">
          {checked.map((e) => (
            <li key={e.id}>
              <p className="hi-fc-head">
                <span>{e.kind_label}</span>
                <span className={`hi-fc-word ${e.word}`}>{t(`word.${e.word}`)}</span>
              </p>
              <p className="hi-fc-line">{`${e.said_on} · ${e.range}`}</p>
              <p className="hi-fc-line">{e.happened}</p>
              <details className="hi-fc-why">
                <summary>{t("why")}</summary>
                <p>{e.claim}</p>
                <p>{e.basis}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <details className="hi-fc-waiting">
          <summary>{t("waiting", { count: waiting.length })}</summary>
          <ul>
            {waiting.map((e) => (
              <li key={e.id}>
                <p className="hi-fc-line">{e.claim}</p>
                <p className="hi-fc-sub">{`${e.said_on} · ${e.range}`}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      {track.older_line && <p className="hi-fc-note">{track.older_line}</p>}
      {backdated && <p className="hi-fc-note">{backdated}</p>}
      {track.kinds.length > 0 && (
        <details className="hi-fc-waiting">
          <summary>{t("how")}</summary>
          <ul>
            {track.kinds.map((k) => (
              <li key={k.kind}>
                <p className="hi-fc-sub">{k.sentence}</p>
              </li>
            ))}
          </ul>
          <p className="hi-fc-sub">{why("foot")}</p>
          <p className="hi-fc-sub">{why("cantTell")}</p>
        </details>
      )}
    </aside>
  );
}
