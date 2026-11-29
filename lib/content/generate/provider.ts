// The media-generation seam — P3-53 (Session K, "real first, AI fallback").
//
// ONE interface every generation provider implements, so the rest of SYB
// never knows which one is on. Today there are three implementations: the
// FAKE (./fake — tests and development, refused in production), an
// empty, clearly marked adapter SLOT (./vendor), and — P6-03, the owner's
// choice on 2026-11-08 — HIGGSFIELD (./higgsfield), video only, three
// candidates per brief. MEDIA_PROVIDER still defaults to off.
//
// What every provider must honour, whatever it is:
//   - it is handed FIXED_INSTRUCTION with every request (no real person's
//     likeness, no brand's logo or wordmark, no text posing as a real
//     photo) — the deterministic screen (./guard) has already refused the
//     prompts that ask for those, and this is the second line
//   - it states its price before it runs (estimate) and its charge after
//     (cost), in integer minor units with a currency (rule 1). A failed
//     attempt that was still charged says so (ProviderError.cost)
//   - it returns bytes and a content type, nothing else: labelling the
//     file as generated (./label) and placing it on an item happen after,
//     in SYB's own code, so no provider can skip them

import type { Money } from "../../core/money";

export type GeneratedMedia = "image" | "video";

/** A short clip: long enough for a Reel (3 s minimum), short enough to stay cheap. */
export const GENERATED_CLIP_SECONDS = 5;

/**
 * Sent with every request, verbatim. The guard refuses prompts that ask for
 * these; this tells the provider not to volunteer them either.
 */
export const FIXED_INSTRUCTION = [
  "Make original imagery for a small business's own social media post.",
  "Do not depict any real, identifiable person: no celebrity, public figure, customer or staff member, and no one's likeness or voice.",
  "Do not show any brand's logo, wordmark, trademark, packaging design or mascot, including the business's competitors.",
  "Do not add text that claims the image is a real photograph or real footage.",
  "No sexual, violent or hateful content.",
].join(" ");

export interface GenerationRequest {
  media: GeneratedMedia;
  /** What to make — built from the item and the brief, shown to the owner on the proposal. */
  prompt: string;
  /** FIXED_INSTRUCTION, always. */
  instruction: string;
  /** Video: 9:16 (Reels). Image: 4:5 (the feed's tallest). */
  aspect: "9:16" | "4:5";
  /** Video only. */
  seconds?: number;
  account_id: string;
  /**
   * P6-03: the same key for a resubmission of the same attempt, so a
   * provider that honours one (Higgsfield's Idempotency-Key) never charges
   * twice for a request that timed out on the way back.
   */
  idempotency_key?: string;
  /**
   * P6-03b: where the provider holds the owner's own photo the clip starts
   * from (its first frame), as `MediaJobs.uploadImage` returned it. The clip
   * then shows the real thing the business sells instead of an invented one.
   */
  image_url?: string;
}

/** A still the clip starts from: the owner's own photo, with no person in it. */
export interface ReferenceImage {
  bytes: Uint8Array;
  content_type: "image/jpeg" | "image/png";
}

export interface GenerationOutput {
  bytes: Uint8Array;
  content_type: "image/jpeg" | "video/mp4";
  /** What this attempt was charged. */
  cost: Money;
  /** The provider's own model name, for provenance. */
  model: string;
  /** P6-03: the provider's id for the job, for support and the record. */
  request_id?: string;
}

export class ProviderError extends Error {
  readonly retryable: boolean;
  /** What a failed attempt was still charged, when the provider charges for failures. */
  readonly cost: Money | null;
  constructor(message: string, opts: { retryable?: boolean; cost?: Money | null } = {}) {
    super(message);
    this.name = "ProviderError";
    this.retryable = opts.retryable ?? false;
    this.cost = opts.cost ?? null;
  }
}

/**
 * P6-03, the owner's decision of 2026-11-09 ("the best solution top
 * businesses are currently doing"): a slow provider is SUBMITTED to and
 * answers at once; a later run asks after the request and collects it.
 * Nothing waits for a clip inside the request that asked for it.
 */
export interface SubmittedJob {
  /** The provider's id for the request. */
  request_id: string;
  /** Where its status is read (on the provider's own host). */
  status_url: string;
  /** Where it is canceled while still queued, when the provider offers it. */
  cancel_url: string | null;
}

/** What one status check said. */
export type JobCheck =
  /** Queued or running, or the check itself didn't answer: ask again later. */
  | { state: "pending"; status: string }
  /** Finished: the file is at `result_url`. The run is billed from here. */
  | { state: "completed"; result_url: string }
  /** Over without a file. `charged` is what it still cost (null = nothing). */
  | { state: "failed"; message: string; retryable: boolean; charged: Money | null };

export interface MediaJobs {
  /** Submit one attempt and return as soon as the provider has accepted it. */
  submit(req: GenerationRequest): Promise<SubmittedJob>;
  /** One status check — never a wait. */
  check(job: SubmittedJob): Promise<JobCheck>;
  /** Download a finished file (unlabelled: ./label stamps it before it is stored). */
  fetchResult(job: SubmittedJob, resultUrl: string): Promise<GenerationOutput>;
  /** Cancel a request still queued: true = accepted, so nothing is billed. */
  cancel(job: SubmittedJob): Promise<boolean>;
  /**
   * P6-03b: hand the provider a still to start clips from, and return where
   * it now holds it (sent back as `GenerationRequest.image_url`). Unbilled.
   * Absent = the provider makes video from words only.
   */
  uploadImage?(image: ReferenceImage): Promise<string>;
}

export interface MediaProvider {
  readonly id: string;
  /** Null when usable; otherwise the owner's sentence for why not. */
  readonly unavailable: string | null;
  /** P6-03: what it can make; absent = both. Asking for anything else is refused before any spend. */
  readonly supports?: readonly GeneratedMedia[];
  /** The price of one attempt, before anything runs. */
  estimate(req: { media: GeneratedMedia; seconds?: number }): Money;
  /** Make it inside this call (the fake, the single-item path). */
  generate?(req: GenerationRequest): Promise<GenerationOutput>;
  /** Submit now, collect later (P6-03: Higgsfield's video candidates). */
  readonly jobs?: MediaJobs;
}
