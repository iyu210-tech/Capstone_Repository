"""Generate the site's data files from the sources in the repository.

  docs/topics.js:  topics.json plus the real Python sources, embedded at
                     build time so the site never keeps its own copy of the code.
  docs/content.js: the subject graph, lessons and question bank from content/,
                     validated so a typo in an id fails the build instead of
                     quietly leaving a dangling edge or an unanswerable question.
                     A question with "hidden": "<reason>" stays in content/ only.

Run:  python build_site.py
"""

import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).parent
CONTENT = ROOT / "content"
REPO = "https://github.com/iyu210-tech/Capstone_Repository"

EDGE_TYPES = {"prerequisite", "application", "similarity", "next"}
SPECS = {"current", "extension", "legacy"}
FORMATS = {"mcq", "numeric", "short"}
SKILLS = {"concept", "calculation", "interpretation", "multi-step"}


# PDF copy-paste left ligature characters (U+FB00-FB06, "\ufb03" for "ffi") in the
# text, which no search for "affine" can find. Only these are folded: full NFKC
# would also turn x\u00b2 into x2 and H\u2082O into H2O.
LIGATURES = {chr(c): unicodedata.normalize("NFKC", chr(c)) for c in range(0xFB00, 0xFB07)}
LIGATURE_RE = re.compile("[\ufb00-\ufb06]")


def text_cleaner():
    """Return clean(value): fold ligatures and apply content/text_repairs.json.

    The repair list holds only broken words ("F unction", "transfor- m") whose
    fix is certain; anything unsure stays as written. Counts are in clean.stats.
    """
    spec = load(CONTENT / "text_repairs.json")
    # Same word edges the list was found with: no letter, digit or hyphen before, no letter after.
    words = [(re.compile(r"(?<![A-Za-z0-9-])" + re.escape(k) + r"(?![A-Za-z])"), v)
             for k, v in spec["words"].items()]
    whole = spec["whole_strings"]
    # "19.62 mabove" -> "19.62 m above": only after a number, a closing bracket
    # or a power (s−1), so a real word elsewhere is never split.
    glued = {k: v for k, v in spec.get("glued_units", {}).items() if not k.startswith("_")}
    glued_re = re.compile(r"((?:[\d)\]]|−[123]) ?)(" + "|".join(map(re.escape, sorted(glued, key=len, reverse=True))) + r")(?![A-Za-z])") if glued else None
    stats = {"ligatures": 0, "words": 0, "strings": 0, "glued": 0}

    def clean(x):
        if isinstance(x, str):
            stats["ligatures"] += len(LIGATURE_RE.findall(x))
            x = LIGATURE_RE.sub(lambda m: LIGATURES[m.group(0)], x)
            if x in whole:
                stats["strings"] += 1
                return whole[x]
            for pattern, fixed in words:
                x, n = pattern.subn(fixed, x)
                stats["words"] += n
            if glued_re:
                x, n = glued_re.subn(lambda m: m.group(1) + glued[m.group(2)], x)
                stats["glued"] += n
            return x
        if isinstance(x, list):
            return [clean(v) for v in x]
        if isinstance(x, dict):
            return {k: clean(v) for k, v in x.items()}
        return x

    clean.stats = stats
    return clean


# Faults that copying from a PDF leaves in a question. build_content stops on them;
# scripts/import_qbank.py brings a new question that has one in as hidden.
# A unit is a row of these, each with a prefix and a power if it needs them: "kJ mol⁻¹", "V m⁻¹".
UNITS = ("m|g|s|L|J|W|V|A|N|Pa|eV|Hz|C|F|H|T|Wb|Ω|mol|K|Bq|Gy|Sv|pc|bar|cal|"
         "%|°|°C|rad|sr|cd|min|h|minutes|hours|day|days|yr|years|litres|u|c|ly|AU|atm|R⊙|L⊙|M⊙")
UNIT_WORDS = {"unit", "units", "square unit", "square units", "cubic units", "dollars", "balloons"}
UNIT_RE = re.compile(rf"(?:[fpnμmcdhkMGT]?(?:{UNITS})(?:\^?\(?-?\d\)?)?(?: ?[/·] ?| |$))+")
# "the diagram below", "the graph is shown", never "the curve lies below the x-axis".
PICTURE_RE = re.compile(
    r"\b(?:graphs?|diagrams?|histograms?|box plots?|figures?|curves?|plots?|charts?|circuits?)(?: of [^ .]+)? (?:(?:is|are|as|given|drawn) )?"
    r"(?:(?:shown )?below\b(?!:| (?:the|an?|its?|that|this|each|both|all|zero|[a-z]|\d+)\b)|shown\b(?! (?:to|that|below)\b))")
LETTER_RE = re.compile(r"\b(?:[Oo]ption|[Aa]nswer|[Cc]hoice) [A-D]\b|\b[A-D] is (?:in)?correct\b|\bgiving [A-D]\.")


def plain(x):
    """The text with maths letters, raised digits and long minus signs made plain."""
    return unicodedata.normalize("NFKC", str(x)).replace("\u2212", "-")


def known_unit(unit):
    u = plain(unit).strip()
    return u in UNIT_WORDS or bool(UNIT_RE.fullmatch(u))


def raised_unit(unit):
    """m s-1 as the site prints it: m s⁻¹."""
    return re.sub(r"(?<=[A-Za-zΩ])\^?\(?(-?\d)\)?", lambda m: m[1].translate(str.maketrans("-0123456789", "⁻⁰¹²³⁴⁵⁶⁷⁸⁹")), plain(unit))


def question_faults(q):
    """What is certainly wrong in this question's text or answer, as short sentences."""
    out = []
    answer = q.get("answer") or {}
    choices = [plain(c.get("text", "")) for c in q.get("choices") or []]
    answers = [plain(t) for t in [answer.get("text", ""), answer.get("also", ""), *(answer.get("accept") or [])]]
    prompt = plain(q.get("prompt", ""))
    steps = [plain(t) for t in [*(q.get("hints") or []), *(q.get("solution") or [])]]

    for part in [answer, *(answer.get("parts") or [])]:
        if part.get("units") and not known_unit(part["units"]):
            out.append(f"unknown unit '{part['units']}' (if it is right, add it to UNITS in build_site.py)")
    if q.get("format") == "numeric" and answer.get("value") == 0 and "abs" not in answer:
        out.append("an answer of 0 needs an abs: a share of 0 leaves no room")
    for t in answers + choices:
        # Open intervals are also written ]1, 5].
        t = re.sub(r"[\[\]]((?:[^\[\]()]|\([^()]*\))*,(?:[^\[\]()]|\([^()]*\))*)[\[\]]", r"[\1]", t)
        if sum(map(t.count, "([")) != sum(map(t.count, ")]")):
            out.append(f"a bracket stays open in '{t}'")
        if re.search(r"[=(\[,/×^√]\s*$", t):
            out.append(f"'{t}' is cut off")
    if q.get("format") == "mcq":
        if len(choices) not in (2, 4):   # 2: true or false
            out.append(f"{len(choices)} choices instead of 4")
        if len({re.sub(r"\s", "", c) for c in choices}) != len(choices):
            out.append("two choices are the same")
        out.extend(f"names a choice by letter, but the choices are shuffled: '{t[:60]}'"
                   for t in steps if LETTER_RE.search(t))
    if PICTURE_RE.search(prompt) and not re.search(r"<(?:img|svg)\b", prompt):
        out.append("asks about a picture that is not there")
    if any(re.search(r"\d ?m in(?:-1|[.,;)]|$)", t) for t in [prompt, *steps, *answers, *choices]):
        out.append("'m in' instead of 'min'")
    out.extend(f"a step is cut at '!': '{t[-40:]}'" for t in steps
               if t.rstrip().endswith("!") and not re.search(r"[×*/+-] ?\d+!\s*$", t))
    if str(q.get("id", "")).startswith("m-") and re.search(r"[)\]][2-9](?![\d.])", prompt):
        out.append("a power behind a bracket is flat")
    return out


def question_doubts(q):
    """True when two whole numbers stand side by side: a fraction bar may be lost there."""
    texts = [q.get("prompt", ""), *(q.get("hints") or []), *(q.get("solution") or [])]
    return any(re.search(r"(?<![\d./^×])\d{1,4} \d{1,4}(?![\d.]|/\d)", plain(t)) for t in texts)


# A power, the limits of an integral or a sum, or the base of a logarithm that the
# copying set flat: "× 104", "x2", "x 2", "e−x", "(x − 2) 2", "sec2(", "∫ 2 0", "i37",
# "f −1(x)", "log 125(25)". Terms such as u4 and P3 are names, and so is x2 next to x1.
FLAT_RE = re.compile("|".join((
    r"× ?10(?:[1-9]|[−-]\d)",
    r"(?<![A-Za-z_^\d])\d*[xyzthvw][2-9](?![\d.])",
    r"(?<![A-Za-z])\d*r?e(?:[−-]?(?:\d|[xyt]\b)|i[(θπ])",
    r"(?<![A-Za-z^])\d*e(?!at\b)(?:[a-z][xyt]\b|[a-z]x?\()",
    r"(?<![A-Za-z_^])i\d",
    r"\b(?:sin|cos|tan|sec|csc|cot)[2-9]",
    r"\b(?:sin|cos|tan) [2-9] [xyz]\b",
    r"\blog ?\d+ ?\(|\blog\d+ [a-z]\b|\blog[a-z]\b",
    r"∫ ?[−-]?[\dπ][\dπ/]* [−-]?[\daπ]+ |∫ ?[A-Zab] [−-]?[\daπ]+ ",
    r"\d ?[∑∏]|[∑∏] ?[a-z] ?=",
    r"\bd[yfs]? d[xt]\b",
    r"(?<!\([a-d])[)\]] [2-9](?=[ ,.)]|$)(?! (?:times|or|to|more|roots|values|solutions|points|decimal|significant|marks)\b)",
    r"[)\]][−-]\d(?=[ ,.;)]|$)",
    r"(?<![A-Za-z])[fgh] ?[−-]1 ?\(",
    r"(?<![A-Za-z])[fgh]\(\d+\)(?:\(|= ?[−-]?\d*[fgh])",
    r"(?<![A-Za-z])[cdkm]m[23]\b|(?<=\d) ?m[23]\b|\b(?:min|cm|kg|mol|s)[−-]\d\b",
    r"(?<![A-Za-z_^\d])[xyz] [2-9](?=[ ,.)]|$)(?! ?=)(?! (?:mm|cm|km|m)\b(?! ?[=+−-]))",
    r"(?<![A-Za-z^])e [2-9]?x(?![A-Za-z])",
)))
LETTERS_RE = re.compile("[\U0001d400-\U0001d7ff\u210e]")


def flat_powers(q):
    """Where the prompt or the printed answer still shows a flat power: a list of finds."""
    if not str(q.get("id", "")).startswith("m-"):
        return []
    texts = [q.get("prompt", ""), (q.get("answer") or {}).get("text", "")]
    texts = [LETTERS_RE.sub(lambda c: unicodedata.normalize("NFKC", c.group(0)), str(t)) for t in texts]

    def is_name(t, m):
        """x2 beside an x1, "v2 be the final velocity", "the event e2", the part "(ii) 4 people"."""
        if m.group(0)[0] == ")" and re.search(r"(?<![A-Za-z\d)])\([iv]+$", t[:m.start()]):
            return "(i)" in t and "(ii)" in t
        # "z2 = 1 + i" gives a number. A square would ask for z itself.
        if (re.fullmatch(r"z[2-9]", m.group(0)) and re.match(r" ?= ?[^,.;?=]*(?<![A-Za-z])\d*i\b", t[m.end():])
                and not re.search(r"(?<![A-Za-z])z(?![A-Za-z_\d])|\b(?:solv|solution|root|equation)", " ".join(texts), re.I)):
            return True
        index = re.fullmatch(r"([a-z])[2-9]", m.group(0))
        return index and (re.search(rf"(?<![A-Za-z]){index[1]}_?1(?!\d)", " ".join(texts))
                          or re.match(r" (?:be|denotes?|is the)\b", t[m.end():])
                          or re.search(r"\bevents? $", t[:m.start()]))
    return [m.group(0) for t in texts for m in FLAT_RE.finditer(t) if not is_name(t, m)]


def load(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise SystemExit(f"{path.relative_to(ROOT)}: {e}")


def build_topics():
    topics = load(ROOT / "topics.json")

    for t in topics:
        folder = ROOT / t["folder"]
        script = folder / t["script"]
        if not script.exists():
            raise SystemExit(f"missing script: {script}")

        t["source"] = script.read_text(encoding="utf-8")
        t["script_url"] = f"{t['folder']}/{t['script']}"
        t["notebook_url"] = f"{REPO}/blob/main/{t['folder']}/{t['notebook']}"
        t["colab_url"] = (
            f"https://colab.research.google.com/github/iyu210-tech/"
            f"Capstone_Repository/blob/main/{t['folder']}/{t['notebook']}"
        )

    write_js("topics.js", "TOPICS", topics)
    return {t["id"] for t in topics}


def build_content(topic_ids):
    errors = []
    graph = load(CONTENT / "graph.json")

    subjects = {s["id"]: s for s in graph["subjects"]}
    clusters = {(s["id"], c["id"]) for s in graph["subjects"] for c in s["clusters"]}

    nodes = {}
    for n in graph["nodes"]:
        where = f"node {n.get('id')}"
        if n["id"] in nodes:
            errors.append(f"{where}: duplicate id")
        nodes[n["id"]] = n
        if n["subject"] not in subjects:
            errors.append(f"{where}: unknown subject {n['subject']}")
        if (n["subject"], n["cluster"]) not in clusters:
            errors.append(f"{where}: unknown cluster {n['cluster']}")
        if n.get("spec", "current") not in SPECS:
            errors.append(f"{where}: spec must be one of {sorted(SPECS)}")
        if n.get("difficulty") not in (1, 2, 3, 4):
            errors.append(f"{where}: difficulty must be 1, 2, 3 or 4")

    seen = set()
    for e in graph["edges"]:
        where = f"edge {e['from']} -> {e['to']}"
        for end in (e["from"], e["to"]):
            if end not in nodes:
                errors.append(f"{where}: unknown node {end}")
        if e["type"] not in EDGE_TYPES:
            errors.append(f"{where}: type must be one of {sorted(EDGE_TYPES)}")
        key = frozenset((e["from"], e["to"]))
        if key in seen:
            errors.append(f"{where}: connected twice")
        seen.add(key)
        # A cross-subject link is only worth drawing if it says why it exists.
        if (e["from"] in nodes and e["to"] in nodes
                and nodes[e["from"]]["subject"] != nodes[e["to"]]["subject"]
                and not e.get("note")):
            errors.append(f"{where}: cross-subject edges need a note")

    questions = []
    for path in sorted((CONTENT / "questions").glob("*.json")):
        questions.extend(load(path))

    qids = set()
    for q in questions:
        where = f"question {q.get('id')}"
        if q["id"] in qids:
            errors.append(f"{where}: duplicate id")
        qids.add(q["id"])
        if q["node"] not in nodes:
            errors.append(f"{where}: unknown node {q['node']}")
        if q["format"] not in FORMATS:
            errors.append(f"{where}: format must be one of {sorted(FORMATS)}")
        if q.get("skill") not in SKILLS:
            errors.append(f"{where}: skill must be one of {sorted(SKILLS)}")
        if q.get("difficulty") not in (1, 2, 3):
            errors.append(f"{where}: difficulty must be 1, 2 or 3")
        if not str(q.get("prompt", "")).strip():
            errors.append(f"{where}: needs a prompt")
        if not q.get("hints") or not q.get("solution"):
            errors.append(f"{where}: needs at least one hint and a worked solution")
        if q["format"] == "mcq":
            right = [c for c in q.get("choices", []) if c.get("correct")]
            if len(right) != 1:
                errors.append(f"{where}: needs exactly one correct choice")
            for c in q.get("choices", []):
                if not c.get("correct") and not c.get("why"):
                    errors.append(f"{where}: wrong choice '{c['text']}' needs a 'why'")
        if q["format"] == "numeric":
            a = q.get("answer", {})
            if "value" not in a or not ("tol" in a or "abs" in a):
                errors.append(f"{where}: numeric answers need a value and a tol or abs")
        if q["format"] == "short":
            a = q.get("answer", {})
            if not isinstance(a, dict) or not str(a.get("text", "")).strip():
                errors.append(f"{where}: short answers need answer.text")
            accept = a.get("accept", [])
            if accept is not None and not isinstance(accept, list):
                errors.append(f"{where}: answer.accept must be a list of strings")
            if "also" in a and (not isinstance(a["also"], str) or not a["also"].strip()):
                errors.append(f"{where}: answer.also must be a second full answer")
            for i, part in enumerate(a.get("parts") or []):
                pw = f"{where} part {i + 1}"
                if not str(part.get("label", "")).strip():
                    errors.append(f"{pw}: needs a label")
                if "choices" in part:
                    if part.get("correct") not in part["choices"]:
                        errors.append(f"{pw}: correct must be one of the choices")
                elif not isinstance(part.get("value"), (int, float)) or not ("tol" in part or "abs" in part) \
                        or not isinstance(part.get("also", 0), (int, float)):
                    errors.append(f"{pw}: numeric parts need a value and a tol or abs")
        if "hidden" in q:
            # Left out of the site until its source is read; the value says why.
            if not str(q["hidden"]).strip():
                errors.append(f"{where}: hidden needs a reason")
        else:
            errors.extend(f"{where}: {fault}" for fault in question_faults(q))
        q.setdefault("syllabus", nodes.get(q["node"], {}).get("syllabus", ""))

    hidden = [q["id"] for q in questions if "hidden" in q]
    questions = [q for q in questions if "hidden" not in q]
    doubts = [q["id"] for q in questions if question_doubts(q)]
    flat = [q for q in questions if flat_powers(q)]
    # One power raised and the next one flat reads as a right line: those come first.
    flat.sort(key=lambda q: "^" not in q["prompt"])

    lessons = {}
    for path in sorted((CONTENT / "lessons").glob("*.json")):
        lesson = load(path)
        where = f"lesson {path.name}"
        if lesson["node"] not in nodes:
            errors.append(f"{where}: unknown node {lesson['node']}")
        if path.stem != lesson["node"]:
            errors.append(f"{where}: file name must match its node id")
        if lesson.get("topic") and lesson["topic"] not in topic_ids:
            errors.append(f"{where}: unknown topic {lesson['topic']}")
        for key in ("objectives", "explanation", "examples", "takeaways"):
            if not lesson.get(key):
                errors.append(f"{where}: missing {key}")
        if not any(q["node"] == lesson["node"] for q in questions):
            errors.append(f"{where}: no practice questions for this node")
        lessons[lesson["node"]] = lesson

    if errors:
        raise SystemExit("content errors:\n  " + "\n  ".join(errors))

    clean = text_cleaner()
    write_js("content.js", "CONTENT", clean({
        "specs": graph["specs"],
        "subjects": graph["subjects"],
        "nodes": graph["nodes"],
        "edges": graph["edges"],
        "lessons": lessons,
        "questions": questions,
    }))
    if hidden:
        print(f"{len(hidden)} questions left out (hidden): {', '.join(hidden)}")
    if doubts:
        print(f"warning: {len(doubts)} questions still show two numbers side by side, "
              f"often a lost fraction bar: {', '.join(doubts[:12])} ...")
    if flat:
        print(f"warning: {len(flat)} questions show a flat power in the prompt or the answer: "
              + ", ".join(f"{q['id']} ({flat_powers(q)[0].strip()})" for q in flat))
    print("text clean-up: {ligatures} ligature characters, {words} broken words, "
          "{strings} whole strings, {glued} units run into words".format(**clean.stats))


def write_js(name, var, data):
    out = ROOT / "docs" / name
    out.parent.mkdir(exist_ok=True)
    payload = json.dumps(data, indent=1, ensure_ascii=False)
    out.write_text(
        "// GENERATED by build_site.py. Do not edit by hand.\n"
        f"window.{var} = {payload};\n",
        encoding="utf-8",
    )
    print(f"wrote {out.relative_to(ROOT)} ({out.stat().st_size:,} bytes)")


def main():
    topic_ids = build_topics()
    build_content(topic_ids)


if __name__ == "__main__":
    main()
