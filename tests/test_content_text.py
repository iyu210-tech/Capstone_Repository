"""The text the site ships: no PDF ligatures, certain broken words repaired,
and a search that finds "affine" and ignores a query like "<b>".

build_site.py cleans the text when it writes docs/content.js (content/ keeps
the source as written). CI rebuilds and fails if the committed file is stale.
"""

import json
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
LIGATURES = re.compile("[\ufb00-\ufb06]")


@pytest.fixture(scope="module")
def clean():
    return build_site.text_cleaner()


def test_shipped_content_has_no_pdf_ligatures():
    text = (ROOT / "docs" / "content.js").read_text(encoding="utf-8")
    assert not LIGATURES.findall(text)


def test_only_ligatures_are_folded_not_superscripts(clean):
    assert clean("a\ufb03ne, coe\ufb00icient, \ufb01nd") == "affine, coefficient, find"
    assert clean("x\u00b2 and H\u2082O") == "x\u00b2 and H\u2082O"


def test_certain_broken_words_are_repaired(clean):
    assert clean("F unction language") == "Function language"
    assert clean("distinguish equality from iden- tity") == "distinguish equality from identity"
    assert clean("a wave- length") == "a wavelength"
    assert clean("Expla in the be- haviour") == "Explain the behaviour"
    assert clean("deposits 200 MeVof heat") == "deposits 200 MeV of heat"
    assert clean("unction") == "function"  # the orphan tag left by "F unction"


def test_ordinary_text_and_unsure_cases_are_left_alone(clean):
    for text in ("A function maps", "A particle moves", "g mol", "8.00 m in B", "both potential- and kinetic-energy", "Cl- because"):
        assert clean(text) == text


def test_no_listed_repair_is_left_in_the_shipped_content():
    spec = json.loads((ROOT / "content" / "text_repairs.json").read_text(encoding="utf-8"))
    text = (ROOT / "docs" / "content.js").read_text(encoding="utf-8")
    left = [k for k in spec["words"] if re.search(r"(?<![A-Za-z0-9-])" + re.escape(k) + r"(?![A-Za-z])", text)]
    assert not left, "run python build_site.py: " + ", ".join(left)


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_search_folds_ligatures_and_ignores_junk_queries():
    stop_only = ["a", "<a>", "an", "the", "<the>", "is", "what is", "of the", "why does", "the."]
    real = ["energy", "ENERGY", "A.1", "R2.2", "x\u00b2", "what is energy", "why does heating"]
    queries = ["affine", "a\ufb03ne", "<b>", "b", "", "half-life", "3.5", "0.1", "!", "5"] + stop_only + real
    out = subprocess.run(
        ["node", str(ROOT / "tests" / "search_harness.mjs")],
        input=json.dumps(queries), capture_output=True, text=True, encoding="utf-8", check=True,
    ).stdout
    got = {r["q"]: r for r in json.loads(out)}
    # "affine" is stored with a ligature in two topic summaries, so 2 topics match.
    assert got["affine"]["topics"] == 2
    assert got["a\ufb03ne"] == {**got["affine"], "q": "a\ufb03ne"}  # a typed ligature folds the same way
    # Junk and stop-word-only queries are empty: no list of the whole bank.
    for junk in ["<b>", "b", "", "!"] + stop_only:
        assert not got[junk]["usable"], junk
    assert not got["5"]["usable"]  # a single digit stays as before
    for ok in real:
        assert got[ok]["usable"], ok
    assert got["ENERGY"] == {**got["energy"], "q": "ENERGY"}
    # Stop words next to a real word still search, and rank by the real word only.
    assert got["what is energy"]["topics"] == got["energy"]["topics"]
    assert got["half-life"]["usable"]
    # Syllabus refs such as 3.5 and 0.1 are real searches (they have no 2 letters in a row).
    assert got["3.5"]["usable"] and got["3.5"]["topics"] >= 1
    assert got["0.1"]["usable"] and got["0.1"]["questions"] > 0
