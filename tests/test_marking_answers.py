"""Units in answers, "My answer says the same", a right answer after a wrong
try, and kinds of question.

The bank tests go over every stored answer in docs/content.js. The cards run in
tests/quiz_harness.mjs, the store in tests/review_harness.mjs. Skipped if node
is missing.

Run:  python -m pytest tests/test_marking_answers.py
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
const box = { window: { Slime: { ui: {}, data: { textOf: (s) => String(s || "").replace(/<\/?[a-z][^<>]*>/gi, "") }, store: {} } } };
vm.createContext(box);
["docs/content.js", "docs/quiz.js"].forEach((f) => vm.runInContext(fs.readFileSync(f, "utf8"), box));
const Q = box.window.Slime.quiz, BANK = box.window.CONTENT.questions;
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const say = (x) => process.stdout.write(JSON.stringify(x));
"""


def node(script, data=None):
    out = subprocess.run(["node", "-e", LOAD + script], input=json.dumps(data), capture_output=True,
                         text=True, encoding="utf-8", cwd=ROOT)
    assert out.returncode == 0, out.stderr[-800:]
    return json.loads(out.stdout)


def store(scenario):
    out = subprocess.run(["node", "tests/review_harness.mjs"], input=scenario, capture_output=True,
                         text=True, encoding="utf-8", cwd=ROOT)
    assert out.returncode == 0, out.stderr[-800:]
    return json.loads(out.stdout)


def cards(*items, **more):
    data = [{"q": {"id": "p-t-1", "node": "p-t", "prompt": "Find it.", "solution": ["Work it out."],
                   "hints": ["Think."], **q}, "steps": steps, **more} for q, steps in items]
    out = subprocess.run(["node", "tests/quiz_harness.mjs"], input=json.dumps(data), capture_output=True,
                         text=True, encoding="utf-8", cwd=ROOT)
    assert out.returncode == 0, out.stderr[-800:]
    return json.loads(out.stdout)


# ------------------------------------------------------------------- units

BANK_UNITS = r"""
const plain = (s) => s.replace(/⁻/g, "-").normalize("NFKC").replace(/−/g, "-").replace(/∘/g, "°");
const spellings = (u) => {
  const p = plain(u), w = p.split(" "), top = w.filter((x) => !/-\d/.test(x)).join(" ");
  const under = w.filter((x) => /-\d/.test(x)).map((x) => x.replace(/-1$/, "").replace(/-(\d)/, "$1"));
  const out = [u, p, p.replace(/([A-Za-z])(-?\d)/g, "$1^$2"), p.replace(/([A-Za-z])(-?\d)/g, "$1^($2)")];
  if (under.length) out.push(top + "/" + under.join("/"));
  return out.flatMap((f) => [" " + f, f]);
};
const items = [];
const near = (a) => (x) => Math.abs(x - a.value) <= Math.abs(a.value) * (a.tol || 1e-9) + 1e-12;
BANK.forEach((q) => {
  const a = q.answer || {};
  const add = (id, p) => { if (p.units) items.push([id, p.units, (u) => (Q.checkNumber(p.value + u, p.units, q.prompt, near(p)) || {}).state === "right"]); };
  if (q.format === "numeric") add(q.id, a);
  (a.parts || []).forEach((p) => { if (!p.choices) add(q.id + " " + p.label, p); });
  if (q.format === "short" && !a.parts) {
    const m = /^([-−+]?\d[\d.]*(?: × 10\^?[(]?[-−⁻⁰¹²³⁴⁵⁶⁷⁸⁹\d]+[)]?)?) ([A-Za-z°%Ωμ∘][^;,()]*)$/.exec(a.text);
    if (m && Q.readUnit(m[2]).length) items.push([q.id, m[2], (u) => Q.shortMatch(m[1] + u, a, q.prompt, /^[pc]/.test(q.id) ? 0.005 : 0)]);
  }
});
const real = items.filter((i) => Q.readUnit(i[1]).length);
const refused = [], taken = [];
let tried = 0;
items.forEach(([id, unit, mark]) => { const all = spellings(unit); tried += all.length; all.forEach((s) => { if (!mark(s)) refused.push(id + s); }); });
// No answer in the bank is asked in both units of one pair.
const other = (unit) => /kg/.test(unit) ? [" m", " mol"] : / ?(?:m|cm|nm)$/.test(unit) ? [" s", " kg"] : [" kg", " cd kg"];
real.forEach(([id, unit, mark]) => other(unit).forEach((u) => { if (plain(unit) !== u.trim() && mark(u)) taken.push(id + " " + unit + " <-" + u); }));
say({ items: items.length, real: real.length, tried, refused, taken });
"""


def test_every_stored_answer_with_its_own_unit_is_right_and_with_another_is_wrong():
    r = node(BANK_UNITS)
    assert r["items"] > 600 and r["real"] > 550 and r["tried"] >= 4 * r["items"]
    assert r["refused"] == []
    assert r["taken"] == []


UNITS = [
    # label, value, right, wrong unit
    ("kJ", 16, ["16 kJ", "16kJ", "16000 J", "0.016 MJ", "16 kilojoules"], ["16 J", "16 g", "16000 kJ"]),
    ("J", 4500, ["4.5 kJ", "4500 J", "4500 joules"], ["4.5 J", "4500 kJ"]),
    ("dm^3", 0.25, ["250 mL", "0.25 L", "250 cm3", "0.25 dm³"], ["0.25 mL", "0.25 g"]),
    ("m", 5e-6, ["5 μm", "5 µm", "5e-6 m", "0.005 mm"], ["5 m", "5e-6 s"]),
    ("kg", 2, ["2 kg", "2000 g"], ["2 g", "2 m"]),
    ("m s⁻¹", 12, ["12 m/s", "12 m s-1", "12 m s^-1", "12 ms⁻¹", "12ms-1", "12 metres per second", "43.2 km/h"],
     ["12 m", "12 m/s^2", "12 km/s"]),
    ("kJ mol⁻¹", -92, ["-92 kJ/mol", "-92 kJ mol-1", "−92 kJ mol^-1", "-92000 J/mol"], ["-92 kJ", "-92 J/mol"]),
    ("Ω", 47, ["47 Ω", "47 ohm", "47 ohms", "47 Ω", "0.047 kΩ"], ["47 V", "47 kΩ"]),
    ("°C", 25, ["25 °C", "25°C", "25 degrees C", "25°", "25 degrees"], ["25 J"]),
    ("%", 40, ["40 %", "40%", "40 percent"], ["40 g"]),
    ("mol dm⁻³", 0.1, ["0.1 mol/dm3", "0.1 M", "0.1 mol dm^-3", "100 mmol dm-3", "0.1 mol L-1"], ["0.1 mol", "0.1 g dm-3"]),
]


def test_units_as_people_write_them():
    q = [[v, u, text] for u, value, good, bad in UNITS for v, text in [(value, t) for t in good + bad]]
    got = node("say(input.map(([v, u, t]) => { const r = Q.checkNumber(t, u, 'Find it.', "
               "(x) => Math.abs(x - v) <= Math.abs(v) * 1e-6); return r && r.state; }))", q)
    want = [w for _, _, good, bad in UNITS for w in [True] * len(good) + [False] * len(bad)]
    assert [(c[2], c[1]) for c, g, w in zip(q, got, want) if (g == "right") != w] == []


NUMBER = {"format": "numeric", "answer": {"value": 16, "units": "kJ", "tol": 0.01}}


def test_number_without_its_unit_counts_and_says_so_once():
    bare, unit, none, twice = cards(
        (NUMBER, [["type", "16"], ["check"]]),
        (NUMBER, [["type", "16 kJ"], ["check"]]),
        ({"format": "numeric", "answer": {"value": 16, "tol": 0.01}}, [["type", "16"], ["check"]]),
        (NUMBER, [["type", "15"], ["check"], ["retry"], ["type", "16"], ["check"]]))
    assert bare["attempts"] == [True] and bare["feedback"].startswith("✓ Right. In the exam, write the unit.")
    assert twice["feedback"].count("write the unit") == 1
    for r in (unit, none):
        assert r["attempts"] == [True] and r["feedback"].startswith("✓ Correct.")


def test_wrong_unit_is_wrong_and_a_second_number_only_gets_a_note():
    wrong, two, words = cards(
        (NUMBER, [["type", "16 J"], ["check"]]),
        (NUMBER, [["type", "16 or 17"], ["check"]]),
        (NUMBER, [["type", "16 maybe"], ["check"]]))
    assert wrong["attempts"] == [False] and "unit" in wrong["feedback"]
    for r in (two, words):
        assert r["attempts"] == [] and "number" in r["feedback"], r["feedback"]


# ----------------------------------------------------- my answer says the same

WORDS = {"format": "short", "answer": {"text": "The electrons are shared between the two atoms", "accept": []}}
SHOWN = [["type", "both atoms hold the pair"], ["check"], ["wait", 1000], ["guide"]]


def test_button_corrects_the_mark_and_undo_brings_it_back():
    before, on, off, twice = cards(
        (WORDS, SHOWN), (WORDS, SHOWN + [["same"]]), (WORDS, SHOWN + [["same"], ["same"]]),
        (WORDS, SHOWN + [["same"], ["same"], ["same"]]))
    assert before["same"] == "My answer says the same" and before["said"] == []
    assert on["same"] == "Undo" and on["feedback"].startswith("✓ Counted as right.")
    assert on["said"] == [["p-t-1", True, True]] and on["mistakeBox"] == ""
    assert on["told"] == [[False, False], [True, True]]          # right, never unaided
    assert off["said"][1] == ["p-t-1", True, False] and off["told"][-1] == [False, False]
    for key in ("feedback", "mistakeBox", "same", "solution"):
        assert off[key] == before[key], key
    assert twice["same"] == "Undo" and twice["feedback"] == on["feedback"]


def test_button_stands_only_under_a_wrong_answer_in_words():
    formula = {"format": "short", "answer": {"text": "2x + 3", "accept": []}}
    number = {"format": "short", "answer": {"text": "5.0 m s⁻¹", "accept": []}}
    show = [["type", "7"], ["check"], ["wait", 1000], ["guide"]]
    early, seen, right, f, n, box = cards(
        (WORDS, SHOWN[:2]),
        (WORDS, [["guide"], ["wait", 1000], ["guide"]]),
        (WORDS, [["type", WORDS["answer"]["text"]], ["check"], ["wait", 1000], ["guide"]]),
        (formula, show), (number, show), (NUMBER, show))
    assert [r["same"] for r in (early, seen, right, f, n, box)] == [""] * 6
    assert f["solution"] and n["solution"] and box["solution"]


def test_which_questions_of_the_bank_get_the_button():
    r = node("const yes = BANK.filter(Q.isWords); say({ n: yes.length, texts: yes.map((q) => q.answer.text), "
             "formats: [...new Set(yes.map((q) => q.format))], all: BANK.filter((q) => q.format === 'short').length })")
    assert r["formats"] == ["short"] and 200 < r["n"] < 320 and r["n"] < r["all"] / 4
    assert not [t for t in r["texts"] if t[:3] in ("A: ", "B: ", "C: ", "D: ")]
    # Answers that are a number, a formula, a point or a unit never get it.
    asked = ["7.2 × 10^−4", "5.0 m s⁻¹", "(3, 5)", "2x + 3", "x = 2", "H2SO4", "sin 2x", "3√2", "1s² 2s² 2p⁶", "25 °C", "−2 < x < 3", "81 and −243, respectively",
             "ionic", "The electrons are shared between the two atoms", "Shift left by 3 units"]
    got = node("say(input.map((text) => Q.isWords({ format: 'short', answer: { text } })))", asked)
    assert got == [False] * 12 + [True] * 3


def test_a_corrected_answer_in_the_store():
    r = store("said_the_same")
    assert r == {
        "saved": True, "attempt": [True, True, True, True], "day": 1, "entry": [True, 1], "lapses": 1,
        "undone": True, "undoneLater": True, "after": [False, False, False, True],
        "list": [2, 1, 0, 1], "back": 2, "not": [False, False],
        "stage": "practicing", "right": 1,
    }


def test_a_correction_and_its_undo_reach_the_other_device():
    # answers, right, notebook entry closed, right today, lapses
    assert store("said_on_another_device") == {"on": [1, True, True, 1, 0], "off": [1, False, False, 0, 1]}


# ------------------------------------------------------ after a wrong try

def test_right_after_a_wrong_try_is_right_but_not_unaided():
    r = store("right_after_a_wrong_try")
    assert r["first"][:2] == ["independent", 1]
    assert r["again"][:3] == r["hint"][:3] == ["practicing", 1, 2.36]
    assert [r[k][3] for k in ("first", "again", "hint")] == [False, True, False]
    card, = cards((NUMBER, [["type", "15 kJ"], ["check"], ["retry"], ["type", "16 kJ"], ["check"]]))
    assert card["retried"] == [False, True] and card["told"] == [[False, False], [True, True]]


# ----------------------------------------------- the general tip is no hint

def test_the_tip_of_a_set_from_mistakes_is_not_counted_as_a_hint():
    right = [["type", "16 kJ"], ["check"]]
    review = {"opts": {"assist": True}, "mistakes": {"p-t-1": {"resolved": False}}}
    plain, = cards((NUMBER, right))
    tip, = cards((NUMBER, right), **review)
    hint, = cards((NUMBER, [["hint"], *right]), **review)
    assert plain["tip"] == [] and len(tip["tip"]) == 1
    # It stands above the question, and Hint 1 is the question's own.
    assert tip["order"][:2] == ["quiz-tip", "quiz-prompt"]
    assert tip["hints"] == ["Hint 1 of 1"] and hint["hints"] == ["No more hints", "Think."]
    assert tip["hinted"] == [0] and tip["told"] == [[True, False]] and not tip["open"]
    assert hint["hinted"] == [1] and hint["told"] == [[True, True]] and hint["open"]


# ------------------------------------------------- g = 9.8 as well as 9.81

G = r"""
const mark = (id, typed) => { const q = BANK.find((x) => x.id === id);
  return Q.shortMatch(typed, q.answer, q.prompt, 0.005); };
say({ marks: input.map(([id, typed]) => mark(id, typed)),
  also: BANK.filter((q) => q.answer && q.answer.also).map((q) => [q.id, mark(q.id, q.answer.text), mark(q.id, q.answer.also),
    q.solution[q.solution.length - 1]]) });
"""


def test_an_answer_worked_out_with_9_8_is_right_too():
    cases = [("p-a-3-25", "It reaches the summit at 1.09 m s^-1", True),
             ("p-a-3-25", "it reaches the summit at 1.10 m/s", True),
             ("p-a-3-25", "It reaches the summit at 1.00 m s^-1", False),     # g = 10
             ("p-a-2-24", "at rest 8.23 N, accelerating upwards 9.38 N", True),
             ("p-a-2-24", "at rest 8.23 N, accelerating upwards 9.39 N", False),
             ("p-a-2-24", "at rest 8.40 N, accelerating upwards 9.55 N", False),
             ("p-a-4-22", "412 N; hinge force 356 N rightward and 88.2 N upward", True),
             ("p-a-4-34", "0.0163 kg m^2", True), ("p-a-4-34", "I = 163 kg cm^2", True),
             ("p-a-4-34", "0.0163 kg m", False), ("p-a-4-34", "0.0168 kg m^2", False)]
    r = node(G, [c[:2] for c in cases])
    assert r["marks"] == [c[2] for c in cases]
    assert len(r["also"]) == 16
    assert all(a and b and last.startswith("With g = 9.8 you get ") for _, a, b, last in r["also"]), r["also"]


def test_a_box_can_hold_a_second_value():
    q = next(q for q in json.loads((ROOT / "content/questions/physics.json").read_text(encoding="utf-8")) if q["id"] == "p-a-3-44")
    r = cards(*[(q, [["type", a, b], ["check"]]) for a, b in
                (("835", "243"), ("823", "242"), ("0.823 kN", "242 kJ"), ("1060", "250"), ("835", "250"), ("823 J", "242"))])
    assert [c["attempts"][0] for c in r] == [True, True, True, False, False, False]


# ------------------------------------------------------------------- kinds

def test_independent_needs_three_kinds_of_question():
    r = store("kinds")
    assert r["five"] == 5 and r["each"]
    assert r["same"] == "practicing" and r["mixed"] == "independent"
    assert r["test"] == "5 of 8"


def test_nobody_loses_a_level_to_the_new_rule():
    r = store("kinds")
    assert r["kept"] == ["independent", "independent"]
    assert r["again"] == r["imported"] == r["joined"] == "independent"
    assert r["falls"] == "practicing"          # wrong answers still count
    assert r["reset"] == ["practicing", False] and r["newCopy"] == ""
