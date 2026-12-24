"""The importer keeps repaired questions and no longer damages new ones.

scripts/import_qbank.py reads text that pypdf took out of the books. Every
sample below is written in that shape; no PDF is needed.
"""

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

_spec = importlib.util.spec_from_file_location("import_qbank", ROOT / "scripts" / "import_qbank.py")
imp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(imp)

SOL_RE = imp.re.compile(r"Q(?P<code>\d+\.\d+)\.(?P<num>\d{2})\s+(?P<diff>Easy|Medium|Hard)\s*\|\s*(?P<title>[^\n]+)")


def solution(body):
    return imp.parse_solution_map(f"Q1.1.01 Easy | A title\n{body}\n", SOL_RE)[("1.1", "01")]


def test_in_is_not_split_off_whole_words():
    assert imp.clean_prompt("The half-life is 12.0 min. Explain the result.") == "The half-life is 12.0 min. Explain the result."
    assert imp.clean_prompt("Which cells contain a nucleus?") == "Which cells contain a nucleus?"


def test_an_answer_over_two_lines_is_read_whole():
    assert solution("Answer: f(x) = 2(\nx − 1)\nUse the rule.")["answer"] == "f(x) = 2( x − 1)"
    s = solution("Answer: 7\n15\nAdd the two parts.")
    assert (s["answer"], s["solution"]) == ("7 15", ["Add the two parts."])
    s = solution("Answer: 5.00 m\nUse the graph.")
    assert (s["answer"], s["solution"]) == ("5.00 m", ["Use the graph."])


def test_a_solution_keeps_all_its_steps_and_its_factorials():
    s = solution("Answer: 24\nThere are 4! = 24 orders. " + " ".join(f"Step {n} follows." for n in range(2, 9)))
    assert s["solution"][0] == "There are 4! = 24 orders."
    assert len(s["solution"]) == 8
    assert s["hint"] == "There are 4! = 24 orders."


@pytest.mark.parametrize("text, value, units", [
    ("50.0 m s−1", 50.0, "m s⁻¹"), ("105 cm3", 105.0, "cm³"), ("12,000 J", 12000.0, "J"), ("7", 7.0, None), ("0.25.", 0.25, None)])
def test_a_plain_number_with_a_real_unit_is_a_number(text, value, units):
    got = imp.parse_numeric_answer(text)
    assert (got["value"], got.get("units")) == (value, units)


@pytest.mark.parametrize("text", ["1/3", "7 15", "3, 4", "2,2-dichlorobutane", "2-methylpropane", "8/ln 3", "3√5", "7.2 × 10−4", "4 or 7", "2π"])
def test_anything_else_is_a_typed_answer(text):
    assert imp.parse_numeric_answer(text) is None


def build(prompt, answer):
    return imp.classify_and_build_question(
        qid="m-9-9-01", node_id="m-9-9", code="9.9", num="01", prompt=prompt, kind="short", choices=None,
        sol={"answer": answer, "solution": ["Work it out."], "hint": "Work it out."})


def test_the_asked_precision_sets_the_room():
    assert build("Find the balance to the nearest 0.01.", "2205.00")["answer"] == {"value": 2205.0, "abs": 0.01}
    assert build("Give k to three decimal places.", "1.946")["answer"] == {"value": 1.946, "abs": 0.001}
    assert build("Give the value to 3 significant figures.", "12100")["answer"] == {"value": 12100.0, "abs": 100.0}
    assert build("Find the balance.", "2205.00")["answer"] == {"value": 2205.0, "tol": 0.005}


def test_an_interval_is_not_accepted_without_its_brackets():
    assert build("Find the domain of f.", "(−2, 4)")["answer"]["accept"] == ["(-2, 4)"]
    assert "2, 4" in build("Find the vertex.", "(2, 4)")["answer"]["accept"]


def test_the_choices_are_the_last_a_b_c_d():
    body = "Two balls A. and B. fall. Which is true? A. one B. two C. three D. four"
    got = imp.split_mc_choices(body)
    assert [c["text"] for c in got] == ["one", "two", "three", "four"]
    assert body[:got[0]["start"]] == "Two balls A. and B. fall. Which is true?"
    assert imp.split_mc_choices("Which is true? A. one B. two") is None


def test_a_stored_question_is_never_overwritten_and_a_damaged_new_one_is_hidden():
    stored = [{"id": "m-1-1-01", "prompt": "repaired", "hidden": "why"}]
    new = [{"id": "m-1-1-01", "prompt": "from the PDF"},
           {"id": "m-1-1-02", "prompt": "Find x.", "format": "short", "answer": {"text": "7 15", "accept": []}},
           {"id": "m-1-1-03", "prompt": "Find x.", "format": "numeric", "answer": {"value": 2, "tol": 0.005}}]
    got = imp.keep_known(new, stored)
    assert got[0] == stored[0]
    assert "two numbers side by side" in got[1]["hidden"]
    assert "hidden" not in got[2]


def test_the_order_of_the_syllabus_is_not_a_prerequisite():
    topics = [{"node_id": f"p-b-{i}", "subject": "physics", "cluster": "B", "title": f"T{i}",
               "syllabus": f"B.{i}", "level_label": "SL"} for i in (10, 4, 5)]
    edges = [e for e in imp.build_graph(topics)["edges"] if "note" not in e]
    assert edges == [{"from": "p-b-4", "to": "p-b-5", "type": "next"}, {"from": "p-b-5", "to": "p-b-10", "type": "next"}]
