"""Sign-in, sign-out, links from e-mails, the router and the Backup buttons.

tests/auth_harness.mjs runs docs/auth.js, docs/app.js and docs/pages.js under
node with stand-ins for the page and the sign-in library. Skipped without node.

Run:  python -m pytest tests/test_sign_in.py
"""

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(shutil.which("node") is None,
                                reason="node is not installed")


def play(scenario):
    out = subprocess.run(["node", "tests/auth_harness.mjs"], input=scenario,
                         capture_output=True, text=True, encoding="utf-8", cwd=ROOT)
    assert out.returncode == 0, out.stderr[-800:]
    return json.loads(out.stdout)


OUT = "You were signed out. Sign in to see your progress."


def test_a_library_that_fails_once_does_not_block_sign_in():
    r = play("library_fails_once")
    assert r["failed"]["says"].startswith("Sign-in could not be loaded")
    assert r["failed"]["dead"] is False and r["failed"]["button"] == "Sign in"
    assert r["signedIn"] == "in" and r["addresses"] and r["version"]
    assert r["failed"]["age"], "Google makes a new account from here too"


def test_back_from_google():
    r = play("back_from_google")
    assert r["waiting"] is True and r["after"] is False
    assert r["calls"] == ["google", "password"]
    assert r["kept"] == "#/topic/p-a-1"
    assert r["cancelled"] == ["", "#/topic/p-a-1", "Sign-in with Google did not finish. Try again."]


def test_links_from_mail():
    r = play("links_from_mail")
    assert r["recover"]["open"] and r["recover"]["title"] == "Choose a new password"
    assert not r["recover"]["age"], "a new password makes no account"
    assert r["saved"] == [True, False, ["Password updated."]]
    for case in ("hash", "query", "device"):
        opened, says, address = r[case]
        assert opened and says.startswith("This link has expired or was opened in another browser."), case
        assert address == "#/", case


def test_signing_out():
    r = play("signing_out")
    assert r["normal"] == [["flush", "out:local"], "", "u1|saved|7", "Sign in"]
    assert r["elsewhere"] == OUT and r["expired"] == OUT
    assert r["noServer"] == ["", True]
    assert r["refused"][0] is False and r["refused"][1] and r["refused"][2] == "in"


def test_sign_up_covers_an_address_that_is_taken():
    r = play("sign_up")
    assert "Account created" not in r["says"] and "already have an account" in r["says"]
    assert r["age"]


def test_when_no_email_can_be_sent_the_window_says_what_to_do():
    none = "No email can be sent right now. Use Continue with Google, or try again in an hour."
    wait = "Too many attempts. Wait a minute and try again."
    assert play("no_mail") == [[none, none], [none, none], [wait, wait], [wait, wait]]


def test_router():
    r = play("router")
    assert r["skip"] == [True, "view", 1]
    assert r["questions"] == ["page", None] and r["profile"] == [None, "page"] and r["practice"] == [None, None]
    assert r["top"] == 0 and r["back"] == 700
    assert r["whileReturning"] == "map"


def test_import_asks_first():
    r = play("import_and_backup")
    assert r["imported"] == [1, 0], "nothing to lose, so no question"
    assert r["no"] == [4, ["Replace the 4 answers in this browser by the 1 in this file? This cannot be undone."]]
    assert r["wrong"] == [1, "That file is not a SlimeIB progress export."]
    assert r["yes"] == 1
    assert r["notLoaded"][:2] == [True, 2] and "has not loaded yet" in r["notLoaded"][2]
    assert r["empty"] is False and r["line"] is True and r["signedIn"] is False


def test_every_script_of_the_page_exists_and_boot_comes_first():
    page = (ROOT / "docs" / "index.html").read_text(encoding="utf-8")
    scripts = re.findall(r'<script[^>]* src="([^"]+)"', page)
    assert scripts[0] == "boot.js"
    assert scripts.index("auth-config.js") < scripts.index("store.js")
    assert all((ROOT / "docs" / s).is_file() for s in scripts)


def test_no_stylesheet_of_another_host_holds_back_the_first_paint():
    page = (ROOT / "docs" / "index.html").read_text(encoding="utf-8")
    without = re.sub(r"<noscript>.*?</noscript>", "", page, flags=re.S)
    assert not re.search(r'<link[^>]*(href="https?:[^>]*rel="stylesheet"|rel="stylesheet"[^>]*href="https?:)', without)
    fonts = re.search(r'<noscript><link href="(https://fonts[^"]+)" rel="stylesheet"></noscript>', page).group(1)
    boot = (ROOT / "docs" / "boot.js").read_text(encoding="utf-8")
    assert fonts in boot
    # Safari waits for it unless it is for print until it has loaded.
    assert boot.index('fonts.media = "print"') < boot.index("appendChild(fonts)")


def test_preview_picture_exists_in_the_right_size():
    page = (ROOT / "docs" / "index.html").read_text(encoding="utf-8")
    name = re.search(r'property="og:image" content="https://[^/]+/([^"]+)"', page).group(1)
    head = (ROOT / "docs" / name).read_bytes()[:24]
    assert (int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")) == (1200, 630)
    assert name != "og/home.png"
