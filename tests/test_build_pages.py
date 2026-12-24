"""What build_site.py writes, and the hand-kept pages that go with it: the old
topic addresses, the home page's own address, sitemap.xml and robots.txt."""

import html
import json
import re
import xml.etree.ElementTree as ET

import pytest

from build_fixtures import REPO, build, build_site, make_tree, shipped, topic

DOCS = REPO / "docs"
TRICKY = 'Forces & <vectors> "é" \\ x²'
TOPICS = build_site.load(REPO / "topics.json")


@pytest.fixture
def built(tmp_path, monkeypatch):
    make_tree(tmp_path, [
        topic("alpha-topic", title=TRICKY),
        topic("beta-topic", group="physics", subject="Physics HL"),
    ])
    build(tmp_path, monkeypatch)
    return tmp_path


def test_topics_keep_their_text_and_get_their_source_and_links(built):
    alpha, beta = shipped(built, "topics.js")
    assert alpha["title"] == TRICKY
    assert beta["source"] == "print('hi')\n"
    assert beta["script_url"] == "physics/beta-topic/beta_topic.py"
    end = "/blob/main/physics/beta-topic/beta_topic.ipynb"
    assert beta["notebook_url"] == build_site.REPO + end
    assert beta["colab_url"] == build_site.REPO.replace(
        "https://github.com/", "https://colab.research.google.com/github/") + end


def test_content_holds_the_graph_the_lessons_and_the_questions(built):
    data = shipped(built, "content.js")
    assert [n["id"] for n in data["nodes"]] == ["m-1", "m-2", "p-1"]
    assert len(data["edges"]) == 2 and list(data["lessons"]) == ["m-1"]
    assert [q["id"] for q in data["questions"]] == ["q-num", "q-mcq", "q-short"]
    assert {q["syllabus"] for q in data["questions"]} == {"1.1"}   # taken from the node


def test_second_build_changes_nothing(built, monkeypatch):
    def files():
        return {p.name: p.read_bytes() for p in (built / "docs").iterdir()}
    before = files()
    build(built, monkeypatch)
    assert sorted(before) == ["content.js", "topics.js"] and files() == before


def test_removed_topic_leaves_the_site(built, monkeypatch):
    topics = json.loads((built / "topics.json").read_text(encoding="utf-8"))
    (built / "topics.json").write_text(json.dumps(topics[:1]), encoding="utf-8")
    build(built, monkeypatch)
    assert [t["id"] for t in shipped(built, "topics.js")] == ["alpha-topic"]


def test_committed_files_match_their_sources(monkeypatch):
    """CI's staleness check catches any drift; this says which file is stale."""
    fresh = {}
    monkeypatch.setattr(build_site, "write_js", lambda name, var, data: fresh.update({name: data}))
    build_site.main()
    stale = [name for name, data in fresh.items() if shipped(REPO, name) != data]
    assert len(fresh) == 2 and not stale, "run python build_site.py"


@pytest.mark.parametrize("tid", [t["id"] for t in TOPICS])
def test_every_topic_keeps_its_old_page(tid):
    lessons = [build_site.load(p) for p in (REPO / "content" / "lessons").glob("*.json")]
    lesson, = [x for x in lessons if x.get("topic") == tid]
    page = (DOCS / "t" / tid / "index.html").read_text(encoding="utf-8")
    title = html.escape(lesson["title"])
    assert f"<title>{title} | SlimeIB</title>" in page
    assert f'<a href="../../#/topic/{lesson["node"]}">Open {title}</a>' in page
    assert '<meta name="robots" content="noindex">' in page


def test_home_page_sitemap_and_robots_name_the_same_address():
    page = (DOCS / "index.html").read_text(encoding="utf-8")
    site, = re.findall(r'<link rel="canonical" href="(https://[^"]+/)">', page)
    assert re.findall(r'<meta property="og:url" content="([^"]+)">', page) == [site]
    image, = re.findall(r'<meta property="og:image" content="([^"]+)">', page)
    assert image.startswith(site + "og/")

    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    tree = ET.parse(DOCS / "sitemap.xml")
    # The old topic pages only lead on to a lesson, so they are not listed.
    assert [e.text for e in tree.getroot().findall("s:url/s:loc", ns)] == [site]
    robots = (DOCS / "robots.txt").read_text(encoding="utf-8").splitlines()
    assert f"Sitemap: {site}sitemap.xml" in robots
