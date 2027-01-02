// A refusal of the clip editor: a code the routes say in the reader's language
// (messages/*.json, clipWords.error.<code>), never a sentence written here.

export type ClipErrorCode =
  | "business"
  | "changedMeanwhile"
  | "daily"
  | "document"
  | "documentSize"
  | "expired"
  | "fileGone"
  | "fileInUse"
  | "fileLimit"
  | "fileSize"
  | "fileUnknown"
  | "finishBusy"
  | "finishLength"
  | "finishNotVideo"
  | "finishSide"
  | "finishSize"
  | "itemGone"
  | "itemTaken"
  | "lexAll"
  | "lexBroke"
  | "lexBusy"
  | "lexDeclined"
  | "lexLong"
  | "lexMonth"
  | "lexOff"
  | "lexOver"
  | "lexPlan"
  | "lexProject"
  | "lexRequest"
  | "lexTurns"
  | "noUploads"
  | "notArrived"
  | "notGranted"
  | "notReady"
  | "projectGone"
  | "projectLimit"
  | "request"
  | "storeFull"
  | "throughScaleX"
  | "type"
  | "versionGone";

export class ClipError extends Error {
  constructor(
    readonly code: ClipErrorCode,
    readonly status: number,
    /** Numbers the sentence carries. */
    readonly params: Record<string, number> = {},
    /** Answered beside the sentence, for the page to act on. */
    readonly more: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = "ClipError";
  }
}

/** Why a file failed, or is waiting: kept on its row, said as clipWords.file.<note>. */
export const FILE_NOTES = [
  "unreadable",
  "tooLong",
  "tooShort",
  "tooWide",
  "noPicture",
  "noSound",
  "codec",
  "stopped",
  "waiting",
] as const;
export type FileNote = (typeof FILE_NOTES)[number];

/** A file that can't be read, however often it is tried. */
export class UnreadableFile extends Error {
  constructor(readonly note: FileNote) {
    super(note);
    this.name = "UnreadableFile";
  }
}
