// How the on-screen line is laid out before it is burned in (D110): inside the
// frame at both sides, and finished within the top third of it, where the
// platforms' own buttons and captions are not. Pure arithmetic over estimated
// letter widths, checked against rendered frames in edit.test.ts.
//
// The caption renderer (libass) wraps at spaces. Chinese has none, so its lines
// are broken here, between words and after a comma where one is near.

/** The renderer's own page: sizes and margins below are in these units. */
const PAGE = { w: 384, h: 288 } as const;
/** The renderer's own side margin, both sides. */
const SIDE = 10;
/** From the top: below the platform's own top bar. */
export const CAPTION_TOP = 40;
const LARGEST = 16;
const SMALLEST = 9;
/** Of the font size: how wide one character is, on the wide side of what a bold sans draws. */
const HAN_WIDTH = 0.76;
const LETTER_WIDTH = 0.52;
/** Of the font size: from one line to the next. */
const LINE = 1.02;

const HAN = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u;
/** Never at the start of a line. */
const CLOSING = /^[\p{Pe}\p{Pf}，。、；：！？…,.;:!?]+$/u;
const OPENING = /^[\p{Ps}\p{Pi}]+$/u;
const PAUSE = /[，。、；：！？…,.;:!?]$/u;

const widthOf = (text: string) =>
  [...text].reduce((sum, c) => sum + (HAN.test(c) ? HAN_WIDTH : LETTER_WIDTH), 0);

/** Pure: how many lines a renderer that wraps at spaces needs. */
function wrappedLines(text: string, max: number): number {
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/)) {
    const w = widthOf(word);
    if (used > 0 && used + LETTER_WIDTH + w > max) {
      lines += 1;
      used = w;
    } else used += (used > 0 ? LETTER_WIDTH : 0) + w;
  }
  return lines;
}

/** Pure: Chinese broken into the fewest lines that fit, of about one length. */
function hanLines(text: string, max: number): string[] {
  const pieces: string[] = [];
  let open = "";
  for (const { segment } of new Intl.Segmenter("zh", { granularity: "word" }).segment(text)) {
    if (OPENING.test(segment)) open += segment;
    else if (CLOSING.test(segment) && pieces.length > 0 && !open)
      pieces.push(pieces.pop()! + segment);
    else {
      pieces.push(open + segment);
      open = "";
    }
  }
  if (open) pieces.push(open);
  const total = widthOf(text);
  const even = total / Math.ceil(total / max);
  // Best way to lay out the first n pieces: fewest lines, then the most even ones.
  const best: { cost: number; lines: string[] }[] = [{ cost: 0, lines: [] }];
  for (let n = 1; n <= pieces.length; n += 1) {
    for (let from = n - 1; from >= 0; from -= 1) {
      const line = pieces.slice(from, n).join("").trim();
      const w = widthOf(line);
      if (w > max && from < n - 1) break;
      const pause = n === pieces.length || PAUSE.test(line) ? 0 : 10;
      const cost = best[from]!.cost + 100 + (w - even) ** 2 + pause;
      const so_far = best[n];
      if (!so_far || cost < so_far.cost) best[n] = { cost, lines: [...best[from]!.lines, line] };
    }
  }
  return best[pieces.length]!.lines;
}

/** Pure: the line as it is burned in, and the font size it needs in this frame. */
export function layCaption(
  caption: string,
  frame: { w: number; h: number },
): { text: string; size: number } {
  const text = caption.replace(/\s+/g, " ").trim();
  const chinese = /\p{Script=Han}/u.test(text);
  // The page is stretched to the frame each way, and letters are sized by its height.
  const across = ((PAGE.w - 2 * SIDE) / PAGE.w) * frame.w * (PAGE.h / frame.h);
  for (let size = LARGEST; ; size -= 1) {
    const max = across / size;
    const lines = chinese ? hanLines(text, max) : [text];
    const count = chinese ? lines.length : wrappedLines(text, max);
    if (size === SMALLEST || CAPTION_TOP + count * size * LINE <= PAGE.h / 3)
      return { text: lines.join("\n"), size };
  }
}
