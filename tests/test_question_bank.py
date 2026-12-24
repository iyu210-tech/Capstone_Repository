"""The question bank after the repair of what the PDF copying lost (powers,
fraction bars, roots, units, whole answers), and the build checks that keep
such a question from coming back."""

import json
import math
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import build_site  # noqa: E402

BANK = {q["id"]: q for path in sorted((ROOT / "content" / "questions").glob("*.json"))
        for q in json.loads(path.read_text(encoding="utf-8"))}
SHOWN_AGAIN = set()   # ids of hidden questions that were repaired without a picture
SHOWN = [q for q in BANK.values() if "hidden" not in q]
node = pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")


def text(qid, field="prompt"):
    q = BANK[qid]
    return build_site.plain(q[field] if field == "prompt" else " ".join(q[field]))


def test_no_shown_question_has_a_known_fault():
    assert [(q["id"], f) for q in SHOWN for f in build_site.question_faults(q)] == []


def test_a_hidden_question_keeps_its_id_and_says_why():
    hidden = [q for q in BANK.values() if "hidden" in q]
    assert len(BANK) >= 3497   # new questions are welcome, a lost one is not
    assert all(q["hidden"].strip() for q in hidden)
    # Their picture or an option was never copied. One may come back once it has it.
    for qid in ("m-1-15-18 m-2-3-01 m-2-3-02 m-2-3-03 m-4-2-01 m-4-2-02 m-4-2-03 m-4-2-04 m-4-2-05 m-4-2-06 p-a-1-07 p-a-2-11 "
                "p-a-3-08 p-a-4-10 p-a-5-13 p-b-3-18 p-b-4-15 p-b-5-10 p-c-1-08 p-c-2-07 p-d-1-09 p-d-4-09 p-e-3-12 p-e-5-07 "
                "c-s1-3-09 c-s2-2-10 c-r1-1-05 c-r2-2-11 c-r3-1-08").split():
        assert qid in BANK
        assert "hidden" in BANK[qid] or re.search("<(?:img|svg)", BANK[qid]["prompt"]) or qid in SHOWN_AGAIN, qid


def test_the_build_leaves_hidden_questions_out(monkeypatch):
    out = {}
    monkeypatch.setattr(build_site, "write_js", lambda name, var, data: out.update(data))
    build_site.build_content({t["id"] for t in json.loads((ROOT / "topics.json").read_text(encoding="utf-8"))})
    ids = {q["id"] for q in out["questions"]}
    assert ids == {q["id"] for q in SHOWN}
    assert not [q["id"] for q in out["questions"] if "hidden" in q]
    assert {n["id"] for n in out["nodes"]} == {q["node"] for q in out["questions"]}  # no empty topic


def text_of_answer(qid):
    return build_site.plain(BANK[qid]["answer"]["text"])


def q(**kw):
    return {"id": "m-9-9-01", "node": "m-9-9", "format": "short", "prompt": "Find x.", "hints": ["Begin."],
            "solution": ["Done."], "answer": {"text": "3", "accept": []}, **kw}


MCQ = [{"text": "one", "correct": True}, {"text": "two"}, {"text": "three"}, {"text": "four"}]


@pytest.mark.parametrize("bad, says", [
    (q(format="numeric", answer={"value": 1, "tol": 0.005, "units": "3"}), "unknown unit"),           # 1/3 cut to 1
    (q(format="numeric", answer={"value": 2, "tol": 0.005, "units": "-methylpropane"}), "unknown unit"),
    (q(format="numeric", answer={"value": 0, "tol": 0.005}), "needs an abs"),
    (q(answer={"text": "f(x) = 2(", "accept": []}), "stays open"),
    (q(answer={"text": "x =", "accept": []}), "cut off"),
    (q(format="mcq", choices=MCQ + [{"text": "five"}]), "5 choices"),
    (q(format="mcq", choices=MCQ[:3] + [{"text": "o ne"}]), "the same"),
    (q(format="mcq", choices=MCQ, hints=["C is correct: it is the third."]), "by letter"),
    (q(prompt="Use the histogram below to find the mode."), "picture"),
    (q(prompt="The graph shown has two zeros."), "picture"),
    (q(prompt="The graph of f is shown below. Find f(2)."), "picture"),
    (q(prompt="In the circuit shown below, find I."), "picture"),
    (q(format="numeric", answer={"value": 3, "tol": 0.005, "units": "m in"}), "unknown unit"),
    (q(answer={"text": "[1, 5", "accept": []}), "stays open"),
    (q(solution=["Its half-life is 12.0 m in."]), "instead of 'min'"),
    (q(solution=["The number of orders is 5!"]), "cut at '!'"),
    (q(prompt="Solve (x − 1)2 < 9."), "bracket is flat"),
])
def test_the_build_check_finds(bad, says):
    assert any(says in fault for fault in build_site.question_faults(bad))


def test_the_build_check_leaves_good_text_alone():
    good = [q(), q(prompt="A wave travels 8.00 m in B, taking 2 s."), q(prompt="Solve (x − 1)^2 < 9."),
            q(prompt="Is the curve above or below its tangent?"), q(solution=["There are 4! = 24 orders."]),
            q(format="mcq", choices=MCQ), q(format="numeric", answer={"value": 0, "abs": 0.01}),
            q(format="numeric", answer={"value": 5, "tol": 0.005, "units": "m s⁻¹"}),
            q(solution=["Together 5 × 4!"]), q(format="mcq", choices=MCQ[:2]),
            q(prompt='<img src="q.svg" alt="A histogram"> Use the histogram below to find the mode.')]
    good += [q(prompt=p) for p in (
        "The curve lies below the x-axis.", "Where the graph is below the line y = 2, shade.", "The curve is below y = 2 there.",
        "Use the figures below: mass 2.0 kg.", "The curve is shown to pass through (1, 2).")]
    good += [q(answer={"text": t, "accept": []}) for t in ("]1, 5]", "[1, 5[", "]1, 5[", "x ∈ ](1/2), 5[ or x = 7")]
    good += [q(format="numeric", answer={"value": 5, "tol": 0.005, "units": u}) for u in (
        "g cm⁻³|mA|kV|mV|mg|mm²|mL|GJ|Bq|kΩ|V m⁻¹|N m⁻²|cm⁻¹|J mol⁻¹|m³ s⁻¹|mol dm⁻³ min⁻¹|W m⁻² K⁻⁴|MeV c⁻²|m/s|"
        "%|°C|km h⁻¹|kJ mol⁻¹|dm⁶ mol⁻² s⁻¹|square units|L⊙").split("|")]
    assert [build_site.question_faults(x) for x in good] == [[]] * len(good)


@pytest.mark.parametrize("qid, value, shown", [
    ("m-4-5-01", 0.375, "3/8"), ("m-3-1-04", 37.69911184, "12𝜋 cm³"), ("m-3-2-09", 5.196152423, "3√3")])
def test_an_exact_answer_is_whole(qid, value, shown):
    a = BANK[qid]["answer"]
    assert a["value"] == pytest.approx(value) and build_site.plain(a["text"]) == build_site.plain(shown)


def test_prompts_ask_the_question_the_book_asked():
    assert text("m-2-10-07") == "Solve 3/(x - 2) = 1 over the reals."
    assert text("m-2-10-01") == "Solve 2^(x+1) = 8."
    assert text("m-2-15-01") == "Solve (x - 1)^2 < 9."
    assert "√((x + 2)(4 - x))" in text("m-2-2-07")
    assert build_site.plain(BANK["p-e-3-15"]["answer"]["text"]) == "(20.0 s-1, 12.0 min)"
    assert BANK["c-s3-2-07"]["answer"]["text"] == "2,2-dichlorobutane"


def test_a_printed_function_belongs_to_its_key():
    """The line on the screen, worked out as it stands, gives the stored answer."""
    def printed(qid, pattern):
        m = re.search(pattern, text(qid))
        assert m, text(qid)
        s = re.sub(r"(\d)(?=[a-z(])", r"\1*", m[1].replace("^", "**")).replace("ln", "math.log")
        s = re.sub(r"math\.log ?x", "math.log(x)", re.sub(r"\bsin x", "sin(x)", s))
        return lambda x: eval(s, {"math": math, "x": x, "sin": math.sin, "e": math.e, "f": lambda u: {1: 2}.get(u, 2 + 3 * (u - 1))})
    f = printed("m-5-8-24", r"f\(x\) = (.+?) for")
    best = max((f(k / 1000), k / 1000) for k in range(1, 9000))
    assert best == (pytest.approx(math.log(2) - 1), 2.0) and text_of_answer("m-5-8-24") == "ln 2 - 1"
    f = printed("m-5-13-21", r"lim_\{x→0\} (.+)\.$")
    assert f(1e-7) == pytest.approx(BANK["m-5-13-21"]["answer"]["value"], rel=1e-5) == 1.5
    f = printed("m-5-15-23", r"f\(x\) = (.+?)\. Find")
    assert (f(math.pi / 6 + 1e-6) - f(math.pi / 6 - 1e-6)) / 2e-6 == pytest.approx(math.sqrt(6) / 2 * math.log(2), rel=1e-6)
    assert text_of_answer("m-5-15-23") == "(√6/2) ln 2"
    # f(1) = 2 and f'(1) = 3, so near 1 f is the line 2 + 3(x - 1).
    f = printed("m-5-6-48", r"h\(x\) = (.+?)\. Find")
    assert (f(1 + 1e-6) - f(1 - 1e-6)) / 2e-6 == pytest.approx(BANK["m-5-6-48"]["answer"]["value"], rel=1e-4)
    assert text("m-1-2-11") == "Evaluate ∑_{r=4}^{15} (3r + (2))."


def test_no_flat_power_in_a_maths_prompt_or_answer():
    assert {q["id"]: build_site.flat_powers(q) for q in SHOWN if build_site.flat_powers(q)} == {}
    for bad in ("Calculate (3 × 104)(2 × 10^(−7)).", "Find f(x) = (x − 2) 2 + 3.", "Let f(x) = ex/(2 + e^x).",
                "Write z as rei(π/3).", "Evaluate ∫ 2 0 (4x^3 + 1) dx.", "Find ∫ sec2(2x) dx.", "y = 𝑥3 − 𝑥",
                "between y = 𝑥 4 and y = 𝑥 2.", "0 ≤ y ≤ 𝑒 𝑥 is rotated", "sin 2 x + cos^2 x = 1",
                "Evaluate i37.", "in eax(1 + bx)", "on exy + y = 2", "h(x) = ef(x) + 1", "6(1 − 3x)−3", "f(3)(x) = 2",
                "f(4)= −4f", "128πcm3", "2 m3 min−1", "f −1(29)", "f−1(x)", "log 125(25)", "log𝑥 16", "loga x + 1",
                "15 ∑ r=4 (3r + 2)", "∫ T 0 y dx", "of d dx ln x", "x2 + y2 = 4", "Solve z2 = 1 + i.", "Find z when z2 = 3 − 4i.",
                "Find all complex solutions of z2 = −9.", "y = x 3 m + 1", "y = x 3", "Write (i) (x − 2) 2, (ii) (x + 1) 3 in full."):
        assert build_site.flat_powers(q(prompt=bad)), bad
    assert build_site.flat_powers(q(answer={"text": "4 × 103"})) == ["× 103"]
    for good in ("Find u5 and S20.", "10 × 100 = 1000", "P3(x) = 2 − x", "(a) 6, at (1, 2)", "∫_0^2 x dx", "e and x, y",
                 "sin 2x = 1", "∫_1^e x ln x dx", "at x = 2, y 3 = 1", "x1 = 3 and x2 = 7 are roots", "Points (x1, y1) and (x2, y2)", "Let v2 be the final velocity.",
                 "The event e2", "on (0, 2π) 3 times", "Find f^(−1)(3) and f(3).", "log_5(25)", "∑_{r=4}^{15} (3r + 2)",
                 "d/dx ln x", "f(1) = 3", "g(x) = e^(ax)", "5 cm³ min⁻¹",
                 "In how many ways can (i) 3, (ii) 4 people sit?", "Line L1 and z2 = 1 + i", "Let z2 = 3 − i.", "The width x 3 m"):
        assert build_site.flat_powers(q(prompt=good)) == [], good


def test_a_product_of_powers_of_ten_gives_its_own_key():
    for n in ("04", "05", "06"):
        a, b, c, d = map(float, re.fullmatch(r"Calculate \((\S+) x 10\^\(?(-?\d+)\)?\)\((\S+) x 10\^\(?(-?\d+)\)?\)\. .*",
                                             text("m-1-1-" + n).replace("×", "x")).groups())
        key = build_site.plain(BANK["m-1-1-" + n]["answer"]["text"]).replace(" × 10^", "e").strip("()").replace("(", "")
        assert float(key) == pytest.approx(a * c * 10 ** (b + d))


def test_steps_state_the_right_formula():
    assert "f ′(x) = 4/(4x+3)" in text("m-5-6-06", "solution").replace("''", "′").replace("'", "′")
    assert "∫_4^(-2) f = -3" in text("m-5-11-21", "solution") and "2/4" not in text("m-5-11-21", "hints")
    assert "2^(n-1) and cn" in text("m-5-3-37", "hints")
    assert "C(6, 1)(3)^1 = 18" in text("m-1-9-02", "solution")
    assert "C(4, 4) = 1 all-blue" in text("m-1-10-10", "solution")
    assert "C(-2, 3)(-2)^3 = -4(-2)^3" in text("m-1-10-11", "hints")


def test_an_exact_number_answer_equals_its_written_form():
    """3/8 stands next to 0.375: the two must say the same."""
    seen = 0
    for x in SHOWN:
        a = x.get("answer") or {}
        m = re.fullmatch(r"(-?)(\d+)/(\d+)(?: [A-Za-z].*)?", build_site.plain(a.get("text", ""))) if x["format"] == "numeric" else None
        if m:
            seen += 1
            assert a["value"] == pytest.approx(int(m[1] + "1") * int(m[2]) / int(m[3])), x["id"]
    assert seen > 200


def test_multiple_choice_names_no_letters_and_hints_do_not_start_with_an_option():
    assert text("c-s2-1-05", "solution").startswith("Oppositely charged ions attract")
    assert "Recall the key ideas of" in text("c-s2-1-05", "hints")


def test_the_first_hint_stops_before_the_answer():
    assert text("m-1-2-01", "hints") == "u_12 = u_1 + (12 - 1)d = 7 + 11(5)."
    assert text("m-1-2-01", "solution").endswith("= 62.")


def room(qid):
    a = BANK[qid]["answer"]
    return a.get("abs", a.get("tol", 0) * abs(a["value"]))


def test_the_room_fits_the_place_the_question_asks_for():
    assert room("m-1-4-01") == 0.01      # 2205.00 to the nearest 0.01: 2200 is wrong
    assert room("m-1-2-04") == 0         # 820 counted exactly: 824 is wrong
    assert room("m-1-5-13") == 0.001     # 1.946 to three decimals
    assert room("m-4-5-01") > 0          # 0.375 keeps the usual half a percent


@node
def test_powers_and_indices_are_raised_and_lowered():
    cases = {
        "x^2 + 10^(−3)": "x<sup>2</sup> + 10<sup>−3</sup>",
        "e^(−x^2)": "e<sup>−x<sup>2</sup></sup>",
        "∫_{0}^{π/2} x dx": "∫<sub>0</sub><sup>π/2</sup> x dx",
        "log_2 (x), u_n^2, I_(n−1)": "log<sub>2</sub> (x), u<sub>n</sub><sup>2</sup>, I<sub>n−1</sub>",
        "2^((a+1)(b)) z": "2<sup>(a+1)(b)</sup> z",
        "f^(5)(0) = 1": "f<sup>(5)</sup>(0) = 1",
        "𝑥^𝑛𝑦": "𝑥<sup>𝑛</sup>𝑦",
        '<a href="a_b">x^2</a> <code>a_b^2</code>': '<a href="a_b">x<sup>2</sup></a> <code>a_b^2</code>',
        "x < 5^2 and y": "x < 5<sup>2</sup> and y",
        "(x^(2": "(x^(2",
        "no marks": "no marks",
    }
    out = subprocess.run(["node", str(ROOT / "tests" / "maths_harness.mjs")], input=json.dumps(list(cases)),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    assert json.loads(out) == list(cases.values())


@node
def test_every_raised_text_of_the_bank_is_closed():
    """No ^ or _ is left standing in what the site prints."""
    lines = []
    for x in SHOWN:
        lines += [x["prompt"], *x["hints"], *x["solution"], *[c["text"] for c in x.get("choices") or []],
                  (x.get("answer") or {}).get("text", "")]
    lines = [s for s in lines if re.search(r"[\^_]", s)]
    out = subprocess.run(["node", str(ROOT / "tests" / "maths_harness.mjs")], input=json.dumps(lines),
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    assert len(lines) > 3000
    assert [s for s in json.loads(out) if re.search(r"[\^_]", s)] == []
