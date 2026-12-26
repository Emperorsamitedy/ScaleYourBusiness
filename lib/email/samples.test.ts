// TASKS-TEDI 67: npm run email:samples writes the samples on a machine with no
// .env. The words of ScaleX's own emails are pure, so the script reaches no
// database and asks for no key.

import { expect, it, vi } from "vitest";

vi.mock("../../db", () => {
  throw new Error("the samples reached the database");
});

it("the samples are written without a database or a key", async () => {
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("CONNECTOR_KEY", undefined);
  vi.stubEnv("RESEND_API_KEY", undefined);
  try {
    const { emailSamples, indexPage } = await import("../../scripts/email-samples");
    expect(indexPage([await emailSamples("en")])).toContain("Welcome to ScaleX");
  } finally {
    vi.unstubAllEnvs();
  }
}, 60_000);
