// "Lex's forecasts" on /history — idea 54 (I-54.4). SYB grading its own
// forecasts in public, beside the record that grades its proposals. The
// view arrives in words from the server (lib/forecasts/view); this only
// lays it out.
//
// Said plainly on 2026-11-28 (the canvas design the owner approved, then
// made calmer at the owner's word), and a card of its own since 2026-12-27
// (specs/screen-criteria-v1.md): a thin bar, the counts in words, then the
// forecasts already checked, each with what was said and the word it earned;
// what happened, every basis, the ones still waiting and how forecasts are
// checked fold away.
// A miss gets the same weight as a hit: the word is the content.

import { useTranslations } from "next-intl";
import { Fold } from "../sheet/Fold";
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
    <aside className="cs hi-fc" aria-labelledby="hi-fc-title">
      <h2 id="hi-fc-title">{t("title")}</h2>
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
              <Fold label="why">
                <p>{e.happened}</p>
                <p>{e.claim}</p>
                <p>{e.basis}</p>
              </Fold>
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <Fold label={t("waiting", { count: waiting.length })} className="hi-fc-waiting">
          <ul>
            {waiting.map((e) => (
              <li key={e.id}>
                <p className="hi-fc-line">{e.claim}</p>
                <p className="hi-fc-sub">{`${e.said_on} · ${e.range}`}</p>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <Fold>
        <p>{t("lead")}</p>
        {track.kinds.map((k) => (
          <p key={k.kind}>{k.sentence}</p>
        ))}
        {track.older_line && <p>{track.older_line}</p>}
        {backdated && <p>{backdated}</p>}
        <p>{why("foot")}</p>
        <p>{why("cantTell")}</p>
      </Fold>
    </aside>
  );
}
