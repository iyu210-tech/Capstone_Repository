"""The subject maps (docs/map.js) and the search (docs/data.js), run under node.

Run:  python -m pytest tests/test_map_and_search.py
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")


def run(name, given=""):
    out = subprocess.run(["node", str(ROOT / "tests" / name)], input=given, capture_output=True,
                         text=True, encoding="utf-8", check=True, cwd=ROOT)
    return json.loads(out.stdout)


def search(queries):
    return {r["q"]: r for r in run("search_harness.mjs", json.dumps(queries))}


def test_map_behaviour():
    got = run("map_harness.mjs")
    assert len(got) >= 20
    assert {k: v for k, v in got.items() if v is not True} == {}


def test_neighbours_hidden_by_a_search_show_when_a_topic_opens():
    # map_harness.mjs has no stylesheet, so the two rules are compared here.
    css = (ROOT / "docs" / "style.css").read_text(encoding="utf-8")
    hides = re.search(r"\n\.mnode\.filtered \{([^}]*)\}", css).group(1)
    shows = re.search(r"\n\.map-stage\.is-focused \.mnode:not\(\.away\) \{([^}]*)\}", css).group(1)
    for name, value in (("opacity", "1"), ("pointer-events", "auto"), ("visibility", "visible")):
        assert name in hides and f"{name}: {value}" in shows


# The topic a student means has to come first.
FIRST = {
    "Newton's second law": "p-a-2", "newtons second law": "p-a-2", "Newton\u2019s second law": "p-a-2",
    "Hooke's law": "p-a-2", "Avogadro's constant": "c-s1-4", "Hess's law": "c-r1-2",
    "Ohm's law": "p-b-5", "Kepler's laws": "p-d-1", "Faraday's law": "p-d-4", "Snell's law": "p-c-3",
    "Coulomb's law": "p-d-2", "Boyle's law": "p-b-3", "pH": "c-r3-1",
    "why does heating speed up a reaction": "c-r2-2", "redox": "c-r3-2", "gravity": "p-d-1",
    "moles": "c-s1-4", "mole": "c-s1-4", "sequence": "m-1-2", "log": "m-1-5", "logs": "m-1-5",
    "resistors in series": "p-b-5", "gas": "p-b-3", "standing waves": "p-c-4", "binomial theorem": "m-1-9", "taylor": "m-5-19",
}
# Everyday course words that once found no topic at all.
WORDS = """gravity electricity magnetism interference refraction snell friction faraday radioactivity
centripetal kepler hess redox oxidation reduction alkane alkene alcohol polymer moles stoichiometry
avogadro electronegativity vsepr spectroscopy taylor sequence logs proof""".split()


def test_search_puts_the_right_topic_first():
    got = search(list(FIRST))
    assert {q: got[q]["first"] for q in FIRST} == FIRST


def test_everyday_words_find_a_topic():
    got = search(WORDS)
    assert [w for w in WORDS if not got[w]["topics"]] == []


def test_a_short_word_or_an_apostrophe_does_not_match_everything():
    got = search(["pH", "Newton's second law"])
    assert got["pH"]["topics"] <= 3
    assert got["Newton's second law"]["topics"] < 30


def test_question_text_keeps_what_stands_between_smaller_and_greater():
    ids = ["m-5-2-28", "m-5-2-33", "m-5-1-31", "m-5-1-45", "m-5-7-34", "m-5-8-40"]
    rows = {r["id"]: r["text"] for r in run("search_harness.mjs", json.dumps({"textOf": ids}))}
    assert rows["m-5-2-28"].startswith("On 0 < ")
    for text in rows.values():
        assert "<" in text and ">" in text
    assert run("search_harness.mjs", json.dumps({"tags": True})) == []
