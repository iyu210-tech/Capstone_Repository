"""Are long short answers marked on their parts, not word for word?

Runs shortMatch from docs/quiz.js under node (skipped if node is missing) on
hand-picked cases and on every long stored answer in content/questions.

Run:  python -m pytest tests/test_short_answers.py
"""

import json
import re
import shutil
import subprocess
import unicodedata
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(shutil.which("node") is None,
                                reason="node is not installed")

# Loads quiz.js with a stub window and answers [[given, answer, prompt, tol], ...].
RUNNER = r"""
const fs = require("fs"), vm = require("vm");
const box = { window: { Slime: { ui: {}, data: {}, store: {} } } };
vm.createContext(box);
vm.runInContext(fs.readFileSync("docs/quiz.js", "utf8"), box);
const cases = JSON.parse(fs.readFileSync(0, "utf8"));
const m = box.window.Slime.quiz.shortMatch;
process.stdout.write(JSON.stringify(cases.map(c => m(c[0], c[1], c[2], c[3]))));
"""


def marks(cases):
    out = subprocess.run(["node", "-e", RUNNER], input=json.dumps(cases),
                         capture_output=True, text=True, encoding="utf-8",
                         check=True, cwd=ROOT)
    return json.loads(out.stdout)


def question(qid):
    subject = {"m": "math", "p": "physics", "c": "chemistry"}[qid[0]]
    data = json.loads((ROOT / "content" / "questions" / f"{subject}.json").read_text(encoding="utf-8"))
    q = next(q for q in data if q["id"] == qid)
    return dict(q, answer={"text": WHOLE[qid], "accept": []}) if qid in WHOLE else q


# These were cut or flattened in the import. The tests below are about the
# marking, so they use the whole answers.
WHOLE = {
    "m-5-6-41": "x = arcsin √(2/3) or x = π − arcsin √(2/3)",
    "m-5-12-39": "First derivative exists for p > 1, with value 0. Second derivative exists for p ≥ 2: "
                "it is 2 if p = 2, and 0 if p > 2",
    "p-e-3-15": "(20.0 s⁻¹, 12.0 min)",
}


def test_own_words_for_a_multi_part_answer():
    q = question("p-a-1-34")
    a, p = q["answer"], q["prompt"]
    assert marks([
        ["t = 1.67 s; height 6.38 m; both balls are moving downwards.", a, p],
        ["t = 1.67 s, height 6.38 m, both balls moving downwards", a, p],
        ["t = 1.67 s at a height of 6.38 m; both balls moving downward", a, p],
    ]) == [True, True, True]


def test_a_wrong_part_is_still_wrong():
    q = question("p-a-1-34")
    a, p = q["answer"], q["prompt"]
    assert marks([
        ["t = 1.67 s, height 6.83 m, both balls moving downwards", a, p],
        ["t = 1.67 s, height 6.38 m, both balls moving upwards", a, p],
        ["t = 1.67 s, height 6.38 m, both balls not moving downwards", a, p],
        ["6.38 m, 1.67 s, both balls moving downwards", a, p],
        ["downwards", a, p],
    ]) == [False, False, False, False, False]


def test_labels_choices_and_not():
    swap = {"text": "X is Ni; Y is Cu; both ions are [Ar] 3d8.", "accept": []}
    swap_p = "Identify X and Y."
    pick = {"text": "f decreases on the interval, from 9 to 4", "accept": []}
    pick_p = "Find f(1) and f(3). State whether f increases or decreases on the interval."
    catch = {"text": "Smallest separation 8.67 m at 5.33 s; A does not catch B", "accept": []}
    catch_p = "Find the smallest separation of A and B and when it happens. Does A catch B?"
    assert marks([
        ["X is Ni, Y is Cu, both ions [Ar] 3d8", swap, swap_p],
        ["X is Cu, Y is Ni, both ions [Ar] 3d8", swap, swap_p],
        ["f decreases on this interval, going from 9 to 4", pick, pick_p],
        ["f increases on this interval, going from 9 to 4", pick, pick_p],
        ["f increases then decreases on the interval, from 9 to 4", pick, pick_p],
        ["smallest separation 8.67 m at 5.33 s, A doesn't catch B", catch, catch_p],
        ["smallest separation 8.67 m at 5.33 s, A catches B", catch, catch_p],
    ]) == [True, False, True, False, False, True, False]


def test_opposites_signs_and_primes():
    """The reviewer's wrong answers stay wrong; the same answers typed on a
    plain keyboard (>=, pi, f') are still right."""
    cases = []
    for qid, given, right in [
        ("m-5-7-21", "f''(3) = 6, concave up", True),
        ("m-5-7-21", "f''(3) = 6, concave down", False),
        ("m-5-7-21", "f''(3) = 6, concave up or down", False),
        ("m-5-7-21", "f'(3) = 6, concave up", False),
        ("m-5-2-29", "positive on (-inf, 3), negative on (3, inf)", True),
        ("m-5-2-29", "negative on (-inf, 3), positive on (3, inf)", False),
        ("m-5-2-29", "positive or negative on (-inf, 3), negative on (3, inf)", False),
        ("m-5-2-29", "positive on (inf, 3), negative on (3, inf)", False),
        ("m-5-2-45", "(a) k >= 2; (b) (7pi/6, 11pi/6)", True),
        ("m-5-2-45", "(a) k <= 2; (b) (7pi/6, 11pi/6)", False),
        ("m-5-2-45", "(a) k >= 2; (b) (7/6, 11/6)", False),
        ("m-5-2-41", "f'(x) > 0 for x != 2; f is strictly increasing on R", True),
        ("m-5-2-41", "f'(x) < 0 for x != 2; f is strictly increasing on R", False),
        ("m-5-2-41", "f'(x) > 0 for x != 2; f is strictly decreasing on R", False),
        ("p-a-2-33", "B moves at 3.23 m s-1, 38.3 south of east; the collision is elastic", False),
        ("c-s1-3-43", None, None),
    ]:
        if qid == "c-s1-3-43":
            q = question(qid)
            text = q["answer"]["text"]
            cases.append([text.replace("possible", "impossible", 1), q["answer"], q["prompt"]])
            right = False
        else:
            q = question(qid)
            cases.append([given, q["answer"], q["prompt"]])
        cases[-1].append(right)
    assert marks([c[:3] for c in cases]) == [c[3] for c in cases]


OPPOSITE = [("up", "down"), ("upwards", "downwards"), ("positive", "negative"), ("increasing", "decreasing"),
            ("increases", "decreases"), ("larger", "smaller"), ("greater", "less"), ("higher", "lower"),
            ("maximum", "minimum"), ("left", "right"), ("above", "below"), ("possible", "impossible"),
            ("elastic", "inelastic"), ("clockwise", "anticlockwise"), ("true", "false"), ("towards", "away")]
FLIP = {"<": ">", ">": "<", "≤": "≥", "≥": "≤"}


def test_every_long_stored_answer_rejects_flips():
    """The reviewer's sweep: swap one opposite word, say both ("up or down"),
    or flip one comparison sign, in every long stored answer. All are wrong."""
    swap = {}
    for a, b in OPPOSITE:
        swap[a], swap[b] = b, a
    wrong = []
    for subject in ("math", "physics", "chemistry"):
        data = json.loads((ROOT / "content" / "questions" / f"{subject}.json").read_text(encoding="utf-8"))
        for q in data:
            text = q.get("answer", {}).get("text", "")
            if q["format"] != "short" or not text or re.match(r"\s*[A-D]:\s", text):
                continue
            for m in re.finditer(r"[A-Za-z]+", text):
                o = swap.get(m.group(0).lower())
                if o:
                    for g in (o, m.group(0) + " or " + o):
                        wrong.append([text[:m.start()] + g + text[m.end():], q["answer"], q["prompt"]])
            for i, ch in enumerate(text):
                if ch in FLIP:
                    wrong.append([text[:i] + FLIP[ch] + text[i + 1:], q["answer"], q["prompt"]])
    assert len(wrong) > 200
    got = marks(wrong)
    assert [c[0] for c, r in zip(wrong, got) if r] == []


def test_short_and_numeric_answers_are_unchanged():
    assert marks([
        ["7.2e-4", {"text": "7.2 × 10−4", "accept": []}, "Write 0.00072 in scientific notation."],
        ["ionic", {"text": "ionic bonding", "accept": []}, "Name the bonding."],
        ["B", {"text": "B: parallel and distinct", "accept": []}, "Which describes the lines?"],
        ["parallel", {"text": "B: parallel and distinct", "accept": []}, "Which describes the lines?"],
    ]) == [True, False, True, False]


SMALL = re.compile(r"\b(the|and|are|is|was|were)\b", re.I)


def test_every_long_stored_answer():
    """Each long answer matches itself retyped (commas, no small words), and
    no longer matches once one of its numbers is changed."""
    retyped, changed = [], []
    for subject in ("math", "physics", "chemistry"):
        data = json.loads((ROOT / "content" / "questions" / f"{subject}.json").read_text(encoding="utf-8"))
        for q in data:
            text = q.get("answer", {}).get("text", "")
            if q["format"] != "short" or not text or re.match(r"\s*[A-D]:\s", text):
                continue
            retyped.append([SMALL.sub("", text.replace(";", ",")), q["answer"], q["prompt"]])
            if re.search(r"\d", text):
                changed.append([re.sub(r"\d+(?:\.\d+)?", lambda m: m.group(0) + "7", text, count=1),
                                q["answer"], q["prompt"]])
    assert len(retyped) > 250
    ok = marks(retyped)
    assert [c[1]["text"] for c, r in zip(retyped, ok) if not r] == []
    wrong = marks(changed)
    assert [c[1]["text"] for c, r in zip(changed, wrong) if r] == []


def test_maths_is_exact():
    """Round 3: the reviewer's wrong answers. A minus, =, a bracket, a letter,
    an extra "not" or "or", ∩ for ∪, = for ≈ or ( ) for | | is a different
    answer. The same answers typed right on a plain keyboard still pass."""
    cases = []
    for qid, given, right in [
        ("m-5-3-46", "b = -2, c = a", False),                     # minus before a letter dropped
        ("m-5-3-46", "b = -2, c = -a", True),
        ("m-5-3-46", "b = -2, c = -b", False),                    # letter changed
        ("m-5-2-27", "(pi, 0) U (pi, 2pi)", False),
        ("m-5-2-27", "(-pi, 0) U (pi, 2pi)", True),
        ("m-5-2-27", "(-pi, 0) ∩ (pi, 2pi)", False),              # ∪ and ∩ swapped
        ("m-5-6-27", "f'(x) = -e^x (x-1)^2; f'(2) = -e^-2", False),
        ("m-5-6-27", "f'(x) = -e^-x (x-1)^2; f'(2) = -e^-2", True),
        ("m-5-6-27", "f'(x) = -e^(-x)(x - 1)^2, f'(2) = -e^(-2)", True),
        ("m-1-7-11", "x != 1, 3", False),                         # = typed as != or ≠
        ("m-1-7-11", "x ≠ 1, 3", False),
        ("m-1-7-11", "x = 1, 3", True),
        ("m-1-7-11", "x = 1 or 3", True),                         # the solutions, joined by "or"
        ("m-1-7-11", "x = 1 or 4", False),
        ("m-2-2-04", "(1, inf) \\ {4}", False),                    # [ typed as (
        ("m-2-2-04", "[1, infinity) \\ {4}", True),
        ("m-5-1-25", "The limit is not 6; it does not equal f(3) = 10.", False),  # extra "not"
        ("m-5-1-25", "The limit is 6, it isn't equal to f(3) = 10", True),
        ("m-5-1-25", "The limit is 6; it does equal f(3) = 10.", False),          # "not" dropped
        ("m-5-1-50", "a = 4, b = -6; -Y ≈ 13.8", False),          # minus inserted
        ("m-5-1-50", "a = 4, b = 6; Y ≈ 13.8", False),            # minus before a number dropped
        ("m-5-1-50", "a = -6, b = 4; Y ≈ 13.8", False),           # two values swapped
        ("m-5-1-50", "a = 4, b = -6; Y = 13.8", False),           # = for ≈
        ("m-5-1-50", "a = 4, b = -6, Y ~= 13.8", True),
        ("m-1-14-10", "3i, -3i", True),                           # the formula, worked out
        ("m-1-14-10", "z = 3i or z = -3i", True),
        ("m-1-14-10", "z = 3e^(i(pi+2pi k)/2), k = 0, 1", True),
        ("m-1-14-10", "3, -3", False),
        ("m-1-14-10", "3i", False),
        ("m-5-6-41", "x = arcsin sqrt(2/3) and x = pi - arcsin sqrt(2/3)", False),
        ("m-5-6-41", "x = arcsin sqrt(2/3) or x = pi - arcsin sqrt(2/3)", True),
        ("m-5-6-41", "x = arcsin sqrt2/3 or x = pi - arcsin sqrt2/3", False),  # the root covers 2/3
        ("m-5-8-40", "For a <= 0: a minimum at (0, 0). For a > 0: a maximum at (0, 0), "
                     "and minima at (+-sqrt(a), a^2).", False),
        ("m-5-8-40", "For a <= 0: a minimum at (0, 0). For a > 0: a maximum at (0, 0), "
                     "and minima at (+-sqrt(a), -a^2).", True),
        ("m-5-15-33", "ln(sec x + 2) + C", False),                # ( ) for | |
        ("m-5-15-33", "ln|sec x + 2| + C", True),
        ("m-3-14-04", "r = (1, 2, -1) + lambda(3, -2, 6), lambda in R", True),
        ("m-3-14-04", "r = (1, 2, -1) + lambda(3, 2, 6), lambda in R", False),
        ("p-a-1-24", "6.93 m s^-1; 40.6 degrees below the horizontal", True),
        ("p-a-5-27", "v = 0.800c, delta tau = 1.80 mu s", True),
        ("p-a-5-27", "v = -0.800c, delta tau = 1.80 mu s", False),
        ("c-s1-3-28", "Four frequencies, for example B -> A and D -> C have the same frequency", True),
        ("c-s1-3-28", "Four frequencies, for example A -> B and D -> C have the same frequency", False),
        ("m-5-12-36", "Both one-sided quotients tend to infinity; no finite derivative exists at zero.", True),
        ("m-5-12-36", "Both one-sided quotients tend to -infinity; no finite derivative exists at zero.", False),
    ]:
        q = question(qid)
        cases.append([given, q["answer"], q["prompt"], right])
    got = marks([c[:3] for c in cases])
    assert [c[0] for c, r in zip(cases, got) if r != c[3]] == []


def test_spoken_and_plain_keyboard_forms():
    """Each word read as maths: approx(imately), deg/degree(s), alpha, delta,
    theta, lambda, mu, tau, omega, zero to ten, can't and won't."""
    sym = {"text": "θ = 30∘ and ω = 2.0 rad s−1, α ≈ 0.5, τ = 3 𝜇s", "accept": []}
    count = {"text": "Two roots if k < 4; none if k > 4", "accept": []}
    neg = {"text": "The ball cannot reach the top; it will not stop", "accept": []}
    p = "State the values."
    assert marks([
        ["theta = 30 degrees and omega = 2.0 rad s^-1, alpha approximately 0.5, tau = 3 mu s", sym, p],
        ["theta = 30 deg and omega = 2.0 rad s-1, alpha approx 0.5, tau = 3 mu s", sym, p],
        ["theta = 30 degree, omega = 2.0 rad s^-1, alpha ~= 0.5, tau = 3 mu s", sym, p],
        ["theta = 30 degrees and omega = 2.0 rad s^-1, alpha = 0.5, tau = 3 mu s", sym, p],
        ["theta = 30 degrees and omega = 2.0 rad s^-1, alpha approx 0.5, tau = 3 s", sym, p],
        ["2 roots if k < 4, no roots if k > 4", count, p],
        ["two roots if k < 4; one root if k > 4", count, p],
        ["The ball can't reach the top; it won't stop", neg, p],
        ["The ball can reach the top; it won't stop", neg, p],
        ["The ball can't reach the top; it will stop", neg, p],
    ]) == [True, True, True, False, False, True, False, True, False, False]


# A stored number with a unit is checked as a number (answerNumber in quiz.js).
NUMBER = re.compile(r"^([-+]?) ?(\d+(?:\.\d+)?)(?: ?[x*] ?10 ?\^? ?\(?([-+]?\d{1,3})\)?)?"
                    r"((?: [A-Za-zµμΩÅ°%]+(?:-?\d+)?\.?)*)$")
MATH_ITALIC = "[\U0001D400-\U0001D7FF]"
ASCII = [("−", "-"), ("×", " x "), ("⋅", "*"), ("′", "'"), ("≤", "<="), ("≥", ">="), ("≠", "!="),
         ("π", " pi "), ("√", "sqrt "), ("∞", "inf"), ("∪", " U "), ("∖", " \\ "), ("±", "+-"),
         ("→", "->"), ("∈", " in "), ("≈", "~="), ("∘", " degrees "), ("λ", " lambda "), ("μ", " mu "),
         ("ω", " omega "), ("θ", " theta "), ("τ", " tau "), ("α", " alpha "), ("Δ", " delta ")]
NOT_BEFORE = re.compile(r"(?:not|none|never|nor|without|nothing|the|and|are|was|were|for|with|from|that"
                        r"|this|then|than|its|has|have|had|into|each|also|which|there|does|did|can|will"
                        r"|been)$", re.I)


def long_parts_answers():
    """(plain text, answer, prompt) for every long stored answer marked on its parts."""
    out = []
    for subject in ("math", "physics", "chemistry"):
        data = json.loads((ROOT / "content" / "questions" / f"{subject}.json").read_text(encoding="utf-8"))
        for q in data:
            text = q.get("answer", {}).get("text", "")
            if q["format"] != "short" or not text or re.match(r"\s*[A-D]:\s", text):
                continue
            s = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text).replace("−", "-"))
            m = NUMBER.match(re.sub(r"[×⋅·]", "x", s).strip())
            if m and not re.search(r"(?:^| )(?:and|or|to|then|x)\b", m.group(4), re.I):
                continue
            t = re.sub(f"({MATH_ITALIC})(?={MATH_ITALIC}|[A-Za-z])", r"\1 ", text)
            # m² is typed m^2: NFKC alone would make it m2.
            t = re.sub("[⁰¹²³⁴-⁹⁺⁻]+", lambda m: "^(" + unicodedata.normalize("NFKC", m.group(0)) + ")", t)
            t = unicodedata.normalize("NFKC", re.sub(f"([A-Za-z])(?={MATH_ITALIC})", r"\1 ", t))
            # The stored text alone: "Y-Z" may be an extra accepted way to type "Y to Z".
            out.append((t, dict(q["answer"], accept=[]), q["prompt"]))
    return out


def same_solutions(stored, typed):
    """Is the changed text still the same answer? −0 is 0, and the solutions
    of one unknown ({2, −4}, x = 1, 3, x = 2 or x = 6) may stand in any order.
    A formula for complex roots with k = 0, ... is left out: another formula can
    give the same roots (test_typed_forms.py has the cases)."""
    if "k = 0, ..." in stored:
        return True
    typed = re.sub(r"−(?=0(?!\d|\.\d))", "", typed)
    if typed == stored:
        return True
    # √3 + √2 is the same value as √2 + √3, and "k ≠ 0 and k ≠ 1" does not
    # depend on which exclusion is written first.
    if unordered_same(stored, typed):
        return True
    names = set(re.findall(r"([A-Za-z]′?)\s*=", stored))
    if not (re.search(r"\{[^{}]*\}\.?$", stored) or len(names) == 1) or ";" in stored:
        return False
    def parts(s):
        s = re.sub(r"[A-Za-z]\s*=|m s ?(?:−1|\^\(−1\))|\.$", "", s)
        inside = re.search(r"\{(.*)\}", s)
        return (s[:inside.start()] if inside else "",
                sorted(re.sub(r"\s", "", x) for x in re.split(r",|\bor\b|\band\b", inside.group(1) if inside else s)))

    return parts(stored) == parts(typed)


def unordered_same(stored, typed):
    """True when the two texts differ only by the order of a sum or of 'and'."""
    def parts(s, sep):
        bits, buf, depth = [], [], 0
        i = 0
        while i < len(s):
            ch = s[i]
            if ch in "([{":
                depth += 1
            elif ch in ")]}":
                depth -= 1
            if depth == 0 and s.startswith(sep, i):
                bits.append("".join(buf).strip())
                buf = []
                i += len(sep)
                continue
            buf.append(ch)
            i += 1
        bits.append("".join(buf).strip())
        return bits

    def inside(s):
        out, i = [], 0
        while i < len(s):
            if s[i] in "([{":
                depth, j = 1, i + 1
                while j < len(s) and depth:
                    depth += (s[j] in "([{") - (s[j] in ")]}")
                    j += 1
                out.append(s[i] + norm(s[i + 1:j - 1]) + s[j - 1])
                i = j
            else:
                out.append(s[i])
                i += 1
        return "".join(out)

    def norm(s):
        s = inside(re.sub(r"\s+", "", s))
        chunks = []
        for piece in parts(s, "and"):
            terms = parts(piece, "+")
            if len(terms) > 1 and not any("=" in t or "<" in t or ">" in t for t in terms):
                piece = "+".join(sorted(terms))
            chunks.append(piece)
        return "and".join(sorted(chunks))

    return norm(stored) == norm(typed)


def test_every_long_stored_answer_maths_is_exact():
    """The round-3 sweep over the whole bank: each change below makes a wrong
    answer and none may pass; each answer typed on a plain keyboard (or with ^
    for its flattened powers) passes."""
    answers = long_parts_answers()
    assert len(answers) > 500
    right, wrong = [], []
    for t, a, p in answers:
        typed = t
        for x, y in ASCII:
            typed = typed.replace(x, y)
        right.append([typed, a, p])
        if "^(" not in t and " " in t:                            # C5H12O has no powers
            right.append([re.sub(r"([A-Za-z)\]])(?=\d|−[\dA-Za-z(])|(×\s?10)(?=−\d)", r"\1\2^", t), a, p])

        def at(i, n, r):
            s = t[:i] + r + t[i + n:]
            if not same_solutions(t, s):
                wrong.append([s, a, p])
        for m in re.finditer(r"−(?=\s?[A-Za-zπ√(])", t):
            at(m.start(), 1, "")                                  # minus before a letter dropped
        for m in re.finditer(r"−\s?(?=\d)", t):
            at(m.start(), len(m.group(0)), "")                    # minus before a number dropped
        for m in re.finditer(r"(?<![−\d.])(?:\d+(?:\.\d+)?|(?<![A-Za-z])[A-Za-z](?![A-Za-z]))", t):
            at(m.start(), 0, "−")                                 # minus inserted
        for m in re.finditer(r"=", t):
            at(m.start(), 1, "≠")
            at(m.start(), 1, "!=")
        for m in re.finditer(r"[()[\]]", t):
            at(m.start(), 1, {"(": "[", "[": "(", ")": "]", "]": ")"}[m.group(0)])
        for m in re.finditer(r"[∪∩]", t):
            at(m.start(), 1, "∩" if m.group(0) == "∪" else "∪")
        for m in re.finditer(r"(?<![A-Za-z])[A-Za-z](?![A-Za-z])", t):
            c = m.group(0).lower()                                # letter changed
            to = {"x": "y", "y": "x", "a": "b", "b": "a"}.get(c, chr((ord(c) - 96) % 26 + 97))
            at(m.start(), 1, to if m.group(0).islower() else to.upper())
        for m in re.finditer(r"(?<![A-Za-z])[A-Za-z]{3,}", t):
            if not NOT_BEFORE.match(m.group(0)):
                at(m.start(), 0, "not ")                          # extra "not"
        nums = list(re.finditer(r"(?<![\d.])\d+(?:\.\d+)?", t))
        for x, y in zip(nums, nums[1:]):
            if float(x.group(0)) != float(y.group(0)):            # two values swapped
                s = t[:x.start()] + y.group(0) + t[x.end():y.start()] + x.group(0) + t[y.end():]
                if not same_solutions(t, s):
                    wrong.append([s, a, p])
    assert len(wrong) > 8000
    ok = marks(right)
    assert [c[0] for c, r in zip(right, ok) if not r] == []
    got = marks(wrong)
    assert [c[0] for c, r in zip(wrong, got) if r] == []


def test_negation_typed_without_an_apostrophe():
    """Rebase review, must-fix 1: isnt, arent, doesnt, dont, cant and wont say
    "not" like isn't. So do fails to, unable to, lacks and nowhere, and
    anti-/counter- in front of a word. Each one here is wrong."""
    cases = []
    for qid, given, right in [
        ("p-a-1-34", "t = 1.67 s, height 6.38 m, both balls arent moving downwards", False),
        ("p-a-1-34", "t = 1.67 s, height 6.38 m, both balls fail to move downwards", False),
        ("p-a-1-34", "t = 1.67 s, height 6.38 m, both balls are nowhere moving downwards", False),
        ("p-a-1-34", "t = 1.67 s, height 6.38 m, both balls are hardly moving downwards", False),
        ("m-5-1-25", "The limit isnt 6; it does not equal f(3) = 10", False),
        ("m-5-1-25", "The limit is 6; it doesnt equal f(3) = 10", True),
        ("m-5-1-31", "k = 3; the limit isnt 5", False),
        ("m-5-1-31", "k = 3; the limit is 5", True),
        ("m-5-12-39", "First derivative doesnt exist for p > 1, with value 0. Second derivative "
                      "exists for p >= 2: it is 2 if p = 2, and 0 if p > 2", False),
        ("m-5-12-39", "First derivative is unable to exist for p > 1, with value 0. Second "
                      "derivative exists for p >= 2: it is 2 if p = 2, and 0 if p > 2", False),
        ("m-5-12-39", "First derivative exists for p > 1, with value 0. Second derivative "
                      "lacks for p >= 2: it is 2 if p = 2, and 0 if p > 2", False),
        ("m-5-12-39", "First derivative exists for p > 1, with value 0. Second derivative "
                      "exists for p >= 2: it is 2 if p = 2, and 0 if p > 2", True),
        ("m-5-16-29", "Integral 1/3; anti-derivative (ln x)^3/3 + C", True),
        ("m-5-16-29", "Integral 1/3; counter-derivative (ln x)^3/3 + C", False),
    ]:
        q = question(qid)
        cases.append([given, q["answer"], q["prompt"], right])
    turn = {"text": "The coil turns clockwise as seen from above", "accept": []}
    cases += [["The coil turns anti-clockwise as seen from above", turn, "Which way?", False],
              ["The coil turns counter-clockwise as seen from above", turn, "Which way?", False],
              ["The coil turns clockwise as seen from above", turn, "Which way?", True],
              ["The coil cant turn clockwise as seen from above", turn, "Which way?", False],
              ["The coil wont turn clockwise as seen from above", turn, "Which way?", False],
              ["The coil dont turn clockwise as seen from above", turn, "Which way?", False]]
    got = marks([c[:3] for c in cases])
    assert [c[0] for c, r in zip(cases, got) if r != c[3]] == []


def test_contrary_extra_words_and_linking_words():
    """Rebase review, must-fix 2: a second, contrary word ("local and global",
    "smaller and greater") is not a harmless extra word, and to, by, from,
    into, in and on carry meaning ("decreases by 1" is not "decreases to 1")."""
    cases = []
    for qid, given, right in [
        ("m-5-8-21", "Local and global maximum (1, 5); local minimum (3, 1)", False),
        ("m-5-8-21", "Local, global maximum (1, 5); local minimum (3, 1)", False),
        ("m-5-8-21", "Local maximum then global maximum (1, 5); local minimum (3, 1)", False),
        ("m-5-8-21", "Local maximum (1, 5), local minimum (3, 1)", True),
        ("m-5-8-21", "Answer: local maximum (1, 5), hence local minimum (3, 1)", True),
        ("m-5-8-24", "ln(2) - 1, x = 2", True),
        ("m-5-8-24", "ln 2 - 1, x = 2", True),
        ("m-5-8-24", "ln(2) - 1, x = 3", False),
        ("m-5-8-24", "ln(2) + 1, x = 2", False),
        ("m-5-1-49", "Bounds 0.1 and 1, respectively; smaller and greater spacing amplifies "
                     "measurement error.", False),
        ("m-5-1-49", "Bounds 0.1 and 1 respectively, smaller spacing amplifies measurement error", True),
        ("m-5-18-35", "y = 2/(2 - e^-x), for x > -ln 2; it decreases by 1 from above.", False),
        ("m-5-18-35", "y = 2/(2 - e^-x), for x > -ln 2; it decreases to 1 from below.", False),
        ("m-5-18-35", "y = 2/(2 - e^-x), for x > -ln 2; it decreases from 1 to above.", False),
        ("m-5-18-35", "y = 2/(2 - e^-x), for x > -ln 2; it decreases to 1 from above.", True),
        ("c-s1-5-27", "A and B; a 50.0% increase to A from C, so the sealed-sample claim is "
                      "inconsistent.", False),
        ("c-s1-5-27", "A and B; a 50.0% increase from A to C, so the sealed-sample claim is "
                      "inconsistent.", True),
        ("p-e-3-15", "(20.0 s-1, 12.0 h)", False),
        ("p-e-3-15", "(20.0 s-1, 12.0 m out)", False),
        ("p-e-3-15", "(20.0 s-1, 12.0 min)", True),
    ]:
        q = question(qid)
        cases.append([given, q["answer"], q["prompt"], right])
    got = marks([c[:3] for c in cases])
    assert [c[0] for c, r in zip(cases, got) if r != c[3]] == []


PAIRS = [("maximum", "minimum"), ("increasing", "decreasing"), ("increases", "decreases"), ("local", "global"),
         ("converges", "diverges"), ("true", "false"), ("odd", "even"), ("horizontal", "vertical"),
         ("positive", "negative"), ("upwards", "downwards"), ("up", "down"), ("left", "right"),
         ("greater", "less"), ("greater", "smaller"), ("larger", "smaller"), ("higher", "lower"), ("above", "below"),
         ("exothermic", "endothermic"), ("acidic", "basic"), ("strong", "weak"), ("concave", "convex"),
         ("clockwise", "anticlockwise"), ("continuous", "discontinuous"), ("valid", "invalid"),
         ("finite", "infinite"), ("possible", "impossible"), ("defined", "undefined"), ("same", "different"),
         ("same", "opposite"), ("high", "low"), ("fast", "slow"), ("long", "short"), ("large", "small"),
         ("more", "fewer"), ("more", "less"), ("always", "sometimes"), ("all", "some"), ("independent", "dependent"),
         ("open", "closed"), ("constant", "changing"), ("elastic", "inelastic"), ("parallel", "perpendicular"),
         ("real", "complex"), ("equal", "unequal"), ("absorbed", "released"), ("reactants", "products"),
         ("first", "second"), ("first", "last"), ("inner", "outer"), ("stable", "unstable"), ("upper", "lower"),
         ("directly", "inversely"), ("sufficient", "necessary"), ("exact", "approximate"), ("on", "off"),
         ("in", "out")]
NEGATORS = ["isnt", "doesnt", "arent", "dont", "cant", "wont", "nowhere", "hardly", "fails to", "unable to",
            "lacks"]
CONTRACT = {"is": "isnt", "are": "arent", "does": "doesnt", "do": "dont", "can": "cant", "will": "wont",
            "was": "wasnt", "were": "werent", "has": "hasnt", "have": "havent", "did": "didnt"}


def test_every_long_stored_answer_rejects_typed_negation_and_hedges():
    """The rebase reviewer's sweep over the whole bank: a negation typed
    without an apostrophe or as fails to / lacks / nowhere, anti-/counter- on
    a word, a contrary second word after and / then / a comma / both, by for
    to, from and to swapped, out of for into. None may pass."""
    swap = {}
    for a, b in PAIRS:
        swap.setdefault(a, []).append(b)
        swap.setdefault(b, []).append(a)
    wrong = []
    for t, a, p in long_parts_answers():
        def put(s):
            wrong.append([s, a, p])
        cuts = [0] + [m.end() for m in re.finditer(r"\s+", t)]
        for i in cuts:
            for w in NEGATORS:
                put(t[:i] + w + " " + t[i:])
        for m in re.finditer(r"\b(is|are|does|do|can|will|was|were|has|have|did)\b", t, re.I):
            put(t[:m.start()] + CONTRACT[m.group(1).lower()] + t[m.end():])
        for m in re.finditer(r"\b[A-Za-z]{4,}\b", t):
            for pre in ("anti-", "counter-"):
                put(t[:m.start()] + pre + t[m.start():])
        for m in re.finditer(r"(?<![A-Za-z-])([A-Za-z]+)(?![A-Za-z-])", t):
            for o in swap.get(m.group(1).lower(), []):
                w = m.group(1)
                for g in (w + " and " + o, "both " + w + " and " + o, w + " then " + o, w + ", " + o):
                    put(t[:m.start()] + g + t[m.end():])
                put(t[:m.start()] + o + t[m.end():])
        for m in re.finditer(r"\binto\b", t):
            put(t[:m.start()] + "out of" + t[m.end():])
        for m in re.finditer(r"\b(by|to)(?= [-−]?\s?\d)", t):
            put(t[:m.start()] + {"by": "to", "to": "by"}[m.group(1)] + t[m.end():])
        if re.search(r"\bfrom\b", t) and re.search(r"\bto\b", t):
            put(re.sub(r"\b(from|to)\b", lambda m: "to" if m.group(1) == "from" else "from", t))
    assert len(wrong) > 40000
    got = marks(wrong)
    assert [c[0] for c, r in zip(wrong, got) if r] == []
