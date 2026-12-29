// Words that stand for an answer of their own (TASKS-TEDI 41 and 44):
// "free", "none yet" and "zero" are the figure 0, and "not sure" is the
// person saying they don't know. Two different answers, and neither is ever
// read as the other (rule 5): a zero is a fact, a "not sure" is a gap, and
// "n/a" is neither.
//
// Every language's words are accepted whatever the screen's language, since
// people type in their own. Pure: no model is asked for what a list can say.

/** Lower case, no accents, plain spaces, nothing around it: how the lists and the typed words meet. */
export function plainWords(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘ʼ`´]/g, "'")
    .replace(/[“”„«»"]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:!¡…。，！、-]+|[\s.,;:!…。，！、-]+$/g, "");
}

const list = (...words: string[]): ReadonlySet<string> => new Set(words.map(plainWords));

/** Nothing, or no charge. */
const ZERO = list(
  ...["0", "zero", "none", "nothing", "nil", "free", "for free", "free of charge"],
  ...["no cost", "no charge", "nothing at all", "none at all", "not any", "not a single one"],
  ...["not yet"],
  ...["null", "keine", "keiner", "keines", "keinen", "kein einziger", "keine einzige", "nichts"],
  ...["kein", "keins", "noch nicht", "noch gar nicht"],
  ...["gar nichts", "gar keine", "kostenlos", "kostenfrei", "gratis", "umsonst"],
  ...["cero", "ninguno", "ninguna", "ningún", "nada", "gratuito", "gratuita", "sin coste"],
  ...["todavía no", "aún no"],
  ...["zéro", "aucun", "aucune", "rien", "rien du tout", "gratuit", "gratuite", "néant"],
  ...["pas encore"],
  ...["nulla", "zéró", "semmi", "semennyi", "nincs", "nincsen", "egy sem", "egyik sem"],
  ...["egy se", "egyik se", "egy sincs", "nincsenek", "még nem"],
  ...["ingyen", "ingyenes", "ingyenesen", "díjmentes", "térítésmentes"],
  ...["ноль", "нуль", "ноля", "нет", "ничего", "нисколько", "ни одного", "ни одной"],
  ...["бесплатно", "бесплатный", "бесплатная"],
  ...["零", "〇", "无", "没", "没有", "一个都没有", "免费", "不要钱", "不收费"],
);

/** The person saying they don't know: the status "unknown", never a figure. */
const UNKNOWN = list(
  ...["not sure", "i'm not sure", "im not sure", "i am not sure", "unsure", "not certain"],
  ...["i don't know", "i dont know", "i do not know", "don't know", "dont know", "idk", "dunno"],
  ...["no idea", "i have no idea", "unknown", "can't say"],
  ...["nicht sicher", "ich bin nicht sicher", "bin nicht sicher", "ich bin mir nicht sicher"],
  ...["bin mir nicht sicher", "unsicher", "weiß nicht", "weiß ich nicht", "ich weiß nicht"],
  ...["ich weiß es nicht", "weiss nicht", "weiss ich nicht", "ich weiss nicht"],
  ...["ich weiss es nicht", "keine ahnung", "unbekannt"],
  ...["no lo sé", "no sé", "no estoy seguro", "no estoy segura", "no lo tengo claro", "ni idea"],
  ...["no tengo ni idea", "desconocido"],
  ...["je ne sais pas", "je sais pas", "sais pas", "pas sûr", "pas sûre", "je ne suis pas sûr"],
  ...["je ne suis pas sûre", "je suis pas sûr", "pas certain", "aucune idée", "inconnu"],
  ...["nem tudom", "nem biztos", "nem vagyok biztos benne", "nem vagyok benne biztos"],
  ...["nem vagyok biztos", "nem tudom biztosan", "fogalmam sincs", "nem tudni", "nem ismert"],
  ...["не знаю", "я не знаю", "точно не знаю", "не уверен", "не уверена", "затрудняюсь ответить"],
  ...["понятия не имею", "без понятия", "неизвестно"],
  ...["不知道", "我不知道", "不确定", "我不确定", "不清楚", "我不清楚", "不太清楚"],
);

/** The question doesn't apply: neither a figure nor a "not sure", and never worth a call. */
const NOT_APPLICABLE = list(
  ...["n/a", "n.a", "na", "not applicable", "doesn't apply", "does not apply", "not relevant"],
  ...["entfällt", "nicht zutreffend", "trifft nicht zu", "nicht relevant", "k.a", "k. a"],
  ...["keine angabe", "no aplica", "no procede", "no corresponde"],
  ...["sans objet", "non applicable", "s/o", "s.o", "ne s'applique pas", "non concerné"],
  ...["nem alkalmazható", "nem értelmezhető", "nem vonatkozik rám", "nem vonatkozik ránk"],
  ...["nem releváns", "nem érvényes", "не применимо", "неприменимо", "не относится"],
  ...["не касается", "н/п", "н/д", "不适用", "不相关"],
);

/** Nobody, or none of them: what "None" says on a list that offers it (TASKS-TEDI 153). */
const NOBODY = list(
  ...["none", "nobody", "no one", "no-one", "noone", "nobody at all", "no one at all", "not any"],
  ...["i have none", "i don't have any", "we have none", "we don't have any", "from nobody"],
  ...["from no one", "niemand", "keine", "keiner", "keinen", "bei niemandem", "von niemandem"],
  ...["ich habe keine", "wir haben keine", "nadie", "a nadie", "de nadie", "ninguno", "ninguna"],
  ...["no tengo", "no tengo ninguno", "personne", "à personne", "de personne", "aucun", "aucune"],
  ...["je n'en ai pas", "senki", "senki sem", "senkitől", "senkitől sem", "nincs", "nincsen"],
  ...["nincsenek", "nincs ilyen", "nincs senki", "никто", "никого", "ни у кого", "таких нет"],
  ...["нет", "никого нет", "没有", "没有人", "没人", "无", "一个都没有"],
);

/** The person asking Lex to find it out: the hand-over, not an answer (TASKS-TEDI 101). */
const LOOK_IT_UP = list(
  ...[
    "check it yourself",
    "check it",
    "check yourself",
    "check it for me",
    "you check",
    "you check it",
  ],
  ...["look it up", "look it up yourself", "look it up for me", "you look it up", "look for it"],
  ...["find it", "find it yourself", "find it out", "find out yourself", "you find it", "find out"],
  ...["nézzen utána", "nézzen utána maga", "nézz utána", "nézd meg", "nézze meg", "keresse meg"],
  ...["keresd meg", "nézzen utána ön"],
  ...["nachsehen lassen", "sehen sie nach", "sehen sie selbst nach", "schauen sie nach"],
  ...[
    "schauen sie selbst nach",
    "sieh nach",
    "schau nach",
    "schau selbst nach",
    "finden sie es heraus",
  ],
  ...["que lo busque", "búsquelo", "búsquelo usted", "búscalo", "búscalo tú", "compruébelo"],
  ...["compruébelo usted", "mírelo usted", "averígüelo"],
  ...["laisser chercher", "cherchez", "cherchez-le", "cherchez vous-même", "cherche", "cherche-le"],
  ...["vérifiez vous-même", "vérifiez-le vous-même", "trouvez-le", "regardez vous-même"],
  ...["пусть поищет", "поищите", "поищите сами", "поищи", "поищи сам", "проверьте сами"],
  ...["проверь сам", "посмотрите сами", "посмотри сам", "найдите сами", "найди сам"],
  ...[
    "让去查",
    "你去查",
    "你查",
    "你查一下",
    "你自己查",
    "你自己去查",
    "您查一下",
    "您去查",
    "您自己查",
  ],
  ...["帮我查", "帮我查一下", "去查", "查一下"],
);

/** "yet", "so far", "for now": said around either, and changing neither. */
const FOR_NOW = [
  ...["yet", "so far", "for now", "right now", "at the moment", "currently", "as of now", "still"],
  ...["as yet", "just yet", "noch", "bisher", "bislang", "derzeit", "zurzeit", "aktuell"],
  ...["im moment", "momentan", "todavía", "aún", "por ahora", "de momento", "por el momento"],
  ...["hasta ahora", "actualmente", "encore", "pour l'instant", "pour le moment", "jusqu'ici"],
  ...["actuellement", "à ce jour", "még", "egyelőre", "jelenleg", "eddig", "most", "még mindig"],
  ...["пока", "пока что", "ещё", "пока ещё", "сейчас", "на данный момент"],
].map(plainWords);
const FOR_NOW_ZH = ["目前", "暂时", "现在", "还", "暂", "尚"];

/** Pure: the words without any "yet" or "for now" at either end. */
function withoutForNow(words: string): string {
  let s = words;
  for (;;) {
    const before = s;
    for (const w of FOR_NOW) {
      if (s.startsWith(`${w} `)) s = plainWords(s.slice(w.length));
      if (s.endsWith(` ${w}`)) s = plainWords(s.slice(0, -w.length));
    }
    for (const w of FOR_NOW_ZH) {
      if (s.length > w.length && s.startsWith(w)) s = plainWords(s.slice(w.length));
    }
    if (s === before) return s;
  }
}

const says = (raw: string, set: ReadonlySet<string>): boolean => {
  const words = plainWords(raw);
  return set.has(words) || set.has(withoutForNow(words));
};

/** Pure: "free", "none yet", "még nincs": the figure 0. "Not sure" and "n/a" never are. */
export const saysZero = (raw: string): boolean => says(raw, ZERO);

/** Pure: "not sure", "I don't know", "nem tudom": the person doesn't know. */
export const saysUnknown = (raw: string): boolean => says(raw, UNKNOWN);

/** Pure: "nobody", "none yet", "senkitől": there is nobody to put on the list. */
export const saysNobody = (raw: string): boolean => says(raw, NOBODY);

/** "Lex", "can you", "please": said around the asking, and changing nothing in it. */
const ASKING =
  /^(?:(?:can|could|would) you|please|bitte|por favor|s'il vous plait|kerem|пожалуиста|请)\s*|[\s,]*(?:please|bitte|por favor|s'il vous plait|kerem|пожалуиста)$/gu;

/** Pure: "look it up yourself", "Nézzen utána Lex": Lex is asked to find it. */
export function saysLookItUp(raw: string): boolean {
  const words = plainWords(raw);
  const bare = plainWords(words.replace(/(^|[^\p{L}])lex(?![\p{L}\p{N}])/gu, "$1"));
  return [bare, bare.replace(ASKING, "")].some((said) =>
    [said, said.replace(/\s+(?=\p{Script=Han})/gu, "")].some((s) => LOOK_IT_UP.has(plainWords(s))),
  );
}

/** Pure: "n/a", "entfällt", "nem értelmezhető": the question doesn't apply, which is no figure. */
export const saysNotApplicable = (raw: string): boolean => says(raw, NOT_APPLICABLE);
