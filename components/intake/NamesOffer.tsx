"use client";

// The names read from an answer in the person's own words (TASKS-TEDI 153),
// each with a box to tick: nothing goes on their list that they didn't.

import "../../app/names-offer.css";
import { useIntakeWords } from "./words";

export function NamesOffer({
  names,
  ticked,
  disabled,
  onTick,
}: {
  names: readonly string[];
  ticked: readonly string[];
  disabled: boolean;
  onTick: (ticked: string[]) => void;
}) {
  const { tr } = useIntakeWords();
  return (
    <fieldset className="nm" disabled={disabled}>
      <legend role="status">{tr("inWords.names")}</legend>
      {names.map((name) => (
        <label key={name}>
          <input
            type="checkbox"
            checked={ticked.includes(name)}
            onChange={(e) =>
              onTick(e.target.checked ? [...ticked, name] : ticked.filter((n) => n !== name))
            }
          />
          {name}
        </label>
      ))}
    </fieldset>
  );
}
