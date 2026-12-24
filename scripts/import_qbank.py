#!/usr/bin/env python3
"""Parse the IB HL catalogue PDFs into content/graph.json and questions/*.json.

Reads extracted text from /tmp/qbank/{math,physics,chemistry}.txt when present,
otherwise extracts from the PDF paths below with pypdf.

A question that content/questions already holds is never overwritten: its text
was repaired by hand after the first import. Only new ids are added, and a new
question whose text came out damaged is added with "hidden".

Run:  python3 scripts/import_qbank.py
"""

from __future__ import annotations

import json
import math
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import build_site  # noqa: E402  (the units and the text checks)

CONTENT = ROOT / "content"
TMP = Path("/tmp/qbank")

PDFS = {
    "math": Path("/Users/ian/Desktop/Homework/Capstone/IB_Math_AA_HL_Catalogue_and_2230_Questions.pdf"),
    "physics": Path("/Users/ian/Desktop/Homework/Capstone/IB_Physics_HL_Catalogue_and_630_Questions.pdf"),
    "chemistry": Path("/Users/ian/Desktop/Homework/Capstone/IB_Chemistry_HL_Catalogue_and_590_Questions.pdf"),
}

TITLE_FIXES = (
    ("F orces", "Forces"),
    ("W ork", "Work"),
    ("W ave", "Wave"),
    ("F rom", "From"),
    ("F unctional", "Functional"),
    ("F usion", "Fusion"),
    ("F urther", "Further"),
    ("T rigonometric", "Trigonometric"),
    ("T aylor", "Taylor"),
    ("A verage", "Average"),
)

# Hand-authored lessons / questions → new catalogue node ids.
LEGACY_NODE_MAP = {
    "m-limits": "m-5-1",
    "m-maclaurin": "m-5-19",
    "p-projectile": "p-a-1",
    "p-shm": "p-c-1",
    "p-decay": "p-e-3",
    "c-boltzmann": "c-r2-2",
    "c-orbitals": "c-s1-3",
}

MATH_UNIT_CLUSTER = {"1": "num", "2": "fun", "3": "geo", "4": "sta", "5": "cal"}


def load_text(subject: str) -> str:
    cached = TMP / f"{subject}.txt"
    if cached.exists():
        return cached.read_text(encoding="utf-8")
    from pypdf import PdfReader

    reader = PdfReader(str(PDFS[subject]))
    parts = []
    for i, page in enumerate(reader.pages):
        parts.append(f"\n\n===== PAGE {i + 1} =====\n{page.extract_text() or ''}")
    text = "".join(parts)
    TMP.mkdir(parents=True, exist_ok=True)
    cached.write_text(text, encoding="utf-8")
    return text


def fix_title(title: str) -> str:
    t = title.strip()
    for a, b in TITLE_FIXES:
        t = t.replace(a, b)
    return re.sub(r"\s+", " ", t).strip()


# Catalogue section headers glued onto the previous question during extraction.
_CATALOGUE_BANNER = re.compile(
    r"(?:"
    r"\s*MATHEMATICS AA HL Questions / \d+\.\d+\s+(?:SL|AHL)"
    r"(?:\s+\d+\.\d+\s+(?:SL|AHL)\s*\|\s*.+?\s+\d+\s+questions\s+\d+\s+easy\s*/\s*\d+\s+medium\s*/\s*\d+\s+hard\s+Solutions:\s*p\.\s*\d+)?"
    r"|"
    r"\s*(?:[A-E]\.\d+|[SR]\d\.\d+)\s*\|\s*.+?\s+"
    r"(?:Shared(?:\s*\+\s*(?:HL|AHL))?|HL only)"
    r"\s+\d+\s+questions\s+\d+\s+easy\s*/\s*\d+\s+medium\s*/\s*\d+\s+hard\s+Solutions:\s*p\.\s*\d+"
    r")\s*$",
    re.IGNORECASE,
)


def strip_catalogue_banner(text: str) -> str:
    return _CATALOGUE_BANNER.sub("", text).strip()


# Headings that strip_catalogue_banner does not catch, because they come from
# the solutions half of the PDF and land in solution steps (and the odd prompt)
# once the text is split into sentences: the solutions page heading
# ("MATHEMATICS AA HL Solutions / 1.2 SL") and the PDF's source list, which both
# run to the end of the text, and a solutions section's title line
# ("A.4 solutions | Rigid body mechanics") with its intro sentences.
_SOLUTION_HEADINGS = [
    re.compile(r"\s*\b(?:CHEMISTRY|PHYSICS|MATHEMATICS)(?: AA)? HL (?:Solutions / |Sources\b).*$", re.S),
    re.compile(r"^[A-Z0-9][A-Z0-9.]*(?: SL| AHL)? solutions \| [^|]*$"),
    re.compile(r"^[^.|]*\bQuestion numbers link back to the practice section\.$"),
    re.compile(r"^Each answer is followed by the essential \w+ reasoning and working\.$"),
    re.compile(r"\s*\b[A-Z0-9][A-Z0-9.]*(?: SL| AHL)? solutions \| [^|]*? Question numbers link back to the practice section\.\s*$"),
]


def drop_headings(text: str) -> str:
    for p in _SOLUTION_HEADINGS:
        text = p.sub("", text)
    return text


def drop_question_headings(questions: list[dict]) -> list[dict]:
    """Strip the solutions headings above from prompts, hints, choices and
    solution steps; clean_prompt has already removed the catalogue banners.
    A solution step that was only a heading is removed."""
    for q in questions:
        q["prompt"] = drop_headings(q["prompt"])
        q["hints"] = [drop_headings(s) for s in q.get("hints", [])]
        q["solution"] = [s for s in (drop_headings(s) for s in q.get("solution", [])) if s.strip()]
        for c in q.get("choices") or []:
            c["text"] = drop_headings(c["text"])
    return questions


def clean_prompt(text: str) -> str:
    t = text.strip()
    t = re.sub(r"\n+", " ", t)
    t = re.sub(r"\s+", " ", t)
    # Number glued to a following word: 0.00072in → 0.00072 in
    t = re.sub(r"(\d)([A-Za-z])", r"\1 \2", t)
    # SI unit letter glued to a direction / preposition (PDF artifact).
    t = re.sub(
        r"\b([mun]|ms|m s)(east|west|north|south|to|from)\b",
        r"\1 \2",
        t,
        flags=re.I,
    )
    t = re.sub(r"(\d(?:\.\d+)?\s*m)to\b", r"\1 to", t)
    # Never split "in" off here: it broke "min", "explain the" and "contain a".
    # Unit glued to "of": 5.585 gof → 5.585 g of
    t = re.sub(r"\b(g|kg|mg|mol|cm3|dm3|kJ|J)of\b", r"\1 of", t)
    for a, b in TITLE_FIXES:
        t = t.replace(a, b)
    return strip_catalogue_banner(t)


def strip_page_noise(text: str) -> str:
    # Drop page banners inserted during extraction.
    text = re.sub(r"\n===== PAGE \d+ =====\n", "\n", text)
    text = re.sub(
        r"\d[\d,]* original questions \|[^\n]*\n?",
        "\n",
        text,
        flags=re.I,
    )
    text = re.sub(r"(?m)^(CHEMISTRY|PHYSICS|MATHEMATICS) HL (Questions|Solutions).*$", "", text)
    text = re.sub(r"(?m)^(Easy|Medium|Hard) / \d+-\d+\s*$", "", text)
    return text


def difficulty_from_num(n: int) -> int:
    # 01-06 easy, 07-14 medium, 15-20 hard.
    # Calculus continues with 21-35 medium and 36-50 hard.
    if n <= 6:
        return 1
    if n <= 14 or 21 <= n <= 35:
        return 2
    return 3


def minutes_from_diff(d: int) -> int:
    return {1: 2, 2: 3, 3: 5}[d]


def level_from_label(label: str) -> str:
    label = label.lower()
    if "hl only" in label or label.strip() == "ahl":
        return "AHL"
    if label.strip() == "sl":
        return "SL"
    # Shared / Shared + HL / Shared + AHL → treat as SL core with HL tags elsewhere
    return "SL"


def node_id_math(code: str) -> str:
    a, b = code.split(".")
    return f"m-{a}-{b}"


def node_id_phys(code: str) -> str:
    letter, num = code.split(".")
    return f"p-{letter.lower()}-{num}"


def node_id_chem(code: str) -> str:
    # S1.1 → c-s1-1 ; R2.3 → c-r2-3
    m = re.match(r"([SR])(\d)\.(\d+)", code, re.I)
    if not m:
        raise ValueError(code)
    return f"c-{m.group(1).lower()}{m.group(2)}-{m.group(3)}"


def first_sentence(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return "Use the definitions and methods from this topic."
    m = re.search(r"(.+?[.?])(\s|$)", text)  # not at "!": 4! is a factorial
    s = m.group(1).strip() if m else text
    if len(s) > 220:
        s = s[:217].rstrip() + "…"
    return s


def parse_numeric_answer(ans: str):
    """Return (value, units, tol) or None if not a plain numeric answer."""
    s = ans.strip().rstrip(".")
    s = s.replace("−", "-").replace("–", "-")
    s = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", s)  # 12,000 but not "3, 4" or "2,2-"
    # Strip trailing MC letter decorations like "B: 50.0 m east"
    if re.match(r"^[A-D]\s*:", s, re.I):
        return None
    # Pure scientific notation kept as short (exact form).
    if re.search(r"(?<![\d.])10\s*[-^]\s*\d|×\s*10|x\s*10", s, re.I):
        return None
    # Number optionally with units; reject if lots of letters that aren't unit-like.
    m = re.match(
        r"^([+-]?(?:\d+\.?\d*|\.\d+)(?:\s*[eE]\s*[+-]?\d+)?)\s*(.*)$",
        s,
    )
    if not m:
        return None
    value = float(m.group(1).replace(" ", ""))
    units = m.group(2).strip()
    # What follows the number must be a unit we know: "1/3", "3, 4", "8/ln 3" and
    # "2-methylpropane" are typed answers, not the number they begin with.
    if units and not build_site.known_unit(units):
        return None
    units = build_site.raised_unit(units)
    # Relative tolerance suited to 3 s.f. answers.
    tol = 0.005 if value != 0 else None
    abs_tol = 0.01 if value == 0 else None
    out = {"value": value}
    if tol is not None:
        out["tol"] = tol
    else:
        out["abs"] = abs_tol
    if units:
        out["units"] = units
    return out


_PLACES = {w: n for n, w in enumerate("one two three four five six".split(), 1)}


def asked_precision(prompt: str, value: float) -> float | None:
    """One unit of the place the question asks for ("to the nearest 0.01" -> 0.01)."""
    t = build_site.plain(prompt)
    m = re.search(r"nearest (0\.0*1)\b", t)
    if m:
        return float(m.group(1))
    m = re.search(r"\b(one|two|three|four|five|six|[1-6]) (decimal|d\.?p|significant)", t)
    if m:
        n = _PLACES.get(m.group(1)) or int(m.group(1))
        if m.group(2) != "significant":
            return round(10.0 ** -n, n)
        return 10.0 ** (math.floor(math.log10(abs(value))) - n + 1) if value else None
    return 1.0 if re.search(r"nearest (?:whole|integer|currency unit|degree|year|month|day)", t) else None


def short_accepts(text: str, prompt: str = "") -> list[str]:
    accepts = []
    t = text.strip()
    # (aq) ↔ aq
    if t.startswith("(") and t.endswith(")"):
        # The brackets of an interval are part of the answer.
        if not re.search(r"∞|[<>≤≥]|\b(?:interval|domain|range|values)\b", t + " " + prompt):
            accepts.append(t[1:-1])
    elif re.fullmatch(r"[a-zA-Z]{1,4}", t):
        accepts.append(f"({t})")
    # × / x / * between powers of ten
    if "×" in t:
        accepts.append(t.replace("×", "x"))
        accepts.append(t.replace("×", "*"))
    if "−" in t:
        accepts.append(t.replace("−", "-"))
    return list(dict.fromkeys(a for a in accepts if a and a != t))


def split_mc_choices(body: str) -> list[dict] | None:
    # The choices are the last "A. B. C. D." in this order: an "A." or "C." in the
    # prompt itself ("the balls A. and B.") is not one of them.
    found = list(re.finditer(r"(?:^|\s)([A-D])\.\s+", body))
    runs = [found[i:i + 4] for i in range(len(found) - 3)
            if "".join(m.group(1) for m in found[i:i + 4]) == "ABCD"]
    if not runs:
        return None
    matches = runs[-1]
    choices = []
    for i, m in enumerate(matches):
        letter = m.group(1)
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(body)
        text = clean_prompt(body[start:end])
        text = re.sub(r"\s*Solution p\.\s*\d+\s*$", "", text, flags=re.I).strip()
        if text:
            choices.append({"letter": letter, "text": text, "start": m.start()})
    return choices if len(choices) >= 2 else None


# Cut question bodies before solutions sections / solution headers leak in.
_SOLUTION_CUT = re.compile(
    r"(?:"
    r"\b[A-Z0-9.]+ solutions\s*\|"
    r"|\b(?:CHEMISTRY|PHYSICS|MATHEMATICS) HL Solutions\b"
    r"|Q[A-Z0-9.]+\.\d{2}\s+(?:Easy|Medium|Hard)\s*\|"
    r")",
    re.I,
)


def trim_question_body(body: str) -> str:
    m = _SOLUTION_CUT.search(body)
    if m:
        body = body[: m.start()]
    return body.strip()


def parse_blocks(text: str, header_re: re.Pattern, *, trim_solutions: bool = False) -> list[dict]:
    """Split text into question/solution blocks using a header regex with named groups."""
    text = strip_page_noise(text)
    matches = list(header_re.finditer(text))
    blocks = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        body = text[m.end() : end].strip()
        if trim_solutions:
            body = trim_question_body(body)
        info = m.groupdict()
        info["body"] = body
        info["raw"] = m.group(0)
        blocks.append(info)
    return blocks


def parse_math_catalogue(text: str) -> list[dict]:
    rows = re.findall(
        r"(?m)^(\d+\.\d+)\s*\n(SL|AHL)\s*\n([^\n]+)",
        text,
    )
    out = []
    for code, level, title in rows:
        unit = code.split(".")[0]
        out.append(
            {
                "code": code,
                "level_label": level,
                "title": fix_title(title),
                "node_id": node_id_math(code),
                "subject": "math",
                "cluster": MATH_UNIT_CLUSTER[unit],
                "syllabus": code,
            }
        )
    return out


def parse_phys_catalogue(text: str) -> list[dict]:
    rows = re.findall(
        r"(?m)^([A-E]\.\d+)\s*\n(Shared(?: \+ AHL)?|HL only)\s*\n([^\n]+)",
        text,
    )
    out = []
    for code, level, title in rows:
        out.append(
            {
                "code": code,
                "level_label": level,
                "title": fix_title(title),
                "node_id": node_id_phys(code),
                "subject": "physics",
                "cluster": code.split(".")[0],
                "syllabus": code,
            }
        )
    return out


def parse_chem_catalogue(text: str) -> list[dict]:
    rows = re.findall(
        r"(?m)^(S\d\.\d+|R\d\.\d+)\s*\n(Shared(?: \+ HL)?|HL only)\s*\n([^\n]+)",
        text,
    )
    out = []
    for code, level, title in rows:
        cluster = re.match(r"[SR]\d", code, re.I).group(0)
        out.append(
            {
                "code": code,
                "level_label": level,
                "title": fix_title(title),
                "node_id": node_id_chem(code),
                "subject": "chemistry",
                "cluster": cluster,
                "syllabus": code,
            }
        )
    return out


def enrich_summaries(topics: list[dict], text: str):
    """Pull the multi-line learning-focus blurb under each catalogue title when present."""
    for t in topics:
        # After the title line, prose until "Questions p." 
        pat = (
            re.escape(t["code"])
            + r"\s*\n"
            + re.escape(t["level_label"])
            + r"\s*\n"
            + re.escape(t["title"].split(":")[0][:20]).replace(r"\ ", r"\s+")
        )
        # Simpler: find "Questions p." blocks near the code
        m = re.search(
            rf"(?s){re.escape(t['code'])}\s*\n{re.escape(t['level_label'])}\s*\n(.+?)Questions p\.",
            text,
        )
        if not m:
            t["summary"] = t["title"] + "."
            t["tags"] = []
            continue
        blurb = clean_prompt(m.group(1))
        # Drop the title itself if repeated at start.
        if blurb.lower().startswith(t["title"].lower()[:12].lower()):
            # remove first sentence-ish
            blurb = re.sub(r"^[^.]+\.\s*", "", blurb, count=1) or blurb
        if len(blurb) > 320:
            blurb = blurb[:317].rstrip() + "…"
        t["summary"] = blurb or (t["title"] + ".")
        words = re.findall(r"[A-Za-z][A-Za-z\-]{3,}", t["title"])
        t["tags"] = [w.lower() for w in words[:6]]


# Topic links that are not just the next item in the same syllabus list.
# Source list: content/connections.json
def load_extra_edges() -> list[dict]:
    path = CONTENT / "connections.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    out = []
    for row in rows:
        edge = {"from": row["from"], "to": row["to"], "type": row["type"]}
        note = str(row.get("note") or "").strip()
        if note:
            edge["note"] = note
        out.append(edge)
    return out



def build_graph(topics: list[dict]) -> dict:
    subjects = [
        {
            "id": "math",
            "name": "Math AA HL",
            "short": "Math",
            "clusters": [
                {"id": "num", "name": "Number"},
                {"id": "fun", "name": "Functions"},
                {"id": "geo", "name": "Geometry"},
                {"id": "sta", "name": "Statistics"},
                {"id": "cal", "name": "Calculus"},
            ],
        },
        {
            "id": "physics",
            "name": "Physics HL",
            "short": "Physics",
            "clusters": [
                {"id": "A", "name": "Motion"},
                {"id": "B", "name": "Matter"},
                {"id": "C", "name": "Waves"},
                {"id": "D", "name": "Fields"},
                {"id": "E", "name": "Nuclear"},
            ],
        },
        {
            "id": "chemistry",
            "name": "Chemistry HL",
            "short": "Chemistry",
            "clusters": [
                {"id": "S1", "name": "Models"},
                {"id": "S2", "name": "Bonding"},
                {"id": "S3", "name": "Matter"},
                {"id": "R1", "name": "Energy"},
                {"id": "R2", "name": "Rates"},
                {"id": "R3", "name": "Mechanisms"},
            ],
        },
    ]
    # Topic mastery ratings from content/difficulty.json (1–4 catalogue levels).
    diff_path = CONTENT / "difficulty.json"
    topic_diff = json.loads(diff_path.read_text(encoding="utf-8")) if diff_path.exists() else {}

    nodes = []
    for t in topics:
        level = level_from_label(t["level_label"])
        spec = "current"
        nodes.append(
            {
                "id": t["node_id"],
                "subject": t["subject"],
                "cluster": t["cluster"],
                "title": t["title"],
                "syllabus": t["syllabus"],
                "level": level,
                "difficulty": int(topic_diff.get(t["syllabus"], 2)),
                "spec": spec,
                "summary": t.get("summary") or (t["title"] + "."),
                "tags": t.get("tags") or [],
            }
        )

    # The order of the syllabus within each cluster. Not a prerequisite: a topic
    # that is needed first stands in connections.json, with the reason.
    edges = []
    by_cluster: dict[tuple[str, str], list[dict]] = {}
    for n in nodes:
        by_cluster.setdefault((n["subject"], n["cluster"]), []).append(n)
    for (_subj, _cl), group in by_cluster.items():
        # Sort by syllabus code naturally
        group.sort(key=lambda n: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", n["syllabus"])])
        for a, b in zip(group, group[1:]):
            edges.append({"from": a["id"], "to": b["id"], "type": "next"})

    # Links that are not just "next syllabus item": within a subject, and across STEM.
    # Cross-subject edges need a note (build_site.py).
    ids = {n["id"] for n in nodes}
    for e in load_extra_edges():
        if e["from"] not in ids or e["to"] not in ids:
            continue
        # Avoid duplicate undirected pairs, including the syllabus chain above.
        if any({e["from"], e["to"]} == {x["from"], x["to"]} for x in edges):
            continue
        edges.append(e)

    return {
        "specs": {
            "math": {"label": "Math AA HL", "first_assessment": 2021},
            "physics": {"label": "Physics HL", "first_assessment": 2025},
            "chemistry": {"label": "Chemistry HL", "first_assessment": 2025},
        },
        "subjects": subjects,
        "nodes": nodes,
        "edges": edges,
    }


# A line that only goes on with the answer: digits and signs, no words ("7 15", "(x − 2)").
_ANSWER_GOES_ON = re.compile(r"[\d\s.,;:()\[\]{}|+\-−±×⋅/=<>≤≥√π∞∪∩%]*(?:[^\W\d_](?![^\W\d_])[\d\s.,;:()\[\]{}|+\-−±×⋅/=<>≤≥√π∞∪∩%]*)*$")


def split_answer(body: str) -> tuple[str, str]:
    """(answer, reasoning). An answer with a fraction, a root or an open bracket
    runs on over the next lines of the PDF text."""
    am = re.search(r"Answer:\s*(.+?)(?:\n|$)", body)
    if not am:
        return "", body
    answer, rest = am.group(1), body[am.end():].strip().split("\n")
    while rest and rest[0].strip():
        t = build_site.plain(answer)
        cut = (sum(map(t.count, "([{")) > sum(map(t.count, ")]}"))
               or re.search(r"[=(\[,+\-/×⋅^√]\s*$", t))
        if not cut and not _ANSWER_GOES_ON.match(build_site.plain(rest[0]).strip()):
            break
        answer += " " + rest.pop(0).strip()
    return clean_prompt(answer), "\n".join(rest).strip()


def parse_solution_map(text: str, header_re: re.Pattern) -> dict[tuple[str, str], dict]:
    blocks = parse_blocks(text, header_re)
    out = {}
    for b in blocks:
        code, num = b["code"], b["num"]
        body = b["body"]
        answer, reason = split_answer(body)
        reason = clean_prompt(reason)
        # Split into solution steps by sentences (keep compact).
        steps = []
        if reason:
            parts = re.split(r"(?<=[.?])\s+", reason)  # all of them, and not at 4!
            steps = [p.strip() for p in parts if p.strip()]
        if not steps:
            steps = [f"The answer is {answer}."] if answer else ["See the worked solution in the source book."]
        out[(code, num)] = {
            "answer": answer,
            "solution": steps,
            "hint": first_sentence(reason) if reason else f"Aim for the answer {answer}." if answer else "Review the key idea for this topic.",
            "title": clean_prompt(b.get("title") or ""),
            "level_tag": b.get("tag") or "",
        }
    return out


def classify_and_build_question(
    *,
    qid: str,
    node_id: str,
    code: str,
    num: str,
    prompt: str,
    kind: str,
    sol: dict | None,
    choices: list[dict] | None,
) -> dict | None:
    n = int(num)
    diff = difficulty_from_num(n)
    prompt = clean_prompt(prompt)
    prompt = re.sub(r"\s*Solution p\.\s*\d+\s*$", "", prompt, flags=re.I).strip()
    if not prompt:
        return None

    sol = sol or {
        "answer": "",
        "solution": ["Work carefully from the definitions in this topic."],
        "hint": "Identify what the question is asking for before computing.",
    }

    base = {
        "id": qid,
        "node": node_id,
        "difficulty": diff,
        "minutes": minutes_from_diff(diff),
        "prompt": prompt,
        "hints": [sol["hint"]],
        "solution": sol["solution"],
        "misconceptions": [],
    }

    if kind == "mc" or (choices and len(choices) >= 2):
        if not choices or len(choices) < 2:
            return None
        ans = (sol.get("answer") or "").strip()
        letter = None
        m = re.match(r"^([A-D])\b", ans, re.I)
        if m:
            letter = m.group(1).upper()
        built = []
        for c in choices:
            item = {"text": c["text"]}
            if letter and c["letter"].upper() == letter:
                item["correct"] = True
            else:
                item["why"] = "Not the best match for the stem; compare with the correct option."
            built.append(item)
        if not any(c.get("correct") for c in built):
            # Fallback: mark first choice correct only if answer empty — skip instead.
            if letter:
                # Letter not found among choices
                return None
            return None
        # Ensure wrong choices have why
        for c in built:
            if not c.get("correct"):
                c.setdefault("why", "Does not satisfy the conditions in the stem.")
        base.update({"format": "mcq", "skill": "concept", "choices": built})
        return base

    answer_text = (sol.get("answer") or "").strip()
    if not answer_text:
        # Still import as short with unknown answer from prompt? Skip — ungradable.
        return None

    # Strip leading "A:" style from non-mc solutions that reuse letter form.
    numeric = parse_numeric_answer(answer_text)
    if numeric and kind != "force_short":
        place = asked_precision(prompt, numeric["value"])
        if place:
            numeric.pop("tol", None)
            numeric["abs"] = place
        base.update(
            {
                "format": "numeric",
                "skill": "calculation",
                "answer": numeric,
            }
        )
        return base

    base.update(
        {
            "format": "short",
            "skill": "calculation" if re.search(r"\d", answer_text) else "concept",
            "answer": {"text": answer_text, "accept": short_accepts(answer_text, prompt)},
        }
    )
    return base


def import_math(text: str, topics: list[dict]) -> list[dict]:
    by_code = {t["code"]: t for t in topics}
    # Solutions appear in the Solutions half; questions in Questions half.
    # Split roughly on first "solutions |" page banner for unit 1.
    sol_re = re.compile(
        r"Q(?P<code>\d+\.\d+)\.(?P<num>\d{2})\s+(?P<diff>Easy|Medium|Hard)\s*\|\s*(?P<title>[^\n]+)",
    )
    q_re = re.compile(
        r"Q(?P<code>\d+\.\d+)\.(?P<num>\d{2})\s+(?P<mode>NC|GDC)\s+Solution p\.\s*\d+",
    )
    sols = parse_solution_map(text, sol_re)
    q_blocks = parse_blocks(text, q_re, trim_solutions=True)
    questions = []
    seen = set()
    for b in q_blocks:
        code, num = b["code"], b["num"]
        key = (code, num)
        if key in seen:
            continue
        seen.add(key)
        topic = by_code.get(code)
        if not topic:
            continue
        body = b["body"]
        # Prompt is body until next Q of same pattern already split; trim section headers.
        prompt = body
        # Math questions are almost never MC in this book.
        q = classify_and_build_question(
            qid=f"{topic['node_id']}-{num}",
            node_id=topic["node_id"],
            code=code,
            num=num,
            prompt=prompt,
            kind="short",
            sol=sols.get(key),
            choices=None,
        )
        if q:
            questions.append(q)
    return questions


def import_science(text: str, topics: list[dict], subject: str) -> list[dict]:
    by_code = {t["code"]: t for t in topics}
    if subject == "physics":
        q_re = re.compile(
            r"Q(?P<code>[A-E]\.\d+)\.(?P<num>\d{2})\s+(?P<tag>Shared|AHL)\s*\|\s*(?P<kind>MC|Short answer)\s+Solution p\.\s*\d+",
        )
        sol_re = re.compile(
            r"Q(?P<code>[A-E]\.\d+)\.(?P<num>\d{2})\s+(?P<diff>Easy|Medium|Hard)\s*\|\s*(?P<tag>Shared|AHL)\s*\|\s*(?P<title>[^\n]+)",
        )
    else:
        q_re = re.compile(
            r"Q(?P<code>S\d\.\d+|R\d\.\d+)\.(?P<num>\d{2})\s+(?P<tag>Shared|HL)\s*\|\s*(?P<kind>MC|Short answer)\s+Solution p\.\s*\d+",
        )
        sol_re = re.compile(
            r"Q(?P<code>S\d\.\d+|R\d\.\d+)\.(?P<num>\d{2})\s+(?P<diff>Easy|Medium|Hard)\s*\|\s*(?P<tag>Shared|HL)\s*\|\s*(?P<title>[^\n]+)",
        )

    sols = parse_solution_map(text, sol_re)
    q_blocks = parse_blocks(text, q_re, trim_solutions=True)
    questions = []
    seen = set()
    for b in q_blocks:
        code, num = b["code"], b["num"]
        key = (code, num)
        if key in seen:
            continue
        seen.add(key)
        topic = by_code.get(code)
        if not topic:
            continue
        kind = (b.get("kind") or "").lower()
        body = b["body"]
        choices = split_mc_choices(body) if kind == "mc" else None
        prompt = body
        if choices:
            # Prompt is text before first choice.
            prompt = body[: choices[0]["start"]]
        q = classify_and_build_question(
            qid=f"{topic['node_id']}-{num}",
            node_id=topic["node_id"],
            code=code,
            num=num,
            prompt=prompt,
            kind="mc" if kind == "mc" else "short",
            sol=sols.get(key),
            choices=choices,
        )
        if q:
            questions.append(q)
    return questions


def remap_legacy_questions() -> dict[str, list[dict]]:
    """Load existing hand-authored questions and remapa node ids."""
    out = {"math": [], "physics": [], "chemistry": []}
    for subject in out:
        path = CONTENT / "questions" / f"{subject}.json"
        if not path.exists():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        # Only keep legacy curated items whose ids don't look like catalogue imports.
        for q in data:
            node = q.get("node")
            qid = q.get("id") or ""
            if node in LEGACY_NODE_MAP:
                q = dict(q)
                q["node"] = LEGACY_NODE_MAP[node]
                # Avoid colliding with imported m-5-1-01 style ids.
                if re.fullmatch(r"[mpc]-[a-z0-9]+-\d{2}", q["id"]) or q["id"].count("-") <= 2:
                    q["id"] = "legacy-" + q["id"]
                out[subject].append(q)
            elif qid.startswith("legacy-"):
                out[subject].append(q)
    return out


def migrate_lessons():
    lessons_dir = CONTENT / "lessons"
    for old, new in LEGACY_NODE_MAP.items():
        src = lessons_dir / f"{old}.json"
        dst = lessons_dir / f"{new}.json"
        if not src.exists():
            continue
        lesson = json.loads(src.read_text(encoding="utf-8"))
        lesson["node"] = new
        dst.write_text(json.dumps(lesson, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        if src.resolve() != dst.resolve():
            src.unlink()
        print(f"migrated lesson {old} → {new}")


# Prompt text the PDF extraction flattened, fixed by hand and kept here so a
# re-import does not bring the old text back: question id -> (old, new) pairs.
# Applied after drop_question_headings.
_PROMPT_FIXES = {
    "m-5-1-01": [("/ℎare respectively 39 10 , 399 100 , 401 100 , 41 10 .",
                  "/ℎ are respectively 39/10, 399/100, 401/100, 41/10.")],
    "m-5-1-02": [("respectively − 16 5 , − 151 50 , − 149 50 , − 14 5 .",
                  "respectively −16/5, −151/50, −149/50, −14/5.")],
    "m-5-1-03": [("/ℎare respectively 71 10 , 701 100 , 699 100 , 69 10 .",
                  "/ℎ are respectively 71/10, 701/100, 699/100, 69/10.")],
}


def fix_prompts(questions: list[dict]) -> list[dict]:
    for q in questions:
        for old, new in _PROMPT_FIXES.get(q["id"], []):
            if old in q["prompt"]:
                q["prompt"] = q["prompt"].replace(old, new)
            elif new not in q["prompt"]:
                print(f"  warning: {q['id']}: prompt fix no longer matches; check it by hand")
    return questions


def keep_known(imported: list[dict], stored: list[dict]) -> list[dict]:
    """The questions to write: what content/questions holds stays as it is, with
    every repair, answer box and "hidden" mark; only questions with a new id are
    added. A new one whose text or answer came out damaged is added hidden."""
    known = {q["id"] for q in stored}
    out = list(stored)
    for q in imported:
        if q["id"] in known:
            continue
        faults = build_site.question_faults(q)
        if re.search(r"\d \d", build_site.plain((q.get("answer") or {}).get("text", ""))):
            faults.append("two numbers side by side in the answer")
        if faults:
            q = {**q, "hidden": "Import: " + "; ".join(faults)}
            print(f"  hidden {q['id']}: {'; '.join(faults)}")
        out.append(q)
    return out


def write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size:,} bytes)")


def main():
    # Snapshot legacy questions before overwrite.
    legacy = remap_legacy_questions()

    math_text = load_text("math")
    phys_text = load_text("physics")
    chem_text = load_text("chemistry")

    math_topics = parse_math_catalogue(math_text)
    phys_topics = parse_phys_catalogue(phys_text)
    chem_topics = parse_chem_catalogue(chem_text)
    enrich_summaries(math_topics, math_text)
    enrich_summaries(phys_topics, phys_text)
    enrich_summaries(chem_topics, chem_text)

    print(
        f"catalogue: math={len(math_topics)} physics={len(phys_topics)} chemistry={len(chem_topics)}"
    )

    graph = build_graph(math_topics + phys_topics + chem_topics)
    write_json(CONTENT / "graph.json", graph)

    math_q = import_math(math_text, math_topics)
    phys_q = import_science(phys_text, phys_topics, "physics")
    chem_q = import_science(chem_text, chem_topics, "chemistry")

    # Append remapped legacy items (skip if id already present).
    for subject, imported, extra in (
        ("math", math_q, legacy["math"]),
        ("physics", phys_q, legacy["physics"]),
        ("chemistry", chem_q, legacy["chemistry"]),
    ):
        have = {q["id"] for q in imported}
        for q in extra:
            if q["id"] not in have:
                imported.append(q)
        path = CONTENT / "questions" / f"{subject}.json"
        stored = json.loads(path.read_text(encoding="utf-8")) if path.exists() else []
        questions = keep_known(fix_prompts(drop_question_headings(imported)), stored)
        write_json(path, questions)
        print(f"  {subject}: {len(questions)} questions, {len(questions) - len(stored)} new")

    migrate_lessons()
    print("done. Next: python3 build_site.py")


if __name__ == "__main__":
    main()
