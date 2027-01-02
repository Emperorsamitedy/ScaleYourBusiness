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
  if (typeof text === "number" || /^\d+\.\d+$/.test(text)) return pointed(text);
  let s = String(text ?? "");
  if (!s) return "";
  if (WORDS[s] !== undefined) s = WORDS[s];
  else if (!values.length && /\d/.test(s)) {
    const key = wordKey(s);
    if (WORDS[key] !== undefined) {
      values = s.match(NUMBERS).map(pointed);
      s = WORDS[key];
    }
  }
  s = s.replace(MEANT, "");
  return values.length ? s.replace(/\{(\d)\}/g, (_, n) => said(values[n - 1])) : s;
}
/** A number as it is, with the decimal mark of the language: 29.97 is 29,97 in Hungarian. */
const pointed = (v) => String(v).replace(".", POINT),
  said = (v) => (typeof v === "number" ? pointed(v) : (v ?? "")),
  POINT = new Intl.NumberFormat(PAGE.locale).format(1.5).replace(/\d/g, "");
const NUMBERS = /\d+(?:\.\d+)?/g,
  MEANT = /\|(quality|mixing|profile|key|sound|video)$/;
/** The key of a text that has numbers in it: "Words 2" is "Words {1}". */
const wordKey = (s) => {
  let n = 0;
  return s.replace(NUMBERS, () => `{${++n}}`);
};
/** How words are compared in a search: small letters, without their accents, so "hatter" finds "háttér". */
const foldText = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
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
