// The owner's taste before it reaches an image or video provider: a line the
// likeness and brand screen turns away ("like a Nike ad") costs itself,
// never the whole clip. The finished prompt is still screened as before.

import { screenPrompt } from "../content/generate/guard";
import type { OwnerStyle, StyleLines } from "./rules";

export function screenedStyle(style: OwnerStyle, brands: readonly string[]): OwnerStyle {
  const fine = (t: string) => screenPrompt(t, brands).ok;
  return {
    ...style,
    lines: Object.fromEntries(Object.entries(style.lines).filter(([, t]) => fine(t))) as StyleLines,
    never_show: style.never_show.filter(fine),
  };
}
