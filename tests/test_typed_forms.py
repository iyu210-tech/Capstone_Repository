"""Right answers typed the everyday way, and near misses that must stay wrong.

The answers stand in this file, so the tests do not depend on the question
bank. Runs docs/quiz.js under node (skipped if node is missing); the last part
runs whole question cards through tests/quiz_harness.mjs.

Run:  python -m pytest tests/test_typed_forms.py
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(shutil.which("node") is None,
                                reason="node is not installed")

LOAD = r"""
const fs = require("fs"), vm = require("vm");
const box = { window: { Slime: { ui: {}, data: {}, store: {} } } };
vm.createContext(box);
vm.runInContext(fs.readFileSync("docs/quiz.js", "utf8"), box);
const Q = box.window.Slime.quiz, cases = JSON.parse(fs.readFileSync(0, "utf8"));
"""


def node(args, data):
    out = subprocess.run(["node"] + args, input=json.dumps(data), capture_output=True,
                         text=True, encoding="utf-8", check=True, cwd=ROOT)
    return json.loads(out.stdout)


def numbers(values):
    return node(["-e", LOAD + "process.stdout.write(JSON.stringify(cases.map(c => Q.readNumbers(c))));"], values)


def marks(cases):
    return node(["-e", LOAD + "process.stdout.write(JSON.stringify(cases.map(c => "
                              "Q.shortMatch(c[0], { text: c[1], accept: [] }, c[2], c[3]))));"], cases)


# stored answer, question, room for rounding, right forms, wrong forms
TYPED = [
    # Points and pairs: spaces do not count, the order and the brackets do.
    ("(3, 5)", "Find the vertex of y = 4(x − 3)^2 + 5.", 0,
     ["(3,5)", "( 3 , 5 )"], ["(5,3)", "(3.5)", "(35)", "3 < x < 5", "3, 5"]),
    ("(3√2, 3π/4)", "For z = −3 + 3i, find (|z|, Arg z).", 0,
     ["(3sqrt2,3pi/4)", "(3sqrt(2), 3pi/4)"], ["(3√2, π/4)", "(3, 3π/4)"]),
    # Name = value.
    ("x = 6.", "Determine the integer x.", 0.005, ["x = 6", "x=6", "6", "x = 6."], ["7", "y = 6", "60", "x = 5"]),
    ("x = 2", "Give the equation of the axis of symmetry of y = 3(x − 2)^2 + 1.", 0, ["x=2"], ["2", "y = 2", "x = 3"]),
    ("y = 5x − 1.", "Find the tangent to y = x^2 + 3x at x = 1.", 0, ["y=5x-1"], ["5x-1", "y=5x+1", "y=-1"]),
    ("f′(3) ≈ 3.", "Use the secant to estimate f′(3).", 0, ["f'(3)=3", "3"], ["f'(3) = 4", "f(3) = 3"]),
    ("e^10", "Solve ln x = 10 for x.", 0, ["e^10", "e¹⁰", "e^(10)", "x = e^10"], ["e10", "10e", "y = e^10", "e^9"]),
    # A rounded value counts, unless the question asks for an exact one or for a form.
    # So does each value of a set and each end of a range.
    ("{ln 2, ln 3}", "Solve e^(2x) − 5e^x + 6 = 0 over the reals.", 0, ["0.693, 1.10", "x = 0.693 or x = 1.10", "ln 2, 1.10"],
     ["0.693", "0.693, 1.20", "0.693, 0.694", "0.69, 1.1, 2"]),
    ("(3√2, 3π/4)", "For z = −3 + 3i, find (|z|, Arg z).", 0, ["(4.24, 2.36)", "(3√2, 2.356)", "(3sqrt(2), 3pi/4)"],
     ["(2.36, 4.24)", "(4.24, 2.3)", "(4.24, -2.36)", "4.24", "[4.24, 2.36)"]),
    ("(6, 6√2)", "Give the open interval of b for which exactly two triangles exist.", 0, ["(6, 8.49)", "6 < b < 8.49"], ["(6, 8.6)", "[6, 8.49]"]),
    ("{ln 2, ln 3}", "Solve e^(2x) − 5e^x + 6 = 0. Give exact values.", 0, ["ln 2, ln 3"], ["0.693, 1.10"]),
    ("{π/6, 5π/6}", "Solve sin x = 1/2 for 0 ≤ x < 2π. Give all solutions.", 0, ["0.524, 2.62"], ["0.524, 2.72", "30, 150"]),
    ("x = ±√2", "Find every real x satisfying f′(x) = 0.", 0, ["±1.41", "x = 1.41 or x = -1.41"], ["1.41", "±1.51"]),
    ("(ln 2, ln 3)", "Solve e^(2x) − 5e^x + 6 < 0.", 0, ["0.693 < x < 1.10", "(0.693, 1.10)", "ln 2 < x < 1.10"],
     ["0.693 ≤ x ≤ 1.10", "0.693 < x < 1.20", "x > 0.693"]),
    ("(√3, ∞)", "For x > 0, find the interval on which the graph is decreasing.", 0, ["x > 1.73"], ["x > 1.8", "x < 1.73", "x ≥ 1.73"]),
    # Only the unit rad may stand behind an angle.
    ("π/3", "Find the angle, in radians, between the planes.", 0, ["pi/3 rad", "1.05 radians"],
     ["pi/3 rad/s", "1.05 rad/s", "1.05 rad^2"]),
    ("SN2; 0.20 mol dm⁻³", "Name the mechanism and find the concentration.", 0, ["SN2; 0.20 mol/dm^3", "SN2; 0.20 mol dm^-3"],
     ["SN2; 0.20 mol/cm^3", "SN2; 0.20 mol/dm^2"]),
    ("√13/2 + 5/2", "Solve √(x + 1) = x − 2 over the reals.", 0, ["4.30", "4.303", "5/2+√13/2"], ["4.4", "-4.30", "4.2"]),
    ("𝜋/3", "Find the smaller angle, in radians.", 0, ["1.05", "1.047", "pi/3", "π/3 rad", "1.05 radians"], ["1.1", "1", "60", "60 rad"]),
    ("t = 3/√2", "Find t.", 0, ["2.12", "t = 2.12"], ["2.2", "y = 2.12"]),
    ("√2/2", "Give the exact value of sin(π/4).", 0, ["√2/2"], ["0.707", "0.7071"]),
    ("5√2", "Simplify √50.", 0, ["5√2"], ["7.07"]),
    # A unit written with a slash.
    ("−1/10 rad s⁻¹", "Find the rate of change of the angle.", 0, ["-0.1 rad/s", "-1/10 rad s^-1"],
     ["0.1 rad/s", "-0.1 rad/s^2", "-0.1 s/rad"]),
    ("B: m s⁻¹", "Which unit does the gradient have? A. m B. m s⁻¹ C. s", 0, ["m/s", "B"], ["s/m", "m/s^2"]),
    # Formulas and ions.
    ("C2 H6 O", "Give the molecular formula.", 0.005, ["C2H6O", "C₂H₆O"], ["C2H5O", "C2H6", "C2H60", "CH6O"]),
    ("NH4^(+)", "Give the conjugate acid of ammonia.", 0.005,
     ["NH4+", "NH4^+", "NH₄⁺"], ["NH4", "NH4-", "NH3+", "NH42+"]),
    ("HPO4^(2−)", "Give the conjugate base.", 0.005,
     ["HPO4 2-", "HPO4^2-", "HPO₄²⁻"], ["HPO4-", "HPO4", "HPO4^2+", "H2PO4^-"]),
    ("CH3•", "Give the radical.", 0.005, ["CH3.", "CH3·"], ["CH3", "CH3+", "CH4."]),
    ("[Ne] 3s2 3p1", "Write the condensed configuration.", 0.005, ["[Ne]3s23p1", "[Ne] 3s^2 3p^1"], ["[Ne]3s23p2", "[Ar]3s23p1"]),
    ("Ti2+ ∶ [Ar] 3𝑑²; Cu ∶ [Ar] 3𝑑¹⁰4𝑠¹", "Write both configurations.", 0.005,
     ["Ti2+: [Ar] 3d2; Cu: [Ar] 3d104s1", "Ti2+: [Ar] 3d^2, Cu: [Ar] 3d^10 4s^1"],
     ["Ti2+: [Ar] 3d3; Cu: [Ar] 3d104s1", "Ti2+: [Ar] 3d2; Cu: [Ar] 3d94s2"]),
    ("3p²", "Simplify 3p × p.", 0, ["3p^2", "3p²"], ["3p2", "3p"]),
    ("¹⁰⁸₄₈Cd²⁺: 60 neutrons", "Give the ion and its neutrons.", 0.005,
     ["^108_48 Cd^2+: 60 neutrons", "^(108)_(48)Cd^(2+): 60 neutrons"], ["^110_48Cd^2+: 60 neutrons", "^108_48Cd^2+: 62 neutrons"]),
    # Units and rounding.
    ("106∘", "Find the angle in degrees.", 0.005, ["106", "106°", "106 degrees"], ["105°", "107"]),
    ("2.50 μs; 3 m", "Find the time and the distance.", 0.005,
     ["2.50 us, 3 m", "2.50 microseconds; 3 m", "2.50 mu s; 3 m"], ["2.50 s; 3 m", "2.50 ms; 3 m"]),
    ("4.40 rad s^(−1); 2.40 m", "Find both.", 0.005, ["4.40 rad s-1; 2.40 m", "4.40 rad s^-1, 2.40 m", "4.40 rad s⁻¹, 2.40 m"],
     ["4.40 rad s; 2.40 m", "4.40 rad s-2; 2.40 m"]),
    ("1.51 × 1023", "How many molecules are present?", 0.005, ["1.505 x 10^23", "1.51e23", "1.51×10²³"], ["1.53e23", "1.51e22", "0"]),
    ("3.32 × 10−19 J", "Find the energy.", 0.005, ["3.31e-19"], ["0", "1e-13", "-3.32e-19"]),
    ("3.05 × 10−7", "Write 0.000000305 in scientific notation.", 0, ["3.05e-7"], ["3.06e-7"]),
    ("1024", "Solve for x.", 0, ["1024"], ["1023"]),
    # Two labels are results, not option A.
    ("A: 8.00 g; B: 0 g.", "Find the masses of A and B.", 0.005, ["A: 8.00 g, B: 0 g"], ["A", "B", "8.00 g"]),
    ("B: parallel and distinct", "Which one?", 0, ["B", "b)", "B. parallel and distinct", "parallel and distinct"],
     ["A", "A. parallel and distinct", "B. parallel", "parallel"]),
    # Exact values.
    ("√39", "Find BC.", 0, ["√39", "sqrt(39)", "sqrt39"], ["√", "39", "√3", "√40", "6"]),
    ("−3/2", "Evaluate log_4(1/8) exactly.", 0, ["-3/2", "-1.5", "-1 1/2"], ["-3", "3/2", "-2/3"]),
    # A letter of one's own counts where the question names none, "a" and "e" are no names.
    ("−3/2", "Evaluate log_4(1/8) exactly.", 0, ["x = -3/2", "x=-1.5", "k = -3/2"],
     ["x = 3/2", "x = -3", "e = -3/2", "x = log_4(1/8)", "x = -3/2, y = 1"]),
    ("5", "A die is thrown. How many outcomes are even or a six?", 0, ["n = 5"], ["n = 4", "n = five apples"]),
    ("5", "Find the value of k.", 0, ["k = 5"], ["n = 5"]),
    ("3/2", "Evaluate ln(e^(3/2)).", 0, ["x = 3/2"], ["x = 2/3"]),
    ("√2/4 + √6/4", "Find the exact value of cos(π/12).", 0,
     ["(sqrt2+sqrt6)/4", "√6/4 + √2/4"], ["√2/4 - √6/4", "cos(π/12)", "√8/4"]),
    ("arctan(3/4)", "Find the angle.", 0, ["arctan 0.75"], ["3/4", "arctan(4/3)"]),
    ("2e^(i(π/6))", "Write √3 + i in Euler form.", 0, ["2e^(iπ/6)", "2e^(i pi/6)"], ["√3 + i", "2e^(iπ/3)", "e^(iπ/6)"]),
    ("−2 + 3i", "Find z.", 0, ["-2+3i", "3i - 2"], ["2+3i", "-2-3i", "-2"]),
    ("3x^2", "Simplify e^(2 ln x + ln 3).", 0, ["3x²", "3*x^2", "3x**2"], ["3x2", "3x", "x^2"]),
    # Solutions of one unknown: any order, with or without x = and brackets.
    ("{−4, 2}", "Solve x^2 + 2x − 8 = 0.", 0,
     ["x = 2 or x = -4", "-4, 2", "x = -4, x = 2", "{2, -4}", "2 and -4", "x=-4,2"],
     ["2", "-4", "-4, 2, 3", "4, -2", "x = 2, y = -4", "y = 2 or y = -4", "(-4, 2)", "[-4, 2]", "-4 < x < 2"]),
    ("x = ±√2.", "Find every real x satisfying f′(x) = 0.", 0, ["+-sqrt2", "√2, -√2", "x = sqrt(2) or x = -sqrt(2)"], ["√2", "±2", "x = √2"]),
    ("{π/6, 5π/6}", "Solve sin x = 1/2 for 0 ≤ x < 2π.", 0, ["x = 5pi/6 or x = pi/6", "pi/6,5pi/6"], ["π/6", "π/6, 5π/6, π", "30, 150"]),
    ("x = 1, y = 2", "Give the vertical and horizontal asymptotes.", 0, ["x=1,y=2"], ["1, 2", "x = 2, y = 1", "x = 1, 2"]),
    ("z = 2e^(i(π+2πk)/4), k = 0, ... , 3", "Find all complex solutions of z^4 = −16.", 0,
     ["±√2 ± i√2", "√2 + i√2, -√2 + i√2, -√2 - i√2, √2 - i√2"], ["±√2", "√2 + i√2", "2, -2, 2i, -2i"]),
    # Ranges: interval, inequality or "all but".
    ("[−2, 3]", "Solve x^2 − x − 6 ≤ 0.", 0,
     ["-2 <= x <= 3", "x>=-2 and x<=3", "[-2,3]", "3 ≥ x ≥ -2", "x ∈ [-2, 3]"],
     ["-2 < x < 3", "(-2, 3)", "-2, 3", "x <= 3", "[-2, 3)", "-2 <= y <= 4", "[-2, 3] or [-1, 3]", "x >= -2 or x <= 3"]),
    ("(−2, 4)", "Solve (x − 1)^2 < 9.", 0, ["-2<x<4", "]-2, 4["], ["-2 <= x <= 4", "-2 < x < 5"]),
    ("(1, 5)", "Find the corresponding point on y = f(x − 1).", 0, ["(1,5)"], ["1 < x < 5"]),
    ("0 < k < 4", "Find all real k for which there are two roots.", 0,
     ["0<k<4", "(0,4)", "k > 0 and k < 4"], ["0", "0 < k < 400", "0 <= k <= 4", "0 < x < 4", "k < 4", "k > 0 or k < 4"]),
    ("[−2, 1] ∪ [3, ∞)", "Solve (x + 2)(x − 1)(x − 3) ≥ 0.", 0,
     ["-2 <= x <= 1 or x >= 3", "[-2,1] U [3,inf)"], ["[-2, 1]", "x >= 3", "[-2, 1] ∩ [3, ∞)", "(-2, 1) U (3, inf)"]),
    ("ℝ ∖ {1}", "Find the range of f(x) = 1 + 2/(x − 3).", 0,
     ["R \\ {1}", "R\\{1}", "y != 1", "f(x) ≠ 1", "all real numbers except 1", "(-inf, 1) U (1, inf)"],
     ["R", "1", "y = 1", "y != 2", "x > 1", "\\ {1}"]),
    ("ℝ ∖ {1, 2}", "For which real k are the lines skew?", 0, ["k ≠ 1, 2", "k != 1 and k != 2", "R\\{2,1}"], ["k ≠ 1", "k = 1, 2", "k ≠ 1, 3"]),
]


def test_typed_forms_and_near_misses():
    cases = [([g, text, prompt, tol], ok)
             for text, prompt, tol, right, wrong in TYPED
             for forms, ok in ((right, True), (wrong, False)) for g in forms]
    got = marks([c for c, _ in cases])
    assert [(c[1], c[0], "should be right" if ok else "should be wrong")
            for (c, ok), r in zip(cases, got) if r != ok] == []


def test_accept_entries_are_read_the_forgiving_way_too():
    a = {"text": "aluminium", "accept": ["(−4, 0), (2, 0)"]}
    code = LOAD + "process.stdout.write(JSON.stringify(cases.map(c => Q.shortMatch(c[0], c[1]))));"
    assert node(["-e", code], [["(-4,0),(2,0)", a], ["(4,0),(2,0)", a]]) == [True, False]


@pytest.mark.parametrize("typed, value", [
    ("10√3", 17.3205), ("10sqrt(3)", 17.3205), ("10*sqrt3", 17.3205), ("32π/3", 33.5103), ("32/3 pi", 33.5103),
    ("4π(2 + √5) cm^2", 53.232), ("1 - ln 2", 0.306853), ("(1/2) ln(5/2)", 0.458145), ("3e^4/2", 81.8972),
    ("e - 2", 0.718282), ("2π/3 − √3/2", 1.228370), ("2arctan √2 − π/2", 0.339837), ("2cos 1 − sin 1", 0.239134),
    ("256/(3√3) square units", 49.26722), ("1/(5 ln 5)", 0.124267),
    ("13 1/2", 13.5), ("13½", 13.5), ("-2 1/2", -2.5), ("3⁄2", 1.5), ("3/4", 0.75), ("-60", -60), ("2.1e-3", 0.0021),
    ("1.8144 × 10⁵", 181440), ("1.8144·10^5", 181440), ("1.8144 × 10^{5}", 181440), ("1.8144*10**5", 181440),
    ("1 500", 1500), ("1,500.5", 1500.5), ("1,000,000", 1000000), ("5 m s⁻¹", 5), ("9.8 m/s^2", 9.8), ("1.6 eV", 1.6),
])
def test_number_box_reads(typed, value):
    got = numbers([typed])[0]
    assert got and abs(got[0] - value) < 1e-5 * abs(value)


def test_number_box_does_not_read_unfinished_work():
    """Half an expression is never read as its first number, and a sum that is
    still to be worked out is no answer."""
    typed = ["10√", "√", "2 + 3", "10 * 9.8", "0 < k < 4", "x = 6", "√25", "sin(π/6)", "ln(e^2)", "1 2", "3 +", "abc", "5!"]
    assert [t for t, got in zip(typed, numbers(typed)) if got] == []
    assert abs(numbers(["10√2"])[0][0] - 14.1421) < 1e-3


def test_a_comma_with_three_digits_can_be_a_decimal_comma():
    assert numbers(["1,946", "1,500", "1,947,000", "0,250"]) == [[1946, 1.946], [1500, 1.5], [1947000], [0.25]]


NUM = {"id": "m-t-1", "format": "numeric", "prompt": "Find x.", "hints": ["Look."], "solution": ["Done."],
       "answer": {"value": 18, "tol": 0.005}}


def card(steps, mistakes=None, **q):
    return node(["tests/quiz_harness.mjs"], [{"q": dict(NUM, **q), "steps": steps, "mistakes": mistakes or {}}])[0]


def test_number_boxes_open_the_full_keyboard():
    """The iPhone keypad for inputmode decimal or numeric has no minus, slash or e."""
    parts = {"text": "", "parts": [{"label": "a", "value": 1, "tol": 0.01}]}
    for q in ({}, {"format": "short", "answer": parts}, {"format": "short", "answer": {"text": "A"}}):
        attrs = card([], **q)["inputs"][0]
        assert "inputmode" not in attrs
        assert (attrs["autocapitalize"], attrs["autocorrect"], attrs["spellcheck"]) == ("off", "off", "false")


def test_counting_slip_is_not_called_rounding():
    def say(typed, **q):
        return card([["type", typed], ["check"]], **q)["feedback"]
    assert "one too many" in say("19") and "ounding" not in say("19")
    assert "rounding" in say("0.52", answer={"value": 0.5, "tol": 0.005})
    assert "rounding" in say("19", prompt="Find x to 3 significant figures.")
    assert "rounding" in say("19", answer={"value": 18, "tol": 0.005, "units": "g"})


def test_typing_the_question_back_is_not_an_answer():
    q = {"prompt": "Evaluate ln(7) to three decimal places.", "answer": {"value": 1.946, "abs": 0.001}}
    r = card([["type", "ln 7"], ["check"]], **q)
    assert r["attempts"] == [] and "question" in r["feedback"]
    assert card([["type", "1,946"], ["check"]], **q)["attempts"] == [True]
    assert card([["type", "1.946"], ["check"]], **q)["attempts"] == [True]


def test_the_asked_letter_in_a_number_box():
    def tries(typed, **q):
        return card([["type", typed], ["check"]], **q)["attempts"]
    assert tries("x = 18") == tries("x=18") == [True] and tries("x = 19") == [False]
    assert tries("y = 18") == tries("x = ") == []  # the note only, nothing is saved
    assert tries("x = 18", prompt="Solve 𝑥 − 3 = 15 for real 𝑥.") == [True]
    assert tries("x = 18", prompt="For x > 0, 2x = c. Find c.") == []


def test_text_in_one_of_several_boxes_is_not_saved_as_a_mistake():
    q = {"format": "short", "answer": {"text": "2.50 m; 0.481 s", "parts": [
        {"label": "a", "value": 2.5, "tol": 0.01}, {"label": "b", "value": 0.481, "tol": 0.01}]}}
    r = card([["type", "x = 2.5", "0.481"], ["check"]], **q)
    assert r["attempts"] == [] and "number" in r["feedback"] and r["wrongBoxes"] == [True, False]
    assert card([["type", "x = 2.5", "0.481"], ["check"], ["type", "2.5"], ["check"]], **q)["attempts"] == [True]
    assert card([["type", "3", "0.481"], ["check"]], **q)["attempts"] == [False]


def test_double_tap_does_not_open_the_solution():
    r = card([["guide"], ["wait", 120], ["guide"]])
    assert r["attempts"] == [] and not r["solution"] and r["guide"] == "Show the explanation"
    r = card([["type", "3"], ["check"], ["wait", 120], ["guide"]])
    assert r["attempts"] == [False] and not r["solution"]
    r = card([["guide"], ["wait", 1000], ["guide"]])
    assert r["attempts"] == [False] and r["solution"]


def test_retry_goes_away_after_the_right_answer():
    miss = [["type", "3"], ["check"]]
    assert card(miss)["retry"]
    r = card(miss + [["retry"], ["type", "18"], ["check"]])
    assert r["attempts"] == [False, True] and not r["retry"] and r["guide"] == "Show the explanation"


def test_no_empty_mistake_box():
    old = {"m-t-1": {"resolved": False}}
    assert card([["hint"], ["type", "18"], ["check"]], mistakes=old)["mistakeBox"] == ""
    r = card([["hint"], ["type", "3"], ["check"], ["retry"], ["type", "18"], ["check"]])
    assert r["mistakeBox"].startswith("Saved to")
