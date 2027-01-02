// The page's own data, and every word a person reads: T("English words") gives them in the language of the page.
// The English text is the key. words/<locale>.json holds the others, and what is missing there shows in English.
const PAGE = JSON.parse(document.getElementById("data").textContent);
const WORDS = PAGE.words || {};
/** Where the editor's own files are. */
const fileOf = (
  (base) => (name) =>
    new URL(name, base).href
)(document.currentScript.src);
/** A person's own words (a file's name, a kept title) in a place whose texts go through T(): that gives them back as they are. */
const own = (s) => ({ own: String(s ?? "") });
/** T("{1} files, {2} MB", 3, num(1.5, 1)). A text with a number in it ("Words 2") is found under "Words {1}".
    One English word with two meanings has two keys: "Light" is the brightness, "Light|quality" a step of the export. What follows the bar is never shown. */
function T(text, ...values) {
  if (text?.own !== undefined) return text.own;
  let s = String(text ?? "");
  if (!s) return "";
  if (WORDS[s] !== undefined) s = WORDS[s];
  else if (!values.length && /\d/.test(s)) {
    const key = wordKey(s);
    if (WORDS[key] !== undefined) {
      values = s.match(NUMBERS);
      s = WORDS[key];
    }
  }
  s = s.replace(MEANT, "");
  return values.length ? s.replace(/\{(\d)\}/g, (_, n) => values[n - 1] ?? "") : s;
}
const NUMBERS = /\d+(?:\.\d+)?/g,
  MEANT = /\|(quality|mixing|profile)$/;
/** The key of a text that has numbers in it: "Words 2" is "Words {1}". */
const wordKey = (s) => {
  let n = 0;
  return s.replace(NUMBERS, () => `{${++n}}`);
};
/** A number the way this language writes it, without marks between the thousands. */
const num = (
  (made) =>
  (v, digits = 0) => {
    const f = (made[digits] ??= new Intl.NumberFormat(PAGE.locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: false,
    }));
    return f.format(Object.is(v, -0) || Math.abs(v) < 0.5 / 10 ** digits ? 0 : v);
  }
)([]);
const hour = (at) =>
    new Date(at).toLocaleTimeString(PAGE.locale, { hour: "2-digit", minute: "2-digit" }),
  dayOf = (at) => new Date(at).toLocaleDateString(PAGE.locale, { day: "numeric", month: "long" });
