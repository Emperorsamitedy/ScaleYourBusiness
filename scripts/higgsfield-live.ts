// The first LIVE call to Higgsfield (P6-03, P6-03b): everything else in the
// repo runs against a fake HTTP layer. Run by hand, never by a test or CI.
//
//   npx tsx scripts/higgsfield-live.ts estimate [--photo <file>]
//       Asks Higgsfield what ONE clip would cost (POST /estimate/<endpoint>).
//       Spends nothing. With --photo the photo is uploaded first (unbilled)
//       and the image-to-video price is asked.
//
//   npx tsx scripts/higgsfield-live.ts clip --yes-spend [--photo <file>]
//       Submits exactly ONE 5-second clip, asks after it every 15 s for at
//       most 15 minutes, labels it and saves it under .data/higgsfield-live/.
//       Without --yes-spend it stops before anything is submitted.
//
// It needs HIGGSFIELD_API_KEY and HIGGSFIELD_API_SECRET in .env (the API's
// own prepaid balance; a higgsfield.ai web plan's credits don't pay for it).
// The clip is for looking at only: it is labelled as AI-generated in its
// metadata and its file name, and nothing here publishes anything.
//
// The words come from the same builder the product uses (video-prompt.ts),
// over a short fixed fact sheet for the demo ceramics studio, so what is
// judged by eye is what the product would send.

import "dotenv/config";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { higgsfieldEnv } from "../lib/env";
import { mediaDisclosureLabel } from "../lib/content/disclosure";
import {
  HIGGSFIELD_ORIGIN,
  higgsfieldBody,
  higgsfieldImageModel,
  higgsfieldMediaProvider,
  higgsfieldPrice,
} from "../lib/content/generate/higgsfield";
import { stampVideo, videoLabellingAvailable } from "../lib/content/generate/label";
import type { ReferenceImage } from "../lib/content/generate/provider";
import {
  FIXED_INSTRUCTION,
  GENERATED_CLIP_SECONDS,
  ProviderError,
} from "../lib/content/generate/provider";
import { format } from "../lib/core/money";
import { buildVideoPrompts } from "../lib/content/video-prompt";
import type { VideoFact } from "../lib/content/video-prompt";

const POLL_MS = 15_000;
const MAX_POLLS = 60;

const fact = (key: string, value: string): VideoFact => ({
  key,
  value,
  record_id: "live-check",
  status: "answered",
  source_kind: "owner_input",
  recorded_at: new Date().toISOString(),
});

/** The demo studio (scripts/seed-demo.ts), in the few facts a video rests on. */
const FACTS: VideoFact[] = [
  fact("identity.sells", "Handmade stoneware: mugs, bowls and plates"),
  fact("identity.description", "A small pottery studio that throws and glazes every piece by hand"),
  fact("marketing.brand.desired_feeling", "Calm, warm and made to be used every day"),
];
const HOOK = { hook: "The mug you reach for first, every morning" };

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i > 0 ? (process.argv[i + 1] ?? null) : null;
}

async function readPhoto(file: string): Promise<{ image: ReferenceImage; name: string }> {
  const ext = path.extname(file).toLowerCase();
  const content_type =
    ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : null;
  if (!content_type) throw new Error("the photo must be a .jpg or a .png");
  return {
    image: { bytes: new Uint8Array(await fs.readFile(file)), content_type },
    name: path.basename(file),
  };
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  if (mode !== "estimate" && mode !== "clip") {
    console.log("usage: higgsfield-live.ts estimate|clip [--photo <file>] [--yes-spend]");
    process.exit(2);
  }
  const hf = higgsfieldEnv();
  if (!hf.key) {
    console.log("No key: set HIGGSFIELD_API_KEY and HIGGSFIELD_API_SECRET in .env first.");
    process.exit(2);
  }
  const provider = higgsfieldMediaProvider({
    key: hf.key,
    model: hf.model,
    usd_micros_per_second: hf.usd_micros_per_second,
  });
  const jobs = provider.jobs!;
  const photoFile = arg("--photo");
  const photo = photoFile ? await readPhoto(photoFile) : null;
  const prompts = buildVideoPrompts({
    facts: FACTS,
    hook: HOOK,
    seconds: GENERATED_CLIP_SECONDS,
    photo: photo ? { description: "one of the studio's own pieces" } : null,
  });
  if (!prompts) throw new Error("no prompt could be built");
  const prompt = prompts[0]!;

  let imageUrl: string | undefined;
  if (photo) {
    if (!jobs.uploadImage) throw new Error(`the model ${hf.model} can't start from a photo`);
    imageUrl = await jobs.uploadImage(photo.image);
    console.log(`photo handed over (unbilled): ${photo.name}`);
  }
  const endpoint = imageUrl ? higgsfieldImageModel(hf.model)! : hf.model;
  const request = {
    media: "video" as const,
    prompt,
    instruction: FIXED_INSTRUCTION,
    aspect: "9:16" as const,
    seconds: GENERATED_CLIP_SECONDS,
    account_id: "live-check",
    ...(imageUrl ? { image_url: imageUrl } : {}),
  };
  const budgeted = higgsfieldPrice(hf.usd_micros_per_second, GENERATED_CLIP_SECONDS);
  console.log(`endpoint: ${endpoint}`);
  console.log(`ScaleX budgets one ${GENERATED_CLIP_SECONDS}-second clip at ${format(budgeted)}`);

  // Higgsfield's own price for this exact request. Read, never trusted into a cap.
  const res = await fetch(`${HIGGSFIELD_ORIGIN}/estimate/${endpoint}`, {
    method: "POST",
    headers: {
      authorization: `Key ${hf.key.id}:${hf.key.secret}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(higgsfieldBody(endpoint, request)),
    signal: AbortSignal.timeout(20_000),
  });
  const estimate = await res.text();
  console.log(`Higgsfield's estimate (HTTP ${res.status}): ${estimate.slice(0, 300)}`);
  if (mode === "estimate") return;

  if (!process.argv.includes("--yes-spend")) {
    console.log("Stopped before submitting: add --yes-spend to make ONE clip.");
    return;
  }
  if (!videoLabellingAvailable()) {
    console.log("Stopped: FFmpeg isn't here, so the clip couldn't be labelled.");
    return;
  }
  const job = await jobs.submit({ ...request, idempotency_key: `syb-live-${Date.now()}` });
  console.log(`submitted ONE request: ${job.request_id}`);
  for (let n = 1; n <= MAX_POLLS; n++) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const check = await jobs.check(job);
    if (check.state === "pending") {
      console.log(`  ${n}: ${check.status}`);
      continue;
    }
    if (check.state === "failed") {
      console.log(
        `failed: ${check.message} (charged: ${check.charged ? format(check.charged) : "nothing"})`,
      );
      return;
    }
    const out = await jobs.fetchResult(job, check.result_url);
    const dir = path.join(process.cwd(), ".data", "higgsfield-live");
    await fs.mkdir(dir, { recursive: true });
    const raw = path.join(os.tmpdir(), `syb-live-${job.request_id}.mp4`);
    const file = path.join(dir, `ai-generated-${job.request_id}.mp4`);
    await fs.writeFile(raw, out.bytes);
    await stampVideo(raw, file, mediaDisclosureLabel("video", "generated_video"));
    await fs.rm(raw, { force: true });
    console.log(`saved, labelled: ${file}`);
    console.log(`${out.bytes.byteLength} bytes, ${out.model}, counted as ${format(out.cost)}`);
    return;
  }
  console.log(
    `still running after ${(MAX_POLLS * POLL_MS) / 60_000} minutes: request ${job.request_id} may still be billed`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof ProviderError ? `Higgsfield: ${error.message}` : error);
  process.exit(1);
});
