// TASKS-MARKETING G-3: a chosen file is taken only when it is a Google key file.

import { describe, expect, it } from "vitest";
import { isGoogleKeyFile } from "./key-file";

const key = {
  type: "service_account",
  client_email: "reader@example.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\nnot-a-real-key\n-----END PRIVATE KEY-----\n",
};

describe("a Google key file", () => {
  it("is taken as Google writes it", () => {
    expect(isGoogleKeyFile(JSON.stringify(key, null, 2))).toBe(true);
  });

  it("is refused when it is another file", () => {
    for (const text of ["", "not a file", "null", "[]", "{}", '"service_account"']) {
      expect(isGoogleKeyFile(text), text).toBe(false);
    }
    // The other .json Google Cloud hands out: a sign-in client's, not a key.
    expect(isGoogleKeyFile(JSON.stringify({ web: { client_id: "x" } }))).toBe(false);
  });

  it("is refused when a part the connection needs is missing", () => {
    expect(isGoogleKeyFile(JSON.stringify({ ...key, type: "authorized_user" }))).toBe(false);
    expect(isGoogleKeyFile(JSON.stringify({ ...key, client_email: "someone@example.com" }))).toBe(
      false,
    );
    expect(isGoogleKeyFile(JSON.stringify({ ...key, private_key: undefined }))).toBe(false);
    expect(isGoogleKeyFile(JSON.stringify({ ...key, private_key: "gone" }))).toBe(false);
  });
});
