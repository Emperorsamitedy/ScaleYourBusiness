// Reading a business's segment from its current facts (the multi-market
// spec Part C). Kept apart from ./segment.ts so the derivation stays pure.

import { enumCode } from "../core/enum-value";
import { isOwnersKind, kindFor, nearestKey, readNearestNote, wordsFor } from "../core/own-words";
import { isOwnersAnswer } from "../core/source-ref";
import { ownersFacts, readChoices } from "../profile/choices";
import type { SegmentResult } from "./segment";
import { deriveSegment } from "./segment";

const FORM = "legal.entity_type";
const TEAM = "identity.team_size";
const BAND = "identity.size_band";

function count(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v !== null && typeof v === "object" && typeof (v as { value?: unknown }).value === "number") {
    return (v as { value: number }).value;
  }
  return null;
}

export async function segmentOf(profileId: string): Promise<SegmentResult> {
  const rows = await readChoices(profileId, [FORM, TEAM, BAND]);
  const facts = ownersFacts(rows);
  const form = rows.get(FORM);
  const team = rows.get(TEAM);
  const words = wordsFor(FORM, facts);
  const near = readNearestNote(rows.get(nearestKey(FORM))?.note);
  // A size in own words decides nothing here until they say which one it is.
  const band = kindFor(BAND, facts);
  return deriveSegment({
    legal_form: isOwnersAnswer(form) ? enumCode(form.value) : null,
    legal_words:
      words === null
        ? null
        : {
            words,
            kind: kindFor(FORM, facts),
            none_near: near?.says === "none" && near.words === words,
          },
    team_size: isOwnersAnswer(team) ? count(team.value) : null,
    size_band: isOwnersKind(band) ? band.code : null,
  });
}
