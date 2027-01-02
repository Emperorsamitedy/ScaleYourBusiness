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

/** The same for a file on disk: the mark sits in a box at either end of it. */
export async function fileSaysMachineMade(file: string): Promise<boolean> {
  const handle = await fs.open(/* turbopackIgnore: true */ file, "r");
  try {
    const { size } = await handle.stat();
    const look = Math.min(size, 4 * 1024 * 1024);
    const b = Buffer.alloc(look);
    for (const at of [0, size - look]) {
      await handle.read(b, 0, look, at);
      if (saysMachineMade(b)) return true;
    }
    return false;
  } finally {
    await handle.close();
  }
}
