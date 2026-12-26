// Whether a written answer says a thing is used, or only names it (TASKS-TEDI
// item 26): "Nincs Instagramunk, csak Facebook" names two and uses one. Pure,
// no model. It reads clause by clause, in the app's seven languages, for words
// that deny, end or only plan something. The answer decides whether the person
// is reminded to connect it, so a doubtful name is left out: a missing
// reminder costs nothing, a wrong one says something they did not.

/** One letter form for comparing: small, no accents ("nélkül", typed "nelkul"). */
const fold = (s: string): string =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’`´]/g, "'").toLowerCase();

/** Whole words, in any alphabet; a trailing * takes any ending. */
const anyOf = (...lists: string[]): string =>
  `(?<![\\p{L}\\p{N}])(?:${lists
    .flatMap((l) => l.split(","))
    .map((w) => fold(w.trim()).replace(/\*$/, "\\p{L}*"))
    .join("|")})(?![\\p{L}\\p{N}])`;

/** Not used, no longer used, or not yet. */
const DENIED = new RegExp(
  [
    anyOf(
      "no, not, none, never, neither, nor, nothing, nobody, cannot, without, instead of",
      "dont, doesnt, didnt, havent, hasnt, isnt, arent, wasnt, cant, wont",
      "left, stopped, quit, closed, cancelled, canceled, deleted, dropped, abandoned",
      "used to, we used, i used, had, was, were, formerly, previously, in the past, last year, until",
      "moved from, switched from, migrated from, moved off, moved away",
      "planning, plan to, want, would like, soon",
    ),
    anyOf(
      "nem, nincs, nincsen*, sincs, sincsen*, sem, semmi*, soha, nélkül, helyett",
      "volt, voltak, régen, korábban, azelőtt, tavaly, használtu*, használtam",
      "megszűn*, megszünt*, abbahagy*, töröl*, bezár*, lemond*, leáll*, átáll*, átvált*, áttér*, elhagy*, otthagy*",
      "tervez*, szeretné*, majd, hamarosan, fogunk, fogok",
    ),
    anyOf(
      "nicht, nichts, kein, keine, keinen, keiner, keines, nie, niemals, ohne, weder, statt, anstatt",
      "früher, ehemals, war, waren, hatte, hatten, bis",
      "gekündigt, gelöscht, geschlossen, verlassen, aufgehört, aufgegeben, eingestellt, gewechselt, umgestiegen",
      "geplant, planen, bald, möchte, möchten, wollen",
    ),
    anyOf(
      "ni, nunca, ningún, ninguna, ninguno, nada, sin, tampoco, en lugar de, en vez de",
      "antes, teníamos, tenía, usábamos, usaba, hasta",
      "dejamos, dejé, dejado, cerramos, cerré, cerrado, cancelamos, cancelado, borramos, borrado, cambiamos",
      "queremos, quiero, planeamos, pronto",
    ),
    anyOf(
      "ne, pas, non, ni, jamais, aucun, aucune, rien, sans, au lieu de",
      "avant, avions, avait, avais, utilisions, utilisais, jusqu",
      "quitté, arrêté, fermé, supprimé, résilié, abandonné",
      "voulons, voudrais, voudrions, prévu, prévoyons, bientôt",
    ),
    anyOf(
      "не, нет, нету, ни, никогда, никак*, без, ничего, вместо",
      "раньше, прежде, был, была, было, были, бывш*",
      "ушли, ушёл, ушла, перестал*, закрыл*, удалил*, отказал*, отключил*, перешл*",
      "планиру*, хотим, хочу, скоро",
    ),
    // "don't", "n'avons"; "se" only where it is the Hungarian "nor", not the Spanish "se".
    "n't(?![\\p{L}])",
    "(?<![\\p{L}])n'(?=\\p{L})",
    "(?<![\\p{L}])se(?=\\s*$|\\s+(?:az?\\s+)?(?:insta|face|fb|tik|shop|stripe|google))",
    // Chinese has no spaces between words.
    "没|沒|不|无|無|未|停用|停止|关闭|關閉|注销|退出|放弃|离开|以前|之前|曾经|原来|换成|改用|打算|计划|准备|将来",
  ].join("|"),
  "u",
);

/** "Nothing else", "not only": a denial of something other than what is named. */
const NOT_A_DENIAL = new RegExp(
  `${anyOf(
    "nothing else, no others, no other, none other",
    "semmi más, más nincs, nincs más, más nem, más semmi",
    "sonst nichts, nichts weiter, sonst keine, nichts anderes",
    "nada más, ninguna más, ninguno más, ninguna otra, ningún otro",
    "rien d'autre, aucun autre, aucune autre, pas d'autre, pas d'autres",
    "больше ничего, ничего больше, других нет, ничего другого",
  )}|没有其他的?|没有别的`,
  "gu",
);

/** A word the next name is set against the denial with: "but", "only". */
const ONLY = `${anyOf(
  "but, however, only, just",
  "hanem, viszont, csak, csupán, kizárólag",
  "aber, sondern, nur, jedoch",
  "pero, sino, solo, solamente, únicamente",
  "mais, seulement, uniquement, juste",
  "но, зато, только, лишь",
)}|(?<=[,;]\\s*)(?:de|а)(?=\\s)|但是?|只有?|仅|而是`;
const PARTS = new RegExp(`(${ONLY})|[,;，、；()（）]|\\s[-–—]\\s`, "gu");

/** Said to be there: "Instagram nincs, Facebook van". */
const HELD = new RegExp(
  `${anyOf("yes, have, igen, van, vannak, ja, haben, si, tenemos, oui, avons, да, есть")}|有`,
  "u",
);
/** An account of theirs: a handle or an address. What it says is a name, not a denial. */
const ACCOUNT = /@[\p{L}\p{N}._-]+|(?:https?:\/\/)?(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?:\/\S*)?/gu;

/** Pure: which of `keys` a written answer says are in use, by `names`, which finds one in a clause. */
export function saidInUse<K>(
  said: string,
  keys: readonly K[],
  names: (clause: string, key: K) => boolean,
): K[] {
  const used = new Set<K>();
  const denied = new Set<K>();
  // A full stop ends a sentence only before a space: "facebook.com" is one word.
  for (const sentence of said.split(/[\n!?。！？]|\.(?=\s|$)/u)) {
    const plain = sentence.normalize("NFC");
    // The clauses, each knowing whether "but" or "only" came just before it.
    const clauses: { text: string; only: boolean }[] = [];
    let from = 0;
    let only = false;
    for (const m of folded(plain).matchAll(PARTS)) {
      clauses.push({ text: plain.slice(from, m.index), only });
      only = m[1] !== undefined;
      from = m.index + m[0].length;
    }
    clauses.push({ text: plain.slice(from), only });

    let denying = false;
    const before = new Set<K>();
    for (const [i, c] of clauses.entries()) {
      const named = keys.filter((k) => names(c.text, k));
      const words = folded(c.text).replace(NOT_A_DENIAL, " ");
      const own = words.replace(ACCOUNT, " ");
      const denies = DENIED.test(own);
      // "No Instagram, TikTok or Facebook" denies all three, up to a word that turns it.
      if (denies) denying = true;
      else if (c.only || own !== words || HELD.test(own)) denying = false;
      for (const k of named) {
        (denying ? denied : used).add(k);
        before.add(k);
      }
      // "Shopify and Stripe, we stopped using both": it names nothing, so it speaks of those.
      if (denies && named.length === 0 && clauses[i + 1]?.only !== true) {
        for (const k of before) denied.add(k);
      }
    }
  }
  return keys.filter((k) => used.has(k) && !denied.has(k));
}

/** Folded letter by letter, so a place in it is the same place in the text. */
function folded(s: string): string {
  return [...s].map((c) => fold(c).padEnd(c.length, " ").slice(0, c.length)).join("");
}
