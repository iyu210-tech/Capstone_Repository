#!/usr/bin/env python3
"""Add completed questions 21-50 that content/questions does not already hold.

Reads the structured bank from the completed-work zip. A question already on
the site is left as it is. New prompts and solutions are written in the same
notation as the rest of the bank.

Run:  python3 scripts/import_additions.py /path/to/IB_HL_Completed_Questions_21-50.json
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import build_site  # noqa: E402
import importlib.util

_spec = importlib.util.spec_from_file_location("import_qbank", ROOT / "scripts" / "import_qbank.py")
imp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(imp)

CONTENT = ROOT / "content" / "questions"

SYMBOLS = {
    "pi": "π", "theta": "θ", "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ",
    "mu": "μ", "sigma": "σ", "lambda": "λ", "omega": "ω", "phi": "φ", "Phi": "Φ",
    "Delta": "Δ", "Pi": "Π", "ell": "ℓ", "varepsilon": "ε", "epsilon": "ε",
    "leq": "≤", "le": "≤", "geq": "≥", "ge": "≥", "ne": "≠", "neq": "≠",
    "times": "×", "cdot": "⋅", "div": "÷", "pm": "±", "approx": "≈",
    "infty": "∞", "ldots": "…", "cdots": "…", "circ": "°",
    "cup": "∪", "cap": "∩", "in": "∈", "notin": "∉", "setminus": "∖",
    "mid": "|", "equiv": "≡", "mapsto": "↦", "Rightarrow": "⇒",
    "sim": "∼", "angle": "∠", "varnothing": "∅",
    "to": "→",
}

FUNCS = {
    "sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan",
    "ln", "log", "min", "max", "lim", "exp",
}

DROP = {"displaystyle", "left", "right", "big", "bigl", "bigr", "Big", "Bigl", "Bigr"}
BIG = {"sum": "∑", "prod": "∏", "int": "∫"}

ONE_ARG = {"text", "mathrm", "mathbf", "mathit", "operatorname", "overline", "bar", "hat", "overrightarrow"}
TWO_ARG = {"frac", "dfrac", "tfrac", "binom"}


def read_group(s: str, i: int) -> tuple[str, int]:
    """Read one TeX argument starting at i. Returns (body, next index)."""
    while i < len(s) and s[i] == " ":
        i += 1
    if i >= len(s):
        return "", i
    if s[i] == "{":
        depth, j = 1, i + 1
        while j < len(s) and depth:
            if s[j] == "{":
                depth += 1
            elif s[j] == "}":
                depth -= 1
            j += 1
        return s[i + 1:j - 1], j
    if s[i] == "\\":
        m = re.match(r"\\([A-Za-z]+|.)", s[i:])
        return m.group(0), i + len(m.group(0))
    return s[i], i + 1


def frac(num: str, den: str) -> str:
    num, den = num.strip(), den.strip()
    simple = re.fullmatch(r"[A-Za-z0-9π∞ℓ.]+", num) and re.fullmatch(r"[A-Za-z0-9π∞ℓ.]+", den)
    if simple:
        return f"{num}/{den}"
    return f"({num})/({den})"


def command(name: str, s: str, i: int) -> tuple[str, int]:
    if name in DROP:
        return "", i
    if name in SYMBOLS:
        return SYMBOLS[name], i
    if name in BIG:
        return BIG[name], i
    if name in FUNCS:
        return name, i
    if name in ("quad", "qquad"):
        return " ", i
    if name == "sqrt":
        index = ""
        if i < len(s) and s[i] == "[":
            end = s.index("]", i)
            index, i = s[i + 1:end], end + 1
        body, i = read_group(s, i)
        inner = latex_math(body)
        root = "√" if not index else ("∛" if index == "3" else f"√[{index}]")
        if re.fullmatch(r"[A-Za-z0-9πℓ.]+", inner):
            return root + inner, i
        return f"{root}({inner})", i
    if name in TWO_ARG:
        a, i = read_group(s, i)
        b, i = read_group(s, i)
        a, b = latex_math(a), latex_math(b)
        if name == "binom":
            return f"C({a}, {b})", i
        return frac(a, b), i
    if name in ONE_ARG:
        body, i = read_group(s, i)
        inner = latex_math(body)
        if name in ("text", "mathrm", "mathbf", "mathit", "operatorname"):
            return inner, i
        if name in ("overline", "bar"):
            return inner + "̄", i
        if name == "hat":
            return inner + "̂", i
        if name == "overrightarrow":
            return "→" + inner, i
    if name == "mathbb":
        body, i = read_group(s, i)
        return {"R": "ℝ", "Z": "ℤ", "N": "ℕ", "Q": "ℚ", "C": "ℂ"}.get(body.strip(), body), i
    raise ValueError(f"unknown command \\{name}")


def latex_math(s: str) -> str:
    out, i = [], 0
    while i < len(s):
        ch = s[i]
        if ch == "\\":
            m = re.match(r"\\([A-Za-z]+|.)", s[i:])
            if not m:
                raise ValueError(f"bad escape in {s!r}")
            name = m.group(1)
            i += len(m.group(0))
            if name in (",", ";", ":", " "):
                out.append(" ")
            elif name == "!":
                pass
            elif name in ("{", "}", "%", "_", "&", "#"):
                out.append(name)
            elif name == "\\":
                out.append(" ")
            else:
                text, i = command(name, s, i)
                out.append(text)
            continue
        if ch in "^_":
            body, i = read_group(s, i + 1)
            inner = latex_math(body)
            if ch == "^" and inner == "°":
                out.append("°")
            elif re.fullmatch(r"[0-9A-Za-zπ+−-]+", inner) and len(inner) == 1:
                out.append(ch + inner)
            else:
                out.append(f"{ch}({inner})")
            continue
        if ch == "-":
            out.append("−")
            i += 1
            continue
        if ch == "'":
            out.append("′")
            i += 1
            continue
        out.append(ch)
        i += 1
    text = "".join(out)
    text = text.replace("° C", "°C")
    text = re.sub(r"\b(sin|cos|tan|sec|csc|cot|ln|log|arcsin|arccos|arctan)(?=[A-Za-z0-9π√])", r"\1 ", text)
    text = re.sub(r"\)(?=[0-9A-Za-zπ√])", ") ", text)
    text = re.sub(r"(?<=[0-9A-Za-zπ)\]}|])\s*([=+×⋅])\s*", r" \1 ", text)
    text = re.sub(r"(?<=[0-9A-Za-zπ)\]}|])\s*([−])\s*(?=[0-9A-Za-zπ√(\[{|])", r" \1 ", text)
    text = re.sub(r"\s*([≤≥≠<>])\s*", r" \1 ", text)
    return re.sub(r" {2,}", " ", text).strip()


def html_table(block: str) -> str:
    """A markdown table as a small HTML table the prompt can show."""
    rows = []
    for line in block.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells and all(re.fullmatch(r":?-{3,}:?", c.replace(" ", "")) for c in cells):
            continue
        rows.append(cells)
    if not rows:
        return block
    def cell(text, tag):
        shown = latex_text(text).replace("\\", "/").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        return f"<{tag}>{shown}</{tag}>"
    head = "".join(cell(c, "th") for c in rows[0])
    body = "".join("<tr>" + "".join(cell(c, "td") for c in row) + "</tr>" for row in rows[1:])
    return f"<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"


def latex_text(s: str) -> str:
    """Turn a prompt or solution into the bank's notation."""
    if re.search(r"(?m)^\|", s):
        chunks, buf, table = [], [], []
        def flush_text():
            if buf:
                chunks.append(latex_text("\n".join(buf)))
                buf.clear()
        def flush_table():
            if table:
                chunks.append(html_table("\n".join(table)))
                table.clear()
        for line in s.splitlines():
            if line.strip().startswith("|"):
                flush_text()
                table.append(line)
            else:
                flush_table()
                buf.append(line)
        flush_text()
        flush_table()
        return " ".join(c for c in chunks if c)
    parts, i = [], 0
    while True:
        start = s.find("\\(", i)
        if start < 0:
            parts.append(s[i:])
            break
        parts.append(s[i:start])
        end = s.find("\\)", start + 2)
        if end < 0:
            raise ValueError(f"unclosed math in {s!r}")
        parts.append(latex_math(s[start + 2:end]))
        i = end + 2
    text = "".join(parts)
    text = text.replace("--", "−")
    return re.sub(r"[ \t]+", " ", text).strip()


def bars(s: str) -> str:
    """abs(x) as |x|, including a nested absolute value."""
    while True:
        m = re.search(r"\babs\s*\(", s)
        if not m:
            return s
        depth, j = 1, m.end()
        while j < len(s) and depth:
            if s[j] == "(":
                depth += 1
            elif s[j] == ")":
                depth -= 1
            j += 1
        s = s[:m.start()] + "|" + s[m.end():j - 1] + "|" + s[j:]


def answer_text(s: str) -> str:
    """The stored answer, in the notation the marker and the bank already use."""
    t = s.strip()
    t = t.replace("\\(", "").replace("\\)", "")
    if "\\" in t:
        t = latex_text(s) if "\\(" in s else latex_math(t)
    t = re.sub(r"\bacos\b", "arccos", t)
    t = re.sub(r"\basin\b", "arcsin", t)
    t = re.sub(r"\batan\b", "arctan", t)
    t = re.sub(r"\binfinity\b", "∞", t)
    t = re.sub(r"\bunion\b", "∪", t)
    t = re.sub(r"\bintersection\b", "∩", t)
    t = re.sub(r"(?<![A-Za-z])pi\b", "π", t)
    t = re.sub(r"(?<![A-Za-z])sqrt\b", "√", t)
    t = bars(t)
    t = re.sub(r"\btheta\b", "θ", t)
    t = re.sub(r"\balpha\b", "α", t)
    t = t.replace("<=", "≤").replace(">=", "≥").replace("!=", "≠")
    t = re.sub(r"(?<=\d)\s*x\s*(?=10\^)", " × ", t)
    t = re.sub(r"(?<![A-Za-z])\*(?![A-Za-z])", "×", t)
    t = t.replace("*", "×")
    t = re.sub(r"(\d)×(?=π|√|[A-Za-z(])", r"\1", t)
    t = t.replace("-", "−")
    t = re.sub(r"\s*∪\s*", " ∪ ", t)
    t = re.sub(r" {2,}", " ", t).strip()
    # √(…) is how the rest of the bank writes a root that is not a single symbol.
    t = re.sub(r"√\(", "√(", t)
    return t


def node_id(rec: dict) -> str:
    code = rec["learning_code"]
    if rec["subject"].startswith("Math"):
        a, b = code.split(".")
        return f"m-{a}-{b}"
    if rec["subject"] == "Physics":
        letter, num = code.split(".")
        return f"p-{letter.lower()}-{num}"
    section, num = code.split(".")
    return f"c-{section.lower()}-{num}"


def polish(text: str) -> str:
    """Notation the bank checks for: double angles, cubed units, spaced subtraction."""
    text = re.sub(r"\b(sin|cos|tan|sec|csc|cot)\s*([2-9])\s*([A-Za-zθ])\b", r"\1(\2\3)", text)
    text = text.replace("cm3", "cm³").replace("cm2", "cm²").replace("mm2", "mm²").replace("mm3", "mm³")
    text = re.sub(r"\b(cm|mm|km|m)\^([23])\b", lambda m: m.group(1) + m.group(2).translate(str.maketrans("23", "²³")), text)
    text = re.sub(r"(?<=\d) ?m3\b", " m³", text)
    text = re.sub(r"\bs−1\b", "s^(−1)", text)
    text = re.sub(r"∑\s*([A-Za-z])\s*=", r"the sum of \1 is", text)
    text = re.sub(r"(?<=[0-9A-Za-zπ)\]}|])\s*−\s*(?=[0-9A-Za-zπ√(])", " − ", text)
    return text


def polish_answer(text: str) -> str:
    """A typed × is read as the letter x, so answers multiply by juxtaposition."""
    return re.sub(r"\s*×\s*(?!\s*10\b)", "", polish(text))


def polish_question(q: dict) -> dict:
    q["prompt"] = polish(q["prompt"])
    q["hints"] = [polish(h) for h in q["hints"]]
    q["solution"] = [polish(s) for s in q["solution"]]
    answer = q.get("answer") or {}
    if "text" in answer:
        answer["text"] = polish_answer(answer["text"])
        answer["accept"] = [polish_answer(a) for a in answer.get("accept") or []]
    if answer.get("units"):
        answer["units"] = polish(answer["units"])
    return q


def build(rec: dict) -> dict:
    nid = node_id(rec)
    num = f"{rec['question_number']:02d}"
    prompt = latex_text(rec["question"])
    steps = [latex_text(step) for step in rec["worked_solution"] if step.strip()]
    if not steps:
        raise ValueError(f"{rec['question_id']}: no solution")
    answer = answer_text(rec["answer"])
    hint = imp.first_sentence(steps[0])
    q = imp.classify_and_build_question(
        qid=f"{nid}-{num}",
        node_id=nid,
        code=rec["learning_code"],
        num=num,
        prompt=prompt,
        kind="short",
        sol={"answer": answer, "solution": steps, "hint": hint},
        choices=None,
    )
    if not q:
        raise ValueError(f"{rec['question_id']}: could not build a question")
    return polish_question(q)


def subject_of(node: str) -> str:
    return {"m": "math", "p": "physics", "c": "chemistry"}[node[0]]


def merge(stored: list[dict], added: list[dict]) -> list[dict]:
    """Keep every stored question, and place each new one after its topic."""
    have = {q["id"] for q in stored}
    fresh = [q for q in added if q["id"] not in have]
    by_node: dict[str, list[dict]] = {}
    for q in fresh:
        by_node.setdefault(q["node"], []).append(q)
    for group in by_node.values():
        group.sort(key=lambda q: q["id"])
    out, seen = [], set()
    for i, q in enumerate(stored):
        out.append(q)
        nxt = stored[i + 1]["node"] if i + 1 < len(stored) else None
        if q["node"] not in seen and q["node"] != nxt and q["node"] in by_node:
            out.extend(by_node.pop(q["node"]))
        seen.add(q["node"])
    for group in by_node.values():
        out.extend(group)
    return out


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: python3 scripts/import_additions.py questions.json")
    bank = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    records = bank["questions"] if isinstance(bank, dict) else bank
    stored = {sub: json.loads((CONTENT / f"{sub}.json").read_text(encoding="utf-8"))
              for sub in ("math", "physics", "chemistry")}
    known = {q["id"] for rows in stored.values() for q in rows}
    added = {"math": [], "physics": [], "chemistry": []}
    hidden = 0
    for rec in records:
        nid = node_id(rec)
        qid = f"{nid}-{rec['question_number']:02d}"
        if qid in known:
            continue
        q = build(rec)
        faults = build_site.question_faults(q)
        if faults:
            q = {**q, "hidden": "Import: " + "; ".join(faults)}
            hidden += 1
            print(f"  hidden {q['id']}: {'; '.join(faults)}")
        added[subject_of(q["node"])].append(q)
    for sub, rows in added.items():
        if not rows:
            print(f"{sub}: nothing new")
            continue
        merged = merge(stored[sub], rows)
        path = CONTENT / f"{sub}.json"
        path.write_text(json.dumps(merged, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"{sub}: added {len(rows)} questions, bank now {len(merged)}")
    print(f"hidden {hidden}")


if __name__ == "__main__":
    main()
