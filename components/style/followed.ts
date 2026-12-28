// The one line under a draft: what it did with the owner's confirmed taste.
// Made here from what the draft's provenance holds (codes and the owner's own
// words), so it reads in the reader's language and says only what is so.

import type { Tr } from "../../lib/i18n/tr";
import type { StyleFollowed } from "../../lib/style/rules";
import { STYLE_LINES } from "../../lib/style/rules";

export function followedWords(style: StyleFollowed | null | undefined, tr: Tr): string | null {
  if (!style) return null;
  const list = (items: readonly string[]) => items.map((w) => tr("quoted", { word: w })).join(", ");
  const lines = STYLE_LINES.filter((k) => style.lines[k]).map((k) => tr(`short.${k}`));
  const parts = [
    lines.length > 0
      ? tr("followed.lines", { lines: lines.join(", ") })
      : style.said.length > 0
        ? null
        : tr("followed.none"),
    style.said.length > 0 ? tr("followed.said", { words: list(style.said) }) : null,
    style.still.length > 0 ? tr("followed.still", { words: list(style.still) }) : null,
  ];
  return parts.filter((p): p is string => p !== null).join(" ");
}
