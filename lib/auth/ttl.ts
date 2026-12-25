// How long a sign-in link and a team invite live. On their own, so the emails
// that say so (./email-content) need nothing that reaches the database.

export const LOGIN_TTL_MINUTES = 15;
export const INVITE_TTL_DAYS = 7;
