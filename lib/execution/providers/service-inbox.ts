// Answering comments and messages through the posting service — TASKS-TEDI 190.
//
// Registered with its capability (TASKS-TEDI 189, part A) so the registry, the
// ladder and the gate already know it. Until the answering itself is built, it
// refuses every op before anything is claimed or sent.

import { SERVICE_PROVIDER } from "../posting-service-route";
import type { ExecutionProvider } from "./fixture";

const NOT_BUILT = "ScaleX can't answer there yet. Nothing was sent.";

export const serviceInboxExecutor: ExecutionProvider = {
  id: "service_inbox",
  external: true,
  /** The owner's yes to answering was given with the platform's own sign-in. */
  consentFrom(_op, params) {
    const p = params["platform"];
    return p === "instagram" || p === "facebook" || p === "tiktok"
      ? SERVICE_PROVIDER[p]
      : "service_inbox";
  },
  async preflight() {
    return { code: "refused", message: NOT_BUILT };
  },
  async captureUndo() {
    return null;
  },
  async execute() {
    throw Object.assign(new Error(NOT_BUILT), { retryable: false });
  },
  async undo() {
    throw Object.assign(new Error(NOT_BUILT), { retryable: false });
  },
};
