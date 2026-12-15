"""The September topic pages under /t/ are retired (V4-03).

Each one was shared as /t/<topic>/, so that exact address, and anything
under it, has to redirect to the lesson that replaced it, using the
lesson -> topic mapping app.js uses for old #/<topic> links. The matching
follows Vercel's own rules (tests/vercel_routes.py), not a prefix check.
"""

import json
from pathlib import Path

import pytest

from vercel_routes import redirect_for, source_regex

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "content" / "lessons"


def old_topics():
    """{topic id: lesson node id} for every lesson that replaced a topic page."""
    out = {}
    for path in sorted(LESSONS.glob("*.json")):
        lesson = json.loads(path.read_text(encoding="utf-8"))
        if lesson.get("topic"):
            out[lesson["topic"]] = lesson["node"]
    return out


TOPICS = old_topics()


def test_the_four_september_topics_are_known():
    assert sorted(TOPICS) == ["electron-orbitals", "maxwell-boltzmann",
                              "projectile-drag", "taylor-series"]


@pytest.mark.parametrize("topic", sorted(TOPICS))
@pytest.mark.parametrize("tail", ["", "index.html"])
def test_old_topic_address_redirects_to_its_lesson(topic, tail):
    url = f"/t/{topic}/{tail}"
    r = redirect_for(url)
    assert r is not None, f"{url} is still served, not redirected"
    assert r["destination"] == f"/#/topic/{TOPICS[topic]}"
    assert r.get("permanent") is True


def test_every_page_left_in_docs_t_is_redirected():
    for page in sorted((ROOT / "docs" / "t").glob("*/index.html")):
        url = f"/t/{page.parent.name}/"
        assert redirect_for(url) is not None, f"{url} is still served"


def test_lessons_and_other_pages_are_not_redirected():
    for url in ("/", "/index.html", "/404.html", "/og/home.png", "/t/", "/t/no-such-topic/"):
        assert redirect_for(url) is None, url


def test_matcher_follows_vercel_strict_mode():
    # what live Vercel did with the 16 Nov source: /t/x/index.html redirected,
    # /t/x/ (the shared address) did not
    rx = source_regex("/t/taylor-series/:path*")
    assert rx.match("/t/taylor-series/index.html")
    assert rx.match("/t/taylor-series")
    assert not rx.match("/t/taylor-series/")
