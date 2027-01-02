#!/usr/bin/env python3
"""
Validates the question bank.

Usage:
    python scripts/lint_bank.py                       # defaults to specs/question-bank-v1.json
    python scripts/lint_bank.py path/to/bank.json
    python scripts/lint_bank.py bank.json --glossary g.json --locales de-DE,fr-FR --require-overlays

Exits 0 when clean, 1 when any issue is found. Safe to run in CI.

Language overlays (L-2 of TASKS-LANGUAGES.md) sit beside the bank as
<bank stem>.<locale>.json (specs/question-bank-v1.de-DE.json) and hold
only words, keyed by the bank's own ids. Every overlay found beside a bank
is linted with it; the default bank must have one for every language in
lib/i18n/locales.ts (--require-overlays says the same for another path).
An overlay of a parked language (PARKED_LOCALES there) is kept and not read.
"""
import itertools
import json
import re
import sys
import collections
from pathlib import Path

DEFAULT = Path("specs/question-bank-v1.json")
DEFAULT_GLOSSARY = Path("specs/glossary-v1.json")
LOCALES_TS = Path("lib/i18n/locales.ts")

# A prompt opening with an auxiliary verb reads as yes/no.
YES_NO_PROMPT = re.compile(
    r"^(do|does|did|is|are|was|were|have|has|had|can|could|will|would|should)\b",
    re.IGNORECASE,
)

# Inputs with no way to express "no". A yes/no prompt on one of these is a
# trap: the owner reads a yes/no question and is handed a number box.
# Found live — "Do you know your gross profit margin?" took a percentage,
# so answering "no" was rejected outright; and "Does the business carry
# debt or financing?" had no way to say "none" short of typing 0.
# text/long_text are excluded: they absorb a written "no" harmlessly.
# multi_select is handled separately — it is fine when it offers a "none".
VALUE_ONLY_INPUTS = {"number", "money", "date", "percent"}
NONE_LIKE = {"none", "none_yet", "no", "nothing", "not_applicable"}


# The "i" beside a question (help_text, TASKS-TEDI 40): two or three short
# sentences that say what is asked, what counts and what doesn't. Every
# question has one; a table's field only where its prompt can be misread, and
# there one sentence can do.
QUESTION_HELP_SENTENCES = (2, 3)
FIELD_HELP_SENTENCES = (1, 3)
# The longest text that is still read rather than skipped. English is the
# shortest of the languages written with letters: the others get a third more.
HELP_MAX = 270
HELP_MAX_OVERLAY = 360


# A dot after one of these ends nothing, unless a capital follows it ("etc. Then").
ABBREVIATION = re.compile(
    r"(?:^|\W)(?:approx|etc|incl|vs|bzw|ca|evtl|ggf|inkl|usw|aprox|ej|máx|mín|núm|env|kb|ill|pl|"
    r"stb|др|пр|руб|тыс|lun|mar|mié|jue|vie|sáb|dom|mer|jeu|ven|sam|dim|\d+)$",
    re.IGNORECASE,
)


def sentence_count(text):
    """How many sentences a text has, in any of the seven languages.

    One ends at . ! ? before a space or the end of the text, or at 。！？
    anywhere. What follows may be a capital, a figure or a small letter
    ("eBay …"). Not ends: a single letter before the dot ("z. B."), a known
    abbreviation or an ordinal before a small letter or a figure ("kb. 40",
    "2. day"), and a mark closing a quotation inside a sentence that goes on.
    """
    count = 0
    for m in re.finditer(r"[.!?…。！？]+(?:[\u00a0\u202f]?[\"'”’»“)）])*", text):
        rest = text[m.end() :]
        if not rest.strip():
            count += 1
            continue
        if m.group()[0] in "。！？":
            # A quoted question ("…吗？") sits inside a sentence that goes on;
            # a quoted statement ends it, unless a comma follows.
            quoted = m.group()[-1] not in "。！？"
            count += not quoted or (m.group()[0] == "。" and rest[0] not in "，、；：。")
            continue
        if m.group()[0] == "." and re.search(r"(?:^|\W)[^\W\d_]$", text[: m.start()]):
            continue
        following = rest.lstrip().lstrip("\"'“„«‘¿¡(\u00a0\u202f")
        if not rest[0].isspace():
            continue
        if not following[:1].isupper():
            quoted = m.group()[-1] not in ".!?…"
            if quoted or m.group()[0] == "…" or ABBREVIATION.search(text[: m.start()]):
                continue
        count += 1
    return count


def english_help(spec):
    """The English words behind an "i", or None when there are none or they aren't {"en": text}."""
    help_text = spec.get("help_text")
    text = help_text.get("en") if isinstance(help_text, dict) else None
    return text if isinstance(text, str) and text.strip() else None


def help_problems(text, prompt, sentences, longest):
    """What is wrong with the words behind an "i", as (kind, detail); prompt: the one it must not open with."""
    problems = []
    low, high = sentences
    n = sentence_count(text)
    if not low <= n <= high:
        problems.append(("help_text_sentences", f"{n} sentences, not {low} to {high}"))
    if len(text) > longest:
        problems.append(("help_text_too_long", f"{len(text)} characters, at most {longest}"))
    if prompt and text.strip().lower().startswith(prompt.strip().lower()):
        problems.append(("help_text_repeats_prompt", text))
    return problems


def load(path: Path):
    if not path.exists():
        print(f"ERROR: bank not found at {path}", file=sys.stderr)
        sys.exit(1)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"ERROR: invalid JSON in {path}: {exc}", file=sys.stderr)
        sys.exit(1)


def cond_fields(cond, acc):
    """Collect every field path referenced anywhere in a condition tree."""
    if not cond:
        return acc
    if "terms" in cond:
        for t in cond["terms"]:
            cond_fields(t, acc)
    elif "term" in cond:
        cond_fields(cond["term"], acc)
    elif "field" in cond:
        acc.append(cond["field"])
    return acc


# Every operator lib/conditions/evaluate.ts reads (data-model-v1.md section 6.2).
CONDITION_OPS = {
    "eq", "neq", "includes", "gt", "gte", "lt", "lte",
    "answered", "unanswered", "unknown", "web_address", "other_without_words", "and", "or", "not",
}

# What an answer's own words are nearest to is kept beside it under this ending (data-model 3.4).
NEAREST = "_nearest"


def cond_nodes(cond):
    """Every node of a condition tree."""
    if not cond:
        return
    yield cond
    for t in cond.get("terms") or ([cond["term"]] if "term" in cond else []):
        yield from cond_nodes(t)


def holds(cond, values):
    """lib/conditions/evaluate.ts on {field: value}; a field that is None has no answer."""
    if cond is None:
        return True
    op = cond["op"]
    if op == "and":
        return all(holds(t, values) for t in cond["terms"])
    if op == "or":
        return any(holds(t, values) for t in cond["terms"])
    if op == "not":
        return not holds(cond["term"], values)
    value = values.get(cond["field"])
    if op == "unanswered":
        return value is None
    if op == "answered":
        return value is not None
    if op == "eq":
        return value is not None and value == cond["value"]
    if op == "neq":
        return value is not None and value != cond["value"]
    if op == "includes":
        return value is not None and cond["value"] in value
    if op == "other_without_words":
        # A code stands for itself here: an "other" in these values never has words.
        return value is not None and (value == "other" or (isinstance(value, list) and "other" in value))
    raise ValueError(op)


def adds_only(cond, upside_down=False):
    """The tests on a nearest in a condition that do more than add: each as the field it reads.

    A nearest is a reading, not the person's answer, so it may bring a question and never take
    one away: it stands in an "or" beside the same test on the answer itself, outside any "not".
    """
    if not cond:
        return []
    op = cond.get("op")
    if op == "not":
        return adds_only(cond["term"], True)
    if "terms" not in cond:
        field = str(cond.get("field", ""))
        return [field] if field.endswith(NEAREST) else []
    wrong = []
    for term in cond["terms"]:
        field = str(term.get("field", ""))
        if not field.endswith(NEAREST):
            wrong += adds_only(term, upside_down)
            continue
        answer = {**term, "field": field.removesuffix(NEAREST)}
        if upside_down or op != "or" or answer not in cond["terms"]:
            wrong.append(field)
    return wrong


def asked_together(a, b, questions, vocabs):
    """
    An answer set under which both questions would be asked, or None.

    Two questions may write one field (a question and its confirmation) only
    when no set of answers asks both. Checked by trying every value of every
    field the two conditions read, including no answer at all.
    """
    writers = {q["writes_to"]: q["input"] for q in questions}
    fields = sorted(set(cond_fields(a, []) + cond_fields(b, [])))
    domains = []
    for field in fields:
        spec = writers.get(field.removesuffix(NEAREST), {})
        codes = vocabs.get(spec.get("vocabulary_id"), [])
        if spec.get("type") == "boolean":
            domain = [None, True, False]
        elif spec.get("type") == "multi_select":
            domain = [None, *[[c] for c in codes], codes]
        else:
            domain = [None, *codes]
        domains.append(domain)
    for combo in itertools.product(*domains):
        values = dict(zip(fields, combo))
        if holds(a, values) and holds(b, values):
            return values
    return None


def lint(bank):
    questions = bank["questions"]
    schemas = bank["entity_schemas"]
    vocabs = bank["vocabularies"]
    issues = collections.defaultdict(list)

    question_ids = {q["id"] for q in questions}
    writers = {q["writes_to"]: q["input"] for q in questions}
    compared = {
        node["field"]
        for q in questions
        for node in cond_nodes(q.get("condition"))
        if isinstance(node.get("value"), str) and node["value"] != "other"
    }
    # Lists that take their own options alone (lib/intake/closed-lists.ts): no words, so nothing near them.
    closed = {"offer_kind"} | {
        spec.get("vocabulary_id")
        for field, spec in writers.items()
        if field in compared and "other" not in (vocabs.get(spec.get("vocabulary_id")) or ["other"])
    }

    # everything a question or entity field can write to
    written = {q["writes_to"] for q in questions}
    for name, schema in schemas.items():
        for f in schema["fields"]:
            written.add(f"{name}.{f['key']}")

    # duplicate ids
    for qid, count in collections.Counter(q["id"] for q in questions).items():
        if count > 1:
            issues["duplicate_question_id"].append(f"{qid} appears {count} times")

    def check_input(spec, label):
        kind = spec.get("type")
        if kind in ("single_select", "multi_select"):
            vid = spec.get("vocabulary_id")
            if not vid:
                issues["select_without_vocabulary"].append(label)
            elif not vid.startswith("__") and vid not in vocabs:
                issues["missing_vocabulary"].append(f"{label} -> {vid}")
        if "nearest" in spec and (
            spec["nearest"] is not True
            or kind not in ("single_select", "multi_select")
            or spec.get("vocabulary_id") not in vocabs
            or spec.get("vocabulary_id") in closed
        ):
            issues["nearest_on_a_list_without_words"].append(label)
        # A choice that also offers what the person typed under another one (bank 1.17.0):
        # both on the same list, or an option of the one would mean nothing to the other.
        if "words_from" in spec:
            other = {q["writes_to"]: q["input"] for q in questions}.get(spec["words_from"], {})
            if (
                kind not in ("single_select", "multi_select")
                or spec.get("vocabulary_id") in closed
                or other.get("type") not in ("single_select", "multi_select")
                or other.get("vocabulary_id") != spec.get("vocabulary_id")
                or other is spec
            ):
                issues["words_from_another_list"].append(f"{label} -> {spec['words_from']}")
        # option_labels: the owner's words for a select's codes ("solo" reads
        # "Just me"). Each key must be a code of the question's own static
        # vocabulary, and each label needs English, or the intake would
        # print a label for an option that cannot be chosen.
        labels = spec.get("option_labels")
        if labels is not None:
            vid = spec.get("vocabulary_id")
            if kind not in ("single_select", "multi_select") or not isinstance(labels, dict):
                issues["option_labels_on_non_select"].append(label)
            elif not vid or vid.startswith("__") or vid not in vocabs:
                issues["option_labels_without_static_vocabulary"].append(label)
            else:
                codes = set(vocabs[vid])
                for code, text in labels.items():
                    if code not in codes:
                        issues["option_label_for_unknown_code"].append(f"{label} -> {code}")
                    elif not isinstance(text, dict) or not str(text.get("en", "")).strip():
                        issues["option_label_missing_english"].append(f"{label} -> {code}")
        if kind == "entity_list":
            es = spec.get("entity_schema")
            if not es:
                issues["entity_list_without_schema"].append(label)
            elif es not in schemas:
                issues["missing_entity_schema"].append(f"{label} -> {es}")
        # "None" is an answer only a list can have (bank 1.14.0, TASKS-TEDI 74):
        # on any other input there is an option or a zero for it.
        if "allow_none" in spec and (kind != "entity_list" or spec["allow_none"] is not True):
            issues["allow_none_on_non_list"].append(label)
        # A list also told in the person's own words (bank 1.16.0, TASKS-TEDI 153): the
        # English is the example under the box. Never a list whose rows are added up: words
        # there would count as its answer while the money they stand for stays unknown.
        if "in_words" in spec:
            if kind != "entity_list":
                issues["in_words_on_non_list"].append(label)
            elif any(
                f["input"].get("type") == "money" and f.get("priority") == "core"
                for f in schemas.get(spec.get("entity_schema"), {}).get("fields", [])
            ):
                issues["in_words_on_a_list_that_is_added_up"].append(label)
            if not isinstance(spec["in_words"], dict) or not str(spec["in_words"].get("en", "")).strip():
                issues["in_words_without_an_example"].append(label)
        # "Suggest one" puts a sentence in a box the person can leave (TASKS-TEDI 75).
        if "suggest" in spec and (kind != "long_text" or spec["suggest"] is not True or spec.get("allow_unknown") is not True):
            issues["suggest_needs_a_box_to_leave"].append(label)
        if "options" in spec:
            check_options(spec["options"], spec, label)
        # How one list asks a field its schema shares with another (5.1 and 5.2).
        if "row_fields" in spec:
            fields = {f["key"]: f for f in schemas.get(spec.get("entity_schema"), {}).get("fields", [])}
            for key, own in spec["row_fields"].items():
                where = f"{label} -> {key}"
                if kind != "entity_list" or key not in fields:
                    issues["row_field_not_in_schema"].append(where)
                    continue
                if not own or set(own) - {"options", "priority", "asked"} or own.get("asked") is True:
                    issues["row_field_says_nothing_known"].append(where)
                if own.get("asked") is False and key == next(iter(fields)):
                    issues["row_field_hides_the_first"].append(where)
                if "options" in own:
                    check_options(own["options"], fields[key]["input"], where)

    def check_options(offered, spec, label):
        """The choices one question offers: codes of its own vocabulary, each once."""
        codes = vocabs.get(spec.get("vocabulary_id"))
        if spec.get("type") not in ("single_select", "multi_select") or codes is None:
            issues["options_without_static_vocabulary"].append(label)
        elif not offered or len(set(offered)) != len(offered) or set(offered) - set(codes):
            issues["options_not_in_vocabulary"].append(f"{label} -> {offered}")

    def check_prompt_matches_input(prompt_en, spec, label):
        """A question phrased as yes/no must be answerable with "no"."""
        if not YES_NO_PROMPT.match(prompt_en.strip()):
            return
        kind = spec.get("type")
        if kind in VALUE_ONLY_INPUTS:
            issues["yes_no_prompt_wants_a_value"].append(f"{label}: {prompt_en}")
        elif kind == "multi_select":
            vid = spec.get("vocabulary_id")
            options = vocabs.get(vid) or []
            codes = {o if isinstance(o, str) else o.get("code") for o in options}
            if not codes & NONE_LIKE:
                issues["yes_no_prompt_multi_select_without_none"].append(
                    f"{label}: {prompt_en}"
                )

    for q in questions:
        for node in cond_nodes(q.get("condition")):
            if node.get("op") not in CONDITION_OPS:
                issues["unknown_condition_operator"].append(f"{q['id']} -> {node.get('op')}")
            field = str(node.get("field", ""))
            if node.get("op") == "other_without_words":
                spec = writers.get(field, {})
                if "other" not in (vocabs.get(spec.get("vocabulary_id")) or []):
                    issues["other_without_words_of_no_other"].append(f"{q['id']} -> {field}")
            if field.endswith(NEAREST) and writers.get(field.removesuffix(NEAREST), {}).get("nearest") is not True:
                issues["nearest_of_no_such_list"].append(f"{q['id']} -> {field}")
        for field in adds_only(q.get("condition")):
            issues["nearest_does_more_than_add"].append(f"{q['id']} -> {field}")

    # A question and its confirmation write one field ("Is money coming in?" and
    # "Money is not coming in yet, correct?"): never both asked, the same kind of
    # answer, and every code the confirmation stores is one the question knows.
    # The question itself comes last: lib/bank/fact-words.ts names the stored
    # fact with the last question that writes it.
    by_field = collections.defaultdict(list)
    for q in questions:
        by_field[q["writes_to"]].append(q)
    for field, same in by_field.items():
        *confirmations, main = same
        for q in confirmations:
            label = f"{q['id']} and {main['id']} -> {field}"
            if q["input"]["type"] != main["input"]["type"]:
                issues["confirmation_stores_another_type"].append(label)
            codes = set(vocabs.get(q["input"].get("vocabulary_id"), []))
            if codes - set(vocabs.get(main["input"].get("vocabulary_id"), [])):
                issues["confirmation_stores_another_code"].append(label)
        for a, b in itertools.combinations(same, 2):
            try:
                both = asked_together(a.get("condition"), b.get("condition"), questions, vocabs)
            except ValueError:
                both = {"condition": "cannot be checked"}
            if both is not None:
                issues["one_field_asked_twice"].append(f"{a['id']} and {b['id']} -> {field}: {both}")

    for q in questions:
        label = q["id"]

        for field in cond_fields(q.get("condition"), []):
            base = field.replace(".length", "")
            if base not in written and not any(
                w.startswith(base) or base.startswith(w) for w in written
            ):
                issues["dangling_condition_reference"].append(f"{label} -> {field}")

        for unlocked in q.get("unlocks", []):
            if unlocked not in question_ids:
                issues["unlocks_missing_question"].append(f"{label} -> {unlocked}")

        check_input(q["input"], label)

        prompt = q.get("prompt")
        if not isinstance(prompt, dict) or not prompt.get("en"):
            issues["missing_english_prompt"].append(label)
        else:
            check_prompt_matches_input(prompt["en"], q["input"], label)

        text = english_help(q)
        if text is None:
            issues["missing_help_text"].append(label)
        else:
            asked = prompt.get("en") if isinstance(prompt, dict) else None
            for kind, detail in help_problems(text, asked, QUESTION_HELP_SENTENCES, HELP_MAX):
                issues[kind].append(f"{label}: {detail}")

    # entity schema fields get the same input checks
    for name, schema in schemas.items():
        for f in schema["fields"]:
            check_input(f["input"], f"{name}.{f['key']}")
            text = english_help(f)
            if text is None and f.get("help_text") is not None:
                issues["missing_help_text"].append(f"{name}.{f['key']}")
            if text is not None:
                for kind, detail in help_problems(text, None, FIELD_HELP_SENTENCES, HELP_MAX):
                    issues[kind].append(f"{name}.{f['key']}: {detail}")

    return issues, questions, vocabs, schemas


# ── language overlays (L-2) ──────────────────────────────────────────────

# Words that are the same in every language: names and acronyms, not
# English. An overlay string may equal the English one only when every word
# of it is one of these, or when the overlay lists the key in its own
# "same_as_english" with the reason (a cognate: German "Software").
SHARED_WORDS = {
    "SYB", "Shopify", "WooCommerce", "WordPress", "Webflow", "Wix", "Squarespace",
    "Amazon", "Etsy", "eBay", "Ebay", "TikTok", "Tiktok", "Instagram", "Facebook",
    "YouTube", "Youtube", "Google", "LinkedIn", "Linkedin", "Pinterest", "WhatsApp",
    "Whatsapp", "Messenger", "Stripe", "PayPal", "Paypal", "Square", "Adyen", "Mollie",
    "Klarna", "Apple", "Meta", "Fresha", "Treatwell", "Booksy", "Woocommerce",
    "Wordpress", "SEO", "Seo", "CRM", "Crm", "ERP", "Erp", "SaaS", "Saas", "MVP", "Mvp",
    "B2B", "B2b", "B2C", "B2c", "POS", "SOP", "SOPs", "Sops", "AI",
}

# What a translation carries over from English exactly: digit runs (13
# weeks, 20:00–01:00, the 25 of "one in four"), the percent sign, any
# {placeholder}, any currency sign. Figures are the bank's, never the
# translator's (rule 3 of TASKS-LANGUAGES.md).
DIGITS = re.compile(r"\d+")
PLACEHOLDER = re.compile(r"\{[^{}]*\}")
CURRENCY_SIGN = re.compile(r"[€$£¥₽₹₩]")

# A letter, as Python's re spells \p{L}: a word character that is not a digit or "_".
LETTER = r"[^\W\d_]"

OVERLAY_KEYS = {
    "about",
    "locale",
    "bank_version",
    "questions",
    "entity_schemas",
    "vocabularies",
    "same_as_english",
    "glossary_exceptions",
}


def humanize(code):
    """The intake's own English for a bare code (lib/intake/service.ts humanizeCode)."""
    words = code.replace("_", " ").strip()
    return words[:1].upper() + words[1:]


def translatable(bank):
    """Every string of the bank a person reads, keyed by the bank's own ids.

    questions/<id>/prompt, questions/<id>/help_text,
    questions/<id>/option_labels/<code>, entity_schemas/<name>/label,
    entity_schemas/<name>/fields/<key>, entity_schemas/<name>/field_help/<key>,
    vocabularies/<id>/<code>. A
    vocabulary option's English is its humanised code, as the intake prints
    it; a question's option_labels (its own words) are keyed under it.
    """
    out = {}
    for q in bank["questions"]:
        qid = q["id"]
        out[f"questions/{qid}/prompt"] = q["prompt"]["en"]
        if english_help(q):
            out[f"questions/{qid}/help_text"] = english_help(q)
        for code, text in (q["input"].get("option_labels") or {}).items():
            out[f"questions/{qid}/option_labels/{code}"] = text["en"]
        example = q["input"].get("in_words")
        if isinstance(example, dict) and str(example.get("en", "")).strip():
            out[f"questions/{qid}/in_words"] = example["en"]
    for name, schema in bank["entity_schemas"].items():
        out[f"entity_schemas/{name}/label"] = schema["label"]["en"]
        for f in schema["fields"]:
            out[f"entity_schemas/{name}/fields/{f['key']}"] = f["prompt"]["en"]
            if english_help(f):
                out[f"entity_schemas/{name}/field_help/{f['key']}"] = english_help(f)
    for vid, codes in bank["vocabularies"].items():
        for code in codes:
            out[f"vocabularies/{vid}/{code}"] = humanize(code)
    return out


def flatten_overlay(overlay, issues, label):
    """An overlay's words in translatable()'s key space; anything that isn't a string is structure."""
    out = {}

    def put(key, value):
        if isinstance(value, str):
            out[key] = value
        else:
            issues["overlay_not_words"].append(f"{label}: {key} is not a string")

    for qid, entry in (overlay.get("questions") or {}).items():
        if not isinstance(entry, dict):
            issues["overlay_not_words"].append(f"{label}: questions/{qid}")
            continue
        for part, value in entry.items():
            if part == "option_labels" and isinstance(value, dict):
                for code, text in value.items():
                    put(f"questions/{qid}/option_labels/{code}", text)
            else:
                put(f"questions/{qid}/{part}", value)
    for name, entry in (overlay.get("entity_schemas") or {}).items():
        if not isinstance(entry, dict):
            issues["overlay_not_words"].append(f"{label}: entity_schemas/{name}")
            continue
        for part, value in entry.items():
            if part in ("fields", "field_help") and isinstance(value, dict):
                for key, text in value.items():
                    put(f"entity_schemas/{name}/{part}/{key}", text)
            else:
                put(f"entity_schemas/{name}/{part}", value)
    for vid, entry in (overlay.get("vocabularies") or {}).items():
        if not isinstance(entry, dict):
            issues["overlay_not_words"].append(f"{label}: vocabularies/{vid}")
            continue
        for code, text in entry.items():
            put(f"vocabularies/{vid}/{code}", text)
    return out


def uses_term(text, forms):
    """messages/catalogue.test.ts usesTerm: a whole word, any case, a plural ending allowed."""
    for f in forms:
        if re.search(rf"(?<!{LETTER}){re.escape(f)}(?:s|es)?(?!{LETTER})", text, re.IGNORECASE):
            return True
    return False


def shared_only(text):
    """True when every word of a string is a name or an acronym (SHARED_WORDS), or it has none."""
    words = [w.strip(".,;:!?()[]«»“”\"'’-–—/") for w in text.split()]
    words = [w for w in words if re.search(LETTER, w)]
    return all(w in SHARED_WORDS for w in words)


CJK = r"[㐀-䶿一-鿿]"


def typography(locale, text):
    """The register's typography (specs/glossary-v1.json registers), as the L-1 catalogues keep it.

    French: a narrow no-break space (U+202F) before ? ! ; and a no-break
    space (U+00A0 or U+202F) before a colon that isn't inside a time.
    Chinese: full-width punctuation after Chinese text, and a space between
    Chinese and Latin letters or digits.
    """
    problems = []
    if locale == "fr-FR":
        if re.search(r"[^ ][?!;]", text):
            problems.append("needs U+202F before ? ! ;")
        for m in re.finditer(":", text):
            before = text[m.start() - 1] if m.start() > 0 else ""
            after = text[m.end()] if m.end() < len(text) else ""
            in_time = before.isdigit() and after.isdigit()
            if not in_time and before not in (" ", " "):
                problems.append("needs U+00A0 before :")
                break
    elif locale == "zh-Hans":
        if re.search(rf"{CJK}[,.?!;:()]", text):
            problems.append("half-width punctuation after Chinese text")
        if re.search(rf"{CJK}[A-Za-z0-9]|[A-Za-z0-9]{CJK}", text):
            problems.append("no space between Chinese and Latin text or a number")
    return problems


def help_of(key):
    """How many sentences the words behind an "i" take, and the prompt they must not open with."""
    if key.startswith("questions/") and key.endswith("/help_text"):
        return QUESTION_HELP_SENTENCES, key[: -len("help_text")] + "prompt"
    if "/field_help/" in key:
        return FIELD_HELP_SENTENCES, None
    return None, None


def lint_overlay(english, overlay, locale, bank_version, glossary, issues):
    """One overlay against the bank's English: coverage, figures, sameness, the glossary."""
    label = locale
    if overlay.get("locale") != locale:
        issues["overlay_locale_mismatch"].append(f"{label}: file says {overlay.get('locale')!r}")
    if overlay.get("bank_version") != bank_version:
        issues["overlay_bank_version_mismatch"].append(
            f"{label}: overlay {overlay.get('bank_version')!r}, bank {bank_version!r}"
        )
    for key in overlay:
        if key not in OVERLAY_KEYS:
            issues["overlay_not_words"].append(f"{label}: top-level {key!r}")

    words = flatten_overlay(overlay, issues, label)
    for key in english:
        if key not in words:
            issues["overlay_missing_string"].append(f"{label}: {key}")
    for key in words:
        if key not in english:
            issues["overlay_unknown_id"].append(f"{label}: {key}")

    same = overlay.get("same_as_english") or {}
    for key, reason in same.items():
        if key not in english or not str(reason).strip():
            issues["overlay_same_as_english_stale"].append(f"{label}: {key}")
        elif words.get(key) != english[key]:
            issues["overlay_same_as_english_stale"].append(
                f"{label}: {key} is listed as English's own words but differs"
            )

    exceptions = overlay.get("glossary_exceptions") or {}
    terms = {t["id"]: t for t in glossary.get("terms", [])}
    for key, by_term in exceptions.items():
        if key not in english or not isinstance(by_term, dict):
            issues["overlay_glossary_exception_stale"].append(f"{label}: {key}")
            continue
        for term_id, reason in by_term.items():
            term = terms.get(term_id)
            if term is None or not str(reason).strip():
                issues["overlay_glossary_exception_stale"].append(f"{label}: {key} {term_id}")
            elif not uses_term(english[key], term["en"]["match"]):
                issues["overlay_glossary_exception_stale"].append(
                    f"{label}: {key}: English does not use {term_id!r}"
                )

    for key, en in english.items():
        text = words.get(key)
        if text is None:
            continue
        if text.strip() == "":
            issues["overlay_empty_string"].append(f"{label}: {key}")
            continue
        if text != text.strip():
            issues["overlay_untrimmed_string"].append(f"{label}: {key}")
        sentences, prompt_key = help_of(key)
        if sentences:
            asked = words.get(prompt_key)
            for kind, detail in help_problems(text, asked, sentences, HELP_MAX_OVERLAY):
                issues[f"overlay_{kind}"].append(f"{label}: {key}: {detail}")
        for problem in typography(locale, text):
            issues["overlay_typography"].append(f"{label}: {key}: {problem}: {text}")
        if sorted(PLACEHOLDER.findall(text)) != sorted(PLACEHOLDER.findall(en)):
            issues["overlay_placeholder_mismatch"].append(f"{label}: {key}: {text}")
        if sorted(DIGITS.findall(text)) != sorted(DIGITS.findall(en)) or (
            text.count("%") != en.count("%")
        ):
            issues["overlay_figure_mismatch"].append(f"{label}: {key}: {en!r} -> {text!r}")
        if sorted(CURRENCY_SIGN.findall(text)) != sorted(CURRENCY_SIGN.findall(en)):
            issues["overlay_currency_sign"].append(f"{label}: {key}: {text}")
        if text == en and not shared_only(en) and key not in same:
            issues["overlay_same_as_english"].append(f"{label}: {key}: {text}")
        for term in glossary.get("terms", []):
            if not uses_term(en, term["en"]["match"]):
                continue
            if term["id"] in (exceptions.get(key) or {}):
                continue
            row = term.get(locale) or {}
            stems = [s.lower() for s in row.get("stems", [])]
            if stems and not any(s in text.lower() for s in stems):
                issues["overlay_glossary_term"].append(
                    f"{label}: {key}: \"{term['en']['term']}\" needs "
                    f"{' | '.join(row['stems'])}: {text}"
                )


def app_locales(path=LOCALES_TS, name="LOCALES"):
    """The languages in use, read from lib/i18n/locales.ts (the one list); PARKED_LOCALES: the kept ones."""
    if not path.exists():
        return []
    m = re.search(rf"export const {name} = \[([^\]]*)\]", path.read_text(encoding="utf-8"))
    return re.findall(r'"([^"]+)"', m.group(1)) if m else []


def overlay_paths(bank_path):
    """Overlays beside a bank, <stem>.<locale>.json, by locale."""
    found = {}
    for p in sorted(bank_path.parent.glob(f"{bank_path.stem}.*.json")):
        locale = p.name[len(bank_path.stem) + 1 : -len(".json")]
        if locale and "." not in locale:
            found[locale] = p
    return found


def lint_overlays(bank, bank_path, glossary, locales, parked, require, issues):
    english = translatable(bank)
    found = overlay_paths(bank_path)
    wanted = [l for l in locales if l != "en"]
    for locale, p in found.items():
        if locale not in wanted and locale not in parked:
            issues["overlay_unknown_locale"].append(p.name)
    if require:
        for locale in wanted:
            if locale not in found:
                issues["overlay_missing_locale"].append(locale)
    linted = []
    for locale, p in found.items():
        if locale not in wanted:
            continue
        try:
            overlay = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            issues["overlay_invalid_json"].append(f"{p.name}: {exc}")
            continue
        lint_overlay(english, overlay, locale, bank["bank_version"], glossary, issues)
        linted.append(locale)
    return english, linted


def parse_args(argv):
    args = {"bank": DEFAULT, "glossary": DEFAULT_GLOSSARY, "locales": None, "parked": [], "require": None}
    rest = list(argv)
    while rest:
        a = rest.pop(0)
        if a == "--glossary" and rest:
            args["glossary"] = Path(rest.pop(0))
        elif a == "--locales" and rest:
            args["locales"] = [l for l in rest.pop(0).split(",") if l]
        elif a == "--require-overlays":
            args["require"] = True
        else:
            args["bank"] = Path(a)
    if args["require"] is None:
        # The real bank must speak every language; a scratch bank may speak only English.
        args["require"] = args["bank"].resolve() == DEFAULT.resolve()
    if args["locales"] is None:
        args["locales"] = app_locales()
        args["parked"] = app_locales(name="PARKED_LOCALES")
    return args


def main():
    args = parse_args(sys.argv[1:])
    path = args["bank"]
    bank = load(path)
    issues, questions, vocabs, schemas = lint(bank)
    glossary = (
        json.loads(args["glossary"].read_text(encoding="utf-8"))
        if args["glossary"].exists()
        else {"terms": []}
    )
    english, linted = lint_overlays(
        bank, path, glossary, args["locales"], args["parked"], args["require"], issues
    )

    if issues:
        total = sum(len(v) for v in issues.values())
        print(f"FAIL - {total} issue(s) in {path}\n")
        for kind, items in sorted(issues.items()):
            print(f"  {kind}: {len(items)}")
            for item in items:
                print(f"      {item}")
        sys.exit(1)

    tiers = collections.Counter(q["priority"] for q in questions)
    always_core = sum(
        1 for q in questions if q["priority"] == "core" and q.get("condition") is None
    )
    print(f"OK - {path}")
    print(
        f"   {len(questions)} questions | {len(vocabs)} vocabularies | "
        f"{len(schemas)} entity schemas"
    )
    print(
        f"   core {tiers['core']} ({always_core} always asked) | "
        f"important {tiers['important']} | deep {tiers['deep']}"
    )
    print(
        f"   {len(english)} strings to translate | overlays: "
        f"{', '.join(sorted(linted)) or 'none'}"
    )
    sys.exit(0)


if __name__ == "__main__":
    main()
