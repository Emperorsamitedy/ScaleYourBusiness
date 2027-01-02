// How long what people write on Instagram, Facebook and TikTok is kept
// (TASKS-TEDI 190, design B7; the owner may still change these). One place:
// the hourly check deletes by them, and /privacy says them. Days.
export const SOCIAL_KEEP = {
  /** A finished conversation, and a finished comment. */
  messages: 180,
  comments: 90,
  /** What needed no answer. */
  set_aside: 30,
  /** That an event came: no words, no names. */
  events: 90,
  /** Comments and messages of an account that was disconnected. Its own posts and figures stay. */
  disconnected: 30,
} as const;
