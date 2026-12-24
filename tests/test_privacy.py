"""The privacy page: hidden until its two facts are known, linked after that.

tests/privacy_harness.mjs runs docs/privacy.js with the real router. The two
facts are put in by the test, so these tests pass before and after Ian fills in
the real ones. Skipped without node.

Run:  python -m pytest tests/test_privacy.py
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"

needs_node = pytest.mark.skipif(shutil.which("node") is None,
                                reason="node is not installed")


def visit(contact, country):
    out = subprocess.run(["node", "tests/privacy_harness.mjs"],
                         input=json.dumps({"contact": contact, "country": country}),
                         capture_output=True, text=True, encoding="utf-8", cwd=ROOT)
    assert out.returncode == 0, out.stderr[-800:]
    return json.loads(out.stdout)


@needs_node
@pytest.mark.parametrize("contact, country", [("", ""), ("TEST-MAILBOX", ""), ("", "TEST-COUNTRY")])
def test_without_both_facts_there_is_no_page_and_no_link(contact, country):
    r = visit(contact, country)
    assert r["foot"] == [] and r["window"] == []
    # Word for word what any unknown address shows.
    assert r["title"] == "Not found \u00b7 SlimeIB"
    assert r["page"].replace("#/privacy", "#/no-such-page") == r["unknown"]


@needs_node
def test_with_both_facts_the_page_opens_and_is_linked():
    r = visit("TEST-MAILBOX", "TEST-COUNTRY")
    assert r["title"] == "Privacy \u00b7 SlimeIB"
    assert r["foot"] == ["#/privacy"] and r["window"] == ["#/privacy"]
    assert r["closed"], "on the page itself the link still closes the sign-in window"
    assert "Supabase, in TEST-COUNTRY," in r["page"]
    assert r["inPage"].count("mailto:TEST-MAILBOX") == 2
    assert "aged 16 or over" in r["page"] and "Not used for 12 months" in r["page"]
    assert "That page is not here" in r["unknown"]


def test_no_other_place_mentions_the_page():
    for name in ("index.html", "404.html", "sitemap.xml", "nav.js", "pages.js", "friends.js"):
        assert "#/privacy" not in (DOCS / name).read_text(encoding="utf-8"), name


def test_the_page_names_every_company_the_site_loads_from():
    text = (DOCS / "privacy.js").read_text(encoding="utf-8")
    policy = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))["headers"][0]["headers"]
    csp = next(h["value"] for h in policy if h["key"] == "Content-Security-Policy")
    hosts = {".".join(h.split(".")[-2:]) for h in re.findall(r"(?:https|wss)://([a-z0-9.-]+)", csp)}
    names = {"esm.sh": "esm.sh", "googleapis.com": "Google", "gstatic.com": "Google", "supabase.co": "Supabase"}
    assert hosts == set(names), "a new address: say on the privacy page who gets something"
    assert all(n in text for n in names.values())


def test_the_age_line_stands_before_both_ways_to_make_an_account():
    page = (DOCS / "index.html").read_text(encoding="utf-8")
    line = '<p id="auth-age" class="auth-lede">Accounts are for students aged 16 or over.</p>'
    assert page.count(line) == 1
    assert page.index('id="auth-dialog"') < page.index(line) < page.index('id="auth-google"') < page.index('id="auth-form"')
