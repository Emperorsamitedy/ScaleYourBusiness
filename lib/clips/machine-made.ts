// Whether a file says that AI made it. Looked at wherever a business's own
// clip or picture comes in (TASKS-TEDI 194, and the cutting room on /content),
// because the label of the finished video depends on it. A file that says
// nothing proves nothing: then it is the person's word.

import { promises as fs } from "node:fs";
import { mediaDisclosureLabel } from "../content/disclosure";

const MARKS: readonly string[] = [
  // The mark every maker puts on a picture or clip a machine made (IPTC), however it is packed.
  "rainedAlgorithmicMedia",
  // Our own.
  ...(["edited_ai", "generated_image", "generated_video"] as const).map((origin) =>
    mediaDisclosureLabel("video", origin),
  ),
];

export function saysMachineMade(bytes: Buffer): boolean {
  return MARKS.some((mark) => bytes.includes(mark, 0, "latin1"));
}

const PIECE = 4 * 1024 * 1024;
/** Carried over from one piece to the next, so a mark on the border is whole in one of them. */
const CARRY = Math.max(...MARKS.map((mark) => mark.length)) - 1;

/** The same for a file on disk, read through piece by piece: a mark can sit anywhere in it. */
export async function fileSaysMachineMade(file: string): Promise<boolean> {
  const handle = await fs.open(/* turbopackIgnore: true */ file, "r");
  try {
    const b = Buffer.alloc(CARRY + PIECE);
    for (let kept = 0; ;) {
      const { bytesRead } = await handle.read(b, kept, PIECE);
      if (bytesRead === 0) return false;
      const end = kept + bytesRead;
      if (saysMachineMade(b.subarray(0, end))) return true;
      kept = Math.min(CARRY, end);
      b.copy(b, 0, end - kept, end);
    }
  } finally {
    await handle.close();
  }
}
