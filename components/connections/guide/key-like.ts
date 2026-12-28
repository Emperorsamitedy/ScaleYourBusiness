// What looks like a real key: none may stand in a guide's words (TASKS-MARKETING G-1).

const KEY_PREFIX =
  /^(?:(?:sk|rk|pk|ck|cs|whsec|shpat|shpss|shpca)_|EAA|AIza|ya29|sq0)[A-Za-z0-9_.-]{8,}$/;

/** A run of letters and figures nobody would type by hand, or a known key's opening. */
export function looksLikeKey(text: string): boolean {
  const t = text.trim();
  if (KEY_PREFIX.test(t)) return true;
  return /^[A-Za-z0-9_\-+/=]{24,}$/.test(t) && /[0-9]/.test(t) && /[A-Za-z]/.test(t);
}
