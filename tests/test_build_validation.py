"""Every bad entry in topics.json and content/ stops the build, by name."""

import re
import shutil
import subprocess
import sys

import pytest

from build_fixtures import REPO, build, build_site, content, make_tree, shipped, topic


def problems(tmp_path, monkeypatch, data):
    make_tree(tmp_path, [topic()], data)
    with pytest.raises(SystemExit) as e:
        build(tmp_path, monkeypatch)
    assert not (tmp_path / "docs" / "content.js").exists()
    return str(e.value).splitlines()


def question(data, qid):
    return next(q for q in data["questions"] if q["id"] == qid)


def test_valid_tree_builds(tmp_path, monkeypatch):
    build(make_tree(tmp_path, [topic()]), monkeypatch)
    assert shipped(tmp_path, "content.js")["lessons"]["m-1"]["topic"] == "alpha-topic"


def test_the_real_topics_json_is_valid():
    """The build checks only that the script is there, so the rest is checked here."""
    topics = build_site.load(REPO / "topics.json")
    ids = [t["id"] for t in topics]
    assert len(set(ids)) == len(ids)
    for t in topics:
        assert re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", t["id"]), t["id"]
        for field in ("title", "subject", "syllabus", "hard_bit", "shows"):
            assert isinstance(t[field], str) and t[field].strip(), (t["id"], field)
        assert t["tags"] and all(isinstance(x, str) and x.strip() for x in t["tags"]), t["id"]
        assert t["folder"].endswith("/" + t["id"]), t["id"]
        for field in ("script", "notebook"):
            assert (REPO / t["folder"] / t[field]).is_file(), (t["id"], field)


def test_every_simulation_a_topic_or_lesson_names_has_a_builder():
    """The site leaves an unknown one out without a word."""
    docs = REPO / "docs"
    table = re.search(r"var BUILDERS = \{(.*?)\};", (docs / "demos.js").read_text(encoding="utf-8"), re.S).group(1)
    known = set(re.findall(r"(\w+):", table))
    known |= set(re.findall(r'registerDemo\("(\w+)"', (docs / "sims.js").read_text(encoding="utf-8")))
    named = {t["id"]: t["demo"] for t in build_site.load(REPO / "topics.json") if "demo" in t}
    for path in (REPO / "content" / "lessons").glob("*.json"):
        lesson = build_site.load(path)
        if lesson.get("demo"):
            named[path.name] = lesson["demo"]["id"]
    assert len(named) > 4
    assert {where: demo for where, demo in named.items() if demo not in known} == {}


def test_missing_script(tmp_path, monkeypatch):
    t = topic()
    make_tree(tmp_path, [t])
    (tmp_path / t["folder"] / t["script"]).unlink()
    with pytest.raises(SystemExit, match="missing script: .*alpha_topic.py"):
        build(tmp_path, monkeypatch)


@pytest.mark.parametrize("change, says", [
    (lambda d: d["graph"]["nodes"].append(dict(d["graph"]["nodes"][0])), "node m-1: duplicate id"),
    (lambda d: d["graph"]["nodes"][1].update(subject="art"), "node m-2: unknown subject art"),
    (lambda d: d["graph"]["nodes"][1].update(cluster="two"), "node m-2: unknown cluster two"),
    (lambda d: d["graph"]["nodes"][1].update(spec="old"), "node m-2: spec must be one of"),
    (lambda d: d["graph"]["nodes"][1].pop("difficulty"), "node m-2: difficulty must be 1, 2, 3 or 4"),
    (lambda d: d["graph"]["edges"][0].update(to="m-9"), "edge m-1 -> m-9: unknown node m-9"),
    (lambda d: d["graph"]["edges"][0].update(type="near"), "edge m-1 -> m-2: type must be one of"),
    (lambda d: d["graph"]["edges"].append({"from": "m-2", "to": "m-1", "type": "similarity"}),
     "edge m-2 -> m-1: connected twice"),
    (lambda d: d["graph"]["edges"][1].pop("note"), "edge m-1 -> p-1: cross-subject edges need a note"),
    (lambda d: d["questions"].append(dict(d["questions"][0])), "question q-num: duplicate id"),
    (lambda d: question(d, "q-num").update(node="m-9"), "question q-num: unknown node m-9"),
    (lambda d: question(d, "q-num").update(format="essay"), "question q-num: format must be one of"),
    (lambda d: question(d, "q-num").pop("skill"), "question q-num: skill must be one of"),
    (lambda d: question(d, "q-num").update(difficulty=4), "question q-num: difficulty must be 1, 2 or 3"),
    (lambda d: question(d, "q-num").update(prompt=" "), "question q-num: needs a prompt"),
    (lambda d: question(d, "q-num").update(hints=[]), "question q-num: needs at least one hint"),
    (lambda d: question(d, "q-num")["answer"].pop("tol"), "question q-num: numeric answers need a value and a tol"),
    (lambda d: question(d, "q-num").update(hidden=""), "question q-num: hidden needs a reason"),
    (lambda d: question(d, "q-num")["answer"].update(units="blorps"), "question q-num: unknown unit 'blorps'"),
    (lambda d: question(d, "q-mcq")["choices"][0].pop("correct"), "question q-mcq: needs exactly one correct choice"),
    (lambda d: question(d, "q-mcq")["choices"][1].pop("why"), "question q-mcq: wrong choice 'three' needs a 'why'"),
    (lambda d: question(d, "q-short")["answer"].pop("text"), "question q-short: short answers need answer.text"),
    (lambda d: question(d, "q-short")["answer"].update(accept="2"), "question q-short: answer.accept must be a list"),
    (lambda d: question(d, "q-short")["answer"].update(also=["2"]), "question q-short: answer.also must be"),
    (lambda d: question(d, "q-short")["answer"]["parts"][0].pop("label"), "question q-short part 1: needs a label"),
    (lambda d: question(d, "q-short")["answer"]["parts"][0].update(value="2"),
     "question q-short part 1: numeric parts need a value"),
    (lambda d: question(d, "q-short")["answer"]["parts"][1].update(correct="times"),
     "question q-short part 2: correct must be one of the choices"),
    (lambda d: d["lessons"]["m-1"].update(node="m-9"), "lesson m-1.json: unknown node m-9"),
    (lambda d: d["lessons"].update({"m-2": d["lessons"]["m-1"]}), "lesson m-2.json: file name must match its node id"),
    (lambda d: d["lessons"]["m-1"].update(topic="no-such-topic"), "lesson m-1.json: unknown topic no-such-topic"),
    (lambda d: d["lessons"]["m-1"].pop("takeaways"), "lesson m-1.json: missing takeaways"),
    (lambda d: [q.update(node="m-2") for q in d["questions"]], "lesson m-1.json: no practice questions for this node"),
])
def test_bad_content_stops_the_build(tmp_path, monkeypatch, change, says):
    data = content()
    change(data)
    lines = problems(tmp_path, monkeypatch, data)
    assert lines[0] == "content errors:"
    assert any(line.strip().startswith(says) for line in lines[1:]), lines


def test_every_problem_is_reported_at_once(tmp_path, monkeypatch):
    data = content()
    del data["graph"]["edges"][1]["note"]
    question(data, "q-num")["prompt"] = ""
    del data["lessons"]["m-1"]["examples"]
    assert len(problems(tmp_path, monkeypatch, data)) == 1 + 3


def test_unknown_fields_pass_through(tmp_path, monkeypatch):
    build(make_tree(tmp_path, [topic(something_new={"any": "shape"})]), monkeypatch)
    assert shipped(tmp_path, "topics.js")[0]["something_new"] == {"any": "shape"}


def test_command_prints_the_problem_and_exits_nonzero(tmp_path):
    data = content()
    question(data, "q-num")["node"] = "m-9"
    make_tree(tmp_path, [topic()], data)
    shutil.copy(REPO / "build_site.py", tmp_path)
    run = subprocess.run([sys.executable, str(tmp_path / "build_site.py")], capture_output=True, text=True)
    assert run.returncode == 1
    assert "question q-num: unknown node m-9" in run.stderr and "Traceback" not in run.stderr


def test_invalid_json_is_reported(tmp_path, monkeypatch):
    make_tree(tmp_path, [topic()])
    (tmp_path / "topics.json").write_text("[{,}]", encoding="utf-8")
    with pytest.raises(SystemExit, match="^topics.json: "):
        build(tmp_path, monkeypatch)
