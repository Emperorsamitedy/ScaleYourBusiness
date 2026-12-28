// What can go wrong in one-button connecting. No message here holds a token,
// a code or a platform's own text: a platform's answer can repeat what was sent.

import { ProviderError } from "../provider";
import type { OneButtonReason } from "./platforms";

/** A press that ends without a connection, by the code the screen says. */
export class OneButtonError extends Error {
  readonly reason: OneButtonReason;
  constructor(reason: OneButtonReason) {
    super(`one-button connect: ${reason}`);
    this.name = "OneButtonError";
    this.reason = reason;
  }
}

/** The platform says the owner's permission is over: only signing in again helps, so nothing is retried. */
export class AccessEndedError extends ProviderError {
  constructor(provider: string) {
    super(`${provider}: the permission you gave ScaleX has ended. Connect it again and sign in`);
    this.name = "AccessEndedError";
  }
}
